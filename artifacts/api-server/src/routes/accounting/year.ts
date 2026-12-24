/**
 * Accounting · where the books start, and where a year ends.
 *
 * Opening balances are entered once, as one entry, and whatever the two sides
 * differ by goes to the opening balances account, so a chart half filled in
 * still balances and says how much is missing.
 *
 * Closing a year empties every revenue and expense account into retained
 * earnings and closes all the months up to it. It can be undone, which puts the
 * same amounts back on the same day.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  glAccountsTable,
  glEntriesTable,
  glLinesTable,
  glPeriodsTable,
  withTenant,
} from "@workspace/db";
import { and, asc, count, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import {
  CloseYearBody,
  OpeningBalancesBody,
  PeriodParams,
  ReopenPeriodBody,
} from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import { hotelToday } from "../../lib/business-date.js";
import { OPENING_BALANCE_ACCOUNT } from "../../lib/ledger-postings.js";
import {
  inTheBooks,
  lockLedger,
  postToLedger,
  reverseEntry,
  YEAR_CLOSED,
  type LedgerLine,
} from "../../lib/ledger.js";
import { addDays } from "../../lib/rates.js";
import { actorOf, money } from "../procurement/shared.js";
import { requireProperty } from "./statements.js";

const router: Router = Router();

const RETAINED_EARNINGS = "3020";

type Refusal = { status: number; message: string; messageEn: string };
const refuse = (status: number, message: string, messageEn: string) => ({
  refusal: { status, message, messageEn } satisfies Refusal,
});
function sendRefusal(res: Response, { status, ...body }: Refusal) {
  res.status(status).json({ success: false, ...body });
}

/** `value` on the debit side, or on the credit side when it is below zero. */
const side = (value: number): Pick<LedgerLine, "debit" | "credit"> =>
  value > 0 ? { debit: money(value) } : { credit: money(-value) };

async function postedOpening(tenantDb: any) {
  const [entry] = await tenantDb
    .select()
    .from(glEntriesTable)
    .where(
      and(
        eq(glEntriesTable.sourceType, "opening"),
        eq(glEntriesTable.status, "posted"),
      ),
    )
    .limit(1);
  return entry ?? null;
}

router.get(
  "/opening-balances",
  requirePermission("accounting", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, async (tenantDb) => {
        const entry = await postedOpening(tenantDb);
        if (!entry) return null;
        const lines = await tenantDb
          .select({
            accountId: glLinesTable.accountId,
            accountCode: glLinesTable.accountCode,
            accountNameAr: glLinesTable.accountNameAr,
            accountNameEn: glAccountsTable.nameEn,
            debit: sql<number>`${glLinesTable.debit}`.mapWith(Number),
            credit: sql<number>`${glLinesTable.credit}`.mapWith(Number),
          })
          .from(glLinesTable)
          .leftJoin(
            glAccountsTable,
            eq(glLinesTable.accountId, glAccountsTable.id),
          )
          .where(eq(glLinesTable.entryId, entry.id))
          .orderBy(asc(glLinesTable.accountCode));
        return {
          entryId: entry.id,
          entryNo: entry.entryNo,
          entryDate: entry.entryDate,
          lines,
        };
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/opening-balances",
  requirePermission("accounting", "post"),
  validate({ body: OpeningBalancesBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const { entryDate, lines } = req.body as {
        entryDate: string;
        lines: Array<{ accountId: number; debit?: string; credit?: string }>;
      };

      const result = await withTenant(propertyId, async (tenantDb) => {
        await lockLedger(tenantDb);
        const existing = await postedOpening(tenantDb);
        if (existing)
          return refuse(
            409,
            `الأرصدة الافتتاحية مسجلة بالقيد ${existing.entryNo}؛ اعكسه أولاً لو محتاج تعديل`,
            `opening balances are already posted as ${existing.entryNo}; reverse it first to correct them`,
          );

        const accounts = await tenantDb
          .select({ id: glAccountsTable.id, code: glAccountsTable.code })
          .from(glAccountsTable)
          .where(
            inArray(
              glAccountsTable.id,
              lines.map((line) => line.accountId),
            ),
          );
        const codeOf = new Map(accounts.map((row) => [row.id, row.code]));
        const posting: LedgerLine[] = [];
        const seen = new Set<string>();
        let difference = 0;
        for (const line of lines) {
          const accountCode = codeOf.get(line.accountId);
          if (!accountCode)
            return refuse(
              400,
              "حساب غير موجود في دليل الحسابات",
              `account ${line.accountId} does not exist`,
            );
          if (accountCode === OPENING_BALANCE_ACCOUNT)
            return refuse(
              400,
              `حساب ${accountCode} يتحسب تلقائياً ولا يُكتب`,
              `account ${accountCode} is worked out from the others`,
            );
          if (seen.has(accountCode))
            return refuse(
              400,
              `الحساب ${accountCode} مكتوب مرتين`,
              `account ${accountCode} is entered twice`,
            );
          seen.add(accountCode);
          const value = Number(line.debit ?? 0) - Number(line.credit ?? 0);
          if (!Number(money(value))) continue;
          difference += value;
          posting.push({ accountCode, ...side(value) });
        }
        if (posting.length === 0)
          return refuse(
            400,
            "اكتب رصيد حساب واحد على الأقل",
            "enter at least one balance",
          );
        if (Number(money(difference)))
          posting.push({
            accountCode: OPENING_BALANCE_ACCOUNT,
            ...side(-difference),
          });
        const ledger = await postToLedger(tenantDb, {
          entryDate,
          descriptionAr: "أرصدة افتتاحية",
          descriptionEn: "Opening balances",
          sourceType: "opening",
          lines: posting,
        });
        return ledger.posted
          ? { ...ledger, difference: Number(money(difference)) }
          : refuse(
              409,
              `لم يُرحّل: ${ledger.reasonAr}`,
              `not posted: ${ledger.reason}`,
            );
      });
      if ("refusal" in result) return sendRefusal(res, result.refusal);

      const actor = actorOf(req);
      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Posted opening balances as ${result.entryNo}`,
        module: "accounting",
        entityType: "gl_entry",
        entityId: result.entryId,
      });
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

/** Every revenue and expense account with anything on it up to a month's end. */
async function earningsTo(tenantDb: any, yearEnd: string) {
  const rows: Array<{ code: string; balance: number }> = await tenantDb
    .select({
      code: glAccountsTable.code,
      balance:
        sql<number>`sum(${glLinesTable.debit} - ${glLinesTable.credit})`.mapWith(
          Number,
        ),
    })
    .from(glLinesTable)
    .innerJoin(glEntriesTable, eq(glLinesTable.entryId, glEntriesTable.id))
    .innerJoin(glAccountsTable, eq(glLinesTable.accountId, glAccountsTable.id))
    .where(
      and(
        inTheBooks,
        inArray(glAccountsTable.accountType, ["revenue", "expense"]),
        lte(glEntriesTable.period, yearEnd),
      ),
    )
    .groupBy(glAccountsTable.code)
    .orderBy(asc(glAccountsTable.code));
  return rows.filter((row) => Number(money(row.balance)) !== 0);
}

const lastDayOf = (period: string): string => {
  const [year, month] = period.split("-").map(Number);
  const next = month === 12 ? [year + 1, 1] : [year, month + 1];
  return addDays(`${next[0]}-${String(next[1]).padStart(2, "0")}-01`, -1);
};

async function lastClosedYear(tenantDb: any) {
  const [row] = await tenantDb
    .select()
    .from(glPeriodsTable)
    .where(eq(glPeriodsTable.status, YEAR_CLOSED))
    .orderBy(desc(glPeriodsTable.period))
    .limit(1);
  return row ?? null;
}

router.get(
  "/years",
  requirePermission("accounting", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const data = await withTenant(propertyId, (tenantDb) =>
        tenantDb
          .select({
            yearEnd: glPeriodsTable.period,
            closedBy: glPeriodsTable.closedBy,
            closedAt: glPeriodsTable.closedAt,
          })
          .from(glPeriodsTable)
          .where(eq(glPeriodsTable.status, YEAR_CLOSED))
          .orderBy(desc(glPeriodsTable.period)),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/years/close",
  requirePermission("accounting", "close_period"),
  validate({ body: CloseYearBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const yearEnd = String(req.body.yearEnd);
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        await lockLedger(tenantDb);
        if (yearEnd >= hotelToday().slice(0, 7))
          return refuse(
            409,
            `شهر ${yearEnd} لم ينتهِ بعد؛ السنة تُقفل بعد انتهاء آخر شهر فيها`,
            `${yearEnd} is not over yet; a year closes once its last month has ended`,
          );
        const last = await lastClosedYear(tenantDb);
        if (last && last.period >= yearEnd)
          return refuse(
            409,
            `الدفاتر مقفولة بالفعل حتى ${last.period}`,
            `the books are already closed up to ${last.period}`,
          );
        const [drafts] = await tenantDb
          .select({ total: count() })
          .from(glEntriesTable)
          .where(
            and(
              lte(glEntriesTable.period, yearEnd),
              eq(glEntriesTable.status, "draft"),
            ),
          );
        if (drafts.total > 0)
          return refuse(
            409,
            `فيه ${drafts.total} قيد مسودة حتى ${yearEnd}؛ رحّلها أو احذفها قبل الإقفال`,
            `${drafts.total} draft(s) up to ${yearEnd}; post or delete them before closing`,
          );

        const earnings = await earningsTo(tenantDb, yearEnd);
        // On these accounts a debit is a cost, so a negative sum is a profit.
        const net = -earnings.reduce((sum, row) => sum + row.balance, 0);
        let entryNo: string | null = null;
        if (earnings.length > 0) {
          const ledger = await postToLedger(tenantDb, {
            entryDate: lastDayOf(yearEnd),
            intoClosedPeriod: true,
            descriptionAr: `إقفال السنة المالية المنتهية في ${yearEnd}`,
            descriptionEn: `Close of the financial year ending ${yearEnd}`,
            sourceType: "year_close",
            sourceId: Number(yearEnd.replace("-", "")),
            lines: [
              ...earnings.map((row) => ({
                accountCode: row.code,
                ...side(-row.balance),
              })),
              ...(Number(money(net))
                ? [{ accountCode: RETAINED_EARNINGS, ...side(-net) }]
                : []),
            ],
          });
          if (!ledger.posted)
            return refuse(
              409,
              `لم تُقفل السنة: ${ledger.reasonAr}`,
              `the year was not closed: ${ledger.reason}`,
            );
          entryNo = ledger.entryNo;
        }
        const closed = {
          status: YEAR_CLOSED,
          closedBy: actor.name,
          closedAt: new Date(),
        };
        const [period] = await tenantDb
          .insert(glPeriodsTable)
          .values({ period: yearEnd, ...closed })
          .onConflictDoUpdate({ target: glPeriodsTable.period, set: closed })
          .returning();
        return { yearEnd, entryNo, net: Number(money(net)), id: period.id };
      });
      if ("refusal" in result) return sendRefusal(res, result.refusal);

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Closed the financial year ending ${yearEnd}`,
        module: "accounting",
        entityType: "gl_period",
        entityId: result.id,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/years/:period/reopen",
  requirePermission("accounting", "reopen_period"),
  validate({ params: PeriodParams, body: ReopenPeriodBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const yearEnd = String(req.params.period);
      const reason = String(req.body?.reason ?? "").trim();
      if (!reason) {
        res.status(400).json({
          success: false,
          message: "اذكر سبب إلغاء إقفال السنة",
          messageEn: "say why the year is being reopened",
        });
        return;
      }
      const actor = actorOf(req);

      const result = await withTenant(propertyId, async (tenantDb) => {
        await lockLedger(tenantDb);
        const last = await lastClosedYear(tenantDb);
        if (last?.period !== yearEnd)
          return refuse(
            409,
            last
              ? `آخر سنة مقفولة تنتهي في ${last.period}، ويُلغى إقفالها أولاً`
              : "لا توجد سنة مقفولة",
            last
              ? `the last closed year ends in ${last.period}; undo that one first`
              : "no year is closed",
          );
        const [entry] = await tenantDb
          .select()
          .from(glEntriesTable)
          .where(
            and(
              eq(glEntriesTable.sourceType, "year_close"),
              eq(glEntriesTable.period, yearEnd),
              eq(glEntriesTable.status, "posted"),
              sql`${glEntriesTable.reversesEntryId} is null`,
            ),
          )
          .limit(1);
        if (entry)
          await reverseEntry(tenantDb, entry, {
            by: actor.name,
            date: entry.entryDate,
            intoClosedPeriod: true,
            lineText: reason,
            descriptionAr: `إلغاء ${entry.descriptionAr}`,
            descriptionEn: `Undo: ${entry.descriptionEn}`,
            source: { type: "year_close", id: entry.sourceId ?? 0 },
          });
        // The month itself stays closed; opening it is a decision of its own.
        await tenantDb
          .update(glPeriodsTable)
          .set({
            status: "closed",
            reopenedBy: actor.name,
            reopenedAt: new Date(),
            notes: reason,
          })
          .where(eq(glPeriodsTable.id, last.id));
        return { yearEnd, id: last.id as number };
      });
      if ("refusal" in result) return sendRefusal(res, result.refusal);

      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Undid the close of the year ending ${yearEnd}: ${reason}`,
        module: "accounting",
        entityType: "gl_period",
        entityId: result.id,
      });
      res.json({ success: true, data: { yearEnd } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
