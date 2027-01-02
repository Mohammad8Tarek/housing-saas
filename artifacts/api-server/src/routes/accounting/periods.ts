/**
 * Accounting · periods and the VAT return.
 *
 * A period is open until someone closes it. A closed month refuses new entries
 * and refuses to post a draft, and so does every month before it, so "final up
 * to November" is enforced rather than remembered. Closing is refused while
 * those months still hold drafts, because a draft left behind is a bill someone
 * forgot to post. Months reopen from the end, one at a time.
 *
 * The VAT return reads the same posted lines the trial balance does: output VAT
 * collected on sales against input VAT paid on purchases, with the difference
 * being what is owed or reclaimable.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  glPeriodsTable,
  glEntriesTable,
  glLinesTable,
  glAccountsTable,
  taxesTable,
} from "@workspace/db";
import { and, asc, count, eq, inArray, lte, sql } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import { hotelToday } from "../../lib/business-date.js";
import {
  closedPeriods,
  closedUpTo,
  inTheBooks,
  lockLedger,
} from "../../lib/ledger.js";
import { vatReturnFrom } from "../../lib/vat-return.js";
import { validate } from "../../middlewares/validate.js";
import {
  AccountingPeriodQuery,
  ClosePeriodBody,
  PeriodParams,
  ReopenPeriodBody,
} from "../../validation/schemas.js";

const router: Router = Router();

/** The month before one: "2027-01" -> "2026-12". */
function monthBefore(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 2, 1)).toISOString().slice(0, 7);
}

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف الفندق مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

router.get(
  "/periods",
  requirePermission("accounting", "view"),
  validate({ query: AccountingPeriodQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const periods = await tenantDb
          .select()
          .from(glPeriodsTable)
          .orderBy(asc(glPeriodsTable.period));

        // Months that have entries but no period row still need to be listed,
        // otherwise a month with books in it looks like it does not exist.
        const fromEntries = await tenantDb
          .select({
            period: glEntriesTable.period,
            entries: count(),
            drafts:
              sql<number>`count(*) filter (where ${glEntriesTable.status} = 'draft')`.mapWith(
                Number,
              ),
          })
          .from(glEntriesTable)
          .groupBy(glEntriesTable.period)
          .orderBy(asc(glEntriesTable.period));

        const byPeriod = new Map(periods.map((p) => [p.period, p]));
        const withEntries = new Set(fromEntries.map((row) => row.period));
        // A closed month with nothing in it is listed too: it is the one that
        // has to be reopened before any month behind it.
        const months = [
          ...fromEntries,
          ...periods
            .filter((p) => p.status === "closed" && !withEntries.has(p.period))
            .map((p) => ({ period: p.period, entries: 0, drafts: 0 })),
        ].sort((a, b) => a.period.localeCompare(b.period));

        const upTo = closedUpTo(
          periods.filter((p) => p.status === "closed").map((p) => p.period),
        );
        const last = upTo === null ? undefined : byPeriod.get(upTo);
        return months.map((row) => {
          const own = byPeriod.get(row.period);
          const behind = last !== undefined && row.period < last.period;
          const closed =
            own?.status === "closed" ? own : behind ? last : undefined;
          return {
            period: row.period,
            entries: row.entries,
            drafts: row.drafts,
            status: closed ? "closed" : "open",
            closedBy: (closed ?? own)?.closedBy ?? "",
            closedAt: (closed ?? own)?.closedAt ?? null,
            // the month that has to be reopened before this one can be
            reopenFirst: behind ? last.period : null,
          };
        });
      });

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/periods/:period/close",
  requirePermission("accounting", "close_period"),
  validate({ params: PeriodParams, body: ClosePeriodBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String(req.params.period);

      const result = await withTenant(propertyId, async (tenantDb) => {
        await lockLedger(tenantDb);
        // Closing this month closes the ones before it, so their drafts count
        // too. A month ahead closes only itself.
        const ahead = period > hotelToday().slice(0, 7);
        const drafts = await tenantDb
          .select({ period: glEntriesTable.period, total: count() })
          .from(glEntriesTable)
          .where(
            and(
              ahead
                ? eq(glEntriesTable.period, period)
                : lte(glEntriesTable.period, period),
              eq(glEntriesTable.status, "draft"),
            ),
          )
          .groupBy(glEntriesTable.period)
          .orderBy(asc(glEntriesTable.period));
        if (drafts.length > 0) {
          return {
            drafts: drafts.reduce((sum, row) => sum + row.total, 0),
            months: drafts.map((row) => row.period).join(", "),
          };
        }

        const [existing] = await tenantDb
          .select()
          .from(glPeriodsTable)
          .where(eq(glPeriodsTable.period, period))
          .limit(1);

        if (existing) {
          const [row] = await tenantDb
            .update(glPeriodsTable)
            .set({
              status: "closed",
              closedBy: actorOf(req).name,
              closedAt: new Date(),
              notes: String((req.body as Record<string, unknown>).notes ?? ""),
            })
            .where(eq(glPeriodsTable.id, existing.id))
            .returning();
          return { period: row };
        }

        const [row] = await tenantDb
          .insert(glPeriodsTable)
          .values({
            period,
            status: "closed",
            closedBy: actorOf(req).name,
            closedAt: new Date(),
            notes: String((req.body as Record<string, unknown>).notes ?? ""),
          })
          .returning();
        return { period: row };
      });

      if ("drafts" in result) {
        res.status(409).json({
          success: false,
          message: `${result.drafts} draft entr${result.drafts === 1 ? "y" : "ies"} still open in ${result.months}; post or delete them before closing`,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Closed accounting period ${period}`,
        module: "accounting",
        entityType: "gl_period",
        entityId: result.period.id,
      });

      res.json({ success: true, data: result.period });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/periods/:period/reopen",
  requirePermission("accounting", "reopen_period"),
  validate({ params: PeriodParams, body: ReopenPeriodBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String(req.params.period);
      const reason = String((req.body as Record<string, unknown>).reason ?? "");
      if (!reason.trim()) {
        res.status(400).json({
          success: false,
          message: "اذكر سبب إعادة فتح الشهر",
          messageEn: "say why the month is being reopened",
        });
        return;
      }

      const updated = await withTenant(propertyId, async (tenantDb) => {
        await lockLedger(tenantDb);
        const last = closedUpTo(await closedPeriods(tenantDb));
        if (last && period < last) return { reopenFirst: last };

        const [existing] = await tenantDb
          .select()
          .from(glPeriodsTable)
          .where(eq(glPeriodsTable.period, period))
          .limit(1);
        if (!existing) return null;

        // Only this month opens. The ones before it were closed by it, so the
        // month before takes over, closed by whoever closed this one.
        if (period === last) {
          const handed = {
            status: "closed",
            closedBy: existing.closedBy,
            closedAt: existing.closedAt,
          };
          await tenantDb
            .insert(glPeriodsTable)
            .values({ period: monthBefore(period), ...handed })
            .onConflictDoUpdate({
              target: glPeriodsTable.period,
              set: handed,
              setWhere: sql`${glPeriodsTable.status} <> 'closed'`,
            });
        }

        const [row] = await tenantDb
          .update(glPeriodsTable)
          .set({
            status: "open",
            reopenedBy: actorOf(req).name,
            reopenedAt: new Date(),
            notes: reason,
          })
          .where(eq(glPeriodsTable.id, existing.id))
          .returning();
        return row;
      });

      if (updated && "reopenFirst" in updated) {
        res.status(409).json({
          success: false,
          message: `the books are closed up to ${updated.reopenFirst}; reopen ${updated.reopenFirst} first`,
          messageAr: `الدفاتر مقفولة حتى شهر ${updated.reopenFirst}؛ أعد فتح ${updated.reopenFirst} أولاً`,
        });
        return;
      }
      if (!updated) {
        res.status(404).json({
          success: false,
          message: "هذه الفترة لم تُغلق من قبل",
          messageEn: "that period was never closed",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Reopened accounting period ${period}: ${reason}`,
        module: "accounting",
        entityType: "gl_period",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * The taxes this property uses, with the account each posts to. The VAT return
 * and the documents both read this list rather than carrying a percentage.
 */
router.get(
  "/taxes",
  requirePermission("accounting", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, async (tenantDb) => {
        const rows = await tenantDb
          .select()
          .from(taxesTable)
          .orderBy(asc(taxesTable.scope), asc(taxesTable.code));
        return rows;
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/vat-return",
  requirePermission("accounting", "view"),
  validate({ query: AccountingPeriodQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const period = String(req.query.period ?? "").trim();

      const data = await withTenant(propertyId, async (tenantDb) => {
        // The accounts come from the tax model, not from this file: whatever a
        // property maps its VAT to is what the return sums.
        const taxes = await tenantDb
          .select({
            code: taxesTable.code,
            nameAr: taxesTable.nameAr,
            nameEn: taxesTable.nameEn,
            rate: taxesTable.rate,
            scope: taxesTable.scope,
            accountCode: taxesTable.accountCode,
          })
          .from(taxesTable)
          .where(eq(taxesTable.isActive, true));

        if (taxes.length === 0) {
          return {
            period: period || "all",
            outputVat: 0,
            inputVat: 0,
            net: 0,
            due: false,
            taxes: [],
            note: "no tax rows are configured for this property",
          };
        }

        const accountCodes = [...new Set(taxes.map((t) => t.accountCode))];

        const rows = await tenantDb
          .select({
            code: glAccountsTable.code,
            nameAr: glAccountsTable.nameAr,
            debit: sql<number>`coalesce(sum(${glLinesTable.debit}), 0)`.mapWith(
              Number,
            ),
            credit:
              sql<number>`coalesce(sum(${glLinesTable.credit}), 0)`.mapWith(
                Number,
              ),
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .innerJoin(
            glAccountsTable,
            eq(glLinesTable.accountId, glAccountsTable.id),
          )
          .where(
            and(
              inTheBooks,
              inArray(glAccountsTable.code, accountCodes),
              period ? eq(glEntriesTable.period, period) : undefined,
            ),
          )
          .groupBy(glAccountsTable.code, glAccountsTable.nameAr);

        return vatReturnFrom(taxes, rows, period);
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
