/**
 * Accounting · periods and the VAT return.
 *
 * A period is open until someone closes it. A closed month refuses new entries
 * and refuses to post a draft, so "November is final" is enforced rather than
 * remembered. Closing is refused while the month still holds drafts, because a
 * draft left behind is a bill someone forgot to post.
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
} from "@workspace/db";
import { and, asc, count, eq, gte, sql } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import { inTheBooks, lockLedger, YEAR_CLOSED } from "../../lib/ledger.js";
import { vatReturnFrom } from "../../lib/vat-return.js";
import { validate } from "../../middlewares/validate.js";
import {
  AccountingPeriodQuery,
  ClosePeriodBody,
  PeriodParams,
  ReopenPeriodBody,
} from "../../validation/schemas.js";

const router: Router = Router();

const YEAR_CLOSED_REFUSAL = {
  message: "هذا الشهر داخل سنة مقفولة؛ ألغِ إقفال السنة أولاً",
  messageEn:
    "this month is inside a closed year; undo the year close before changing it",
};

async function yearIsClosed(tenantDb: any, period: string): Promise<boolean> {
  const [row] = await tenantDb
    .select({ id: glPeriodsTable.id })
    .from(glPeriodsTable)
    .where(
      and(
        gte(glPeriodsTable.period, period),
        eq(glPeriodsTable.status, YEAR_CLOSED),
      ),
    )
    .limit(1);
  return Boolean(row);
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
        // The last closed year closes everything up to it.
        const yearEnd = periods.filter((p) => p.status === YEAR_CLOSED).pop();
        return fromEntries.map((row) => {
          const period = byPeriod.get(row.period);
          return {
            period: row.period,
            entries: row.entries,
            drafts: row.drafts,
            status:
              yearEnd && row.period <= yearEnd.period
                ? YEAR_CLOSED
                : (period?.status ?? "open"),
            closedBy: period?.closedBy || yearEnd?.closedBy || "",
            closedAt: period?.closedAt ?? null,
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
        const [drafts] = await tenantDb
          .select({ total: count() })
          .from(glEntriesTable)
          .where(
            and(
              eq(glEntriesTable.period, period),
              eq(glEntriesTable.status, "draft"),
            ),
          );
        if ((drafts?.total ?? 0) > 0) {
          return { drafts: drafts?.total ?? 0 };
        }

        if (await yearIsClosed(tenantDb, period))
          return { yearClosed: true as const };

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

      if ("yearClosed" in result) {
        res.status(409).json({ success: false, ...YEAR_CLOSED_REFUSAL });
        return;
      }
      if ("drafts" in result) {
        res.status(409).json({
          success: false,
          message: `${result.drafts} draft entr${result.drafts === 1 ? "y" : "ies"} still open in ${period}; post or delete them before closing`,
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
        if (await yearIsClosed(tenantDb, period)) return "year" as const;
        const [existing] = await tenantDb
          .select()
          .from(glPeriodsTable)
          .where(eq(glPeriodsTable.period, period))
          .limit(1);
        if (!existing) return null;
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

      if (updated === "year") {
        res.status(409).json({ success: false, ...YEAR_CLOSED_REFUSAL });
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
              sql`${glAccountsTable.code} in ('2020', '1070')`,
              period ? eq(glEntriesTable.period, period) : undefined,
            ),
          )
          .groupBy(glAccountsTable.code, glAccountsTable.nameAr);

        return vatReturnFrom(rows, period);
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
