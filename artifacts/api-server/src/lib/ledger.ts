/**
 * Posting into the general ledger from another module.
 *
 * The rule the ledger keeps: nothing posts unless debits equal credits, and an
 * entry says which module it came from. A module that wants to post - payroll,
 * a settled restaurant check, a supplier invoice - calls this with account codes
 * and amounts, and gets back either the entry number or a reason it did not
 * post. A missing account is never silently skipped: the caller is told, and it
 * is the caller's job to show that to the person who pressed the button.
 */
import {
  glAccountsTable,
  glEntriesTable,
  glLinesTable,
  glPeriodsTable,
} from "@workspace/db";
import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { BOOKS_CURRENCY } from "./books-currency.js";
import { hotelToday } from "./business-date.js";
import {
  currencyOf,
  intoBooks,
  rateOn,
  type ForeignLine,
  type Settling,
} from "./exchange.js";
import { isValidDate } from "./rates.js";

type TenantDb = Parameters<
  Parameters<typeof import("@workspace/db").withTenant>[1]
>[0];

export type LedgerLine = {
  /** the account code as it appears in the chart, e.g. "5020" */
  accountCode: string;
  debit?: string | number;
  credit?: string | number;
  /** what a foreign line is worth in the books, when that is already known */
  worth?: number;
  costCenter?: string;
  /** the department the cost belongs to, beside the cost centre */
  department?: string;
  description?: string;
};

export { BOOKS_CURRENCY };

export type LedgerRequest = {
  entryDate?: string;
  /** the currency of the source record; left out when it is the books' own */
  currency?: string | null;
  descriptionAr: string;
  descriptionEn?: string;
  sourceType:
    | "manual"
    | "restaurant"
    | "procurement"
    | "payroll"
    | "membership"
    | "sports"
    | "front_office"
    | "inventory"
    | "cash_shift"
    | "client_account"
    | "bank"
    | "opening"
    | "year_close";
  sourceId?: number | null;
  /**
   * The debt this may clear: the account it is on and the records it came
   * from. Only read for a record in another currency.
   */
  settles?: { accountCode: string; sourceIds: number[]; byMoney: boolean };
  /** the entry that closes a year goes into a month already closed */
  intoClosedPeriod?: boolean;
  lines: LedgerLine[];
};

export type LedgerResult =
  | { posted: true; entryId: number; entryNo: string }
  | { posted: false; reason: string; reasonAr: string };

/**
 * What counts in the books: an entry that was posted, including one that was
 * later reversed. The reversal is an entry of its own with the sides swapped,
 * so both must be counted for the pair to come to zero. Leaving the reversed
 * one out would show the opposite of the original.
 */
export const inTheBooks = inArray(glEntriesTable.status, [
  "posted",
  "reversed",
]);

/**
 * The entry that closes a year empties revenue and expense into retained
 * earnings. It belongs in the balances, and in no report of what the hotel
 * earned: a profit and loss that counted it would read zero for every year
 * already closed.
 */
export const notAYearClose = ne(glEntriesTable.sourceType, "year_close");

/**
 * One writer at a time per property's ledger, held to the end of the
 * transaction. Without it two entries can take the same number, and a month
 * can close under an entry that is being posted into it.
 */
export async function lockLedger(tenantDb: TenantDb): Promise<void> {
  await tenantDb.execute(
    sql`select pg_advisory_xact_lock(hashtext('gl:' || current_schema()))`,
  );
}

/**
 * The next entry number of a month. It follows the highest number used, not the
 * count of entries: deleting a draft lowers the count, and the next entry would
 * then ask for a number that is already taken. Call lockLedger first.
 */
export async function nextEntryNo(
  tenantDb: TenantDb,
  period: string,
): Promise<string> {
  const prefix = `JE-${period.replace("-", "")}-`;
  const [row] = await tenantDb
    .select({
      last: sql<number>`coalesce(max(substring(${glEntriesTable.entryNo} from '-([0-9]+)$')::int), 0)`.mapWith(
        Number,
      ),
    })
    .from(glEntriesTable)
    .where(sql`${glEntriesTable.entryNo} like ${`${prefix}%`}`);
  return `${prefix}${String((row?.last ?? 0) + 1).padStart(4, "0")}`;
}

/**
 * A closed month refuses new entries and refuses to post a draft. Closing a
 * year closes its last month and every month before it, whether or not anyone
 * closed those one by one.
 */
export async function periodIsClosed(
  tenantDb: TenantDb,
  period: string,
): Promise<boolean> {
  const [row] = await tenantDb
    .select({ status: glPeriodsTable.status })
    .from(glPeriodsTable)
    .where(
      or(
        and(
          eq(glPeriodsTable.period, period),
          eq(glPeriodsTable.status, "closed"),
        ),
        and(
          gte(glPeriodsTable.period, period),
          eq(glPeriodsTable.status, YEAR_CLOSED),
        ),
      ),
    )
    .limit(1);
  return row?.status === "closed" || row?.status === YEAR_CLOSED;
}

/** The status of the month a financial year was closed at. */
export const YEAR_CLOSED = "year_closed";

const cents = (value: string | number | undefined): number =>
  Math.round(Number(value ?? 0) * 100);

const fixed = (value: string | number | undefined): string =>
  (cents(value) / 100).toFixed(2);

/** Where what an exchange rate gained or lost is kept. */
const EXCHANGE = "5120";

type Row = Pick<
  typeof glLinesTable.$inferInsert,
  | "accountId"
  | "accountCode"
  | "accountNameAr"
  | "costCenter"
  | "department"
  | "description"
  | "sourceDebit"
  | "sourceCredit"
> & { debit: string; credit: string };

/** What some records still hold on an account, in both currencies. */
export async function openOn(
  tenantDb: TenantDb,
  accountCode: string,
  sourceType: LedgerRequest["sourceType"],
  sourceIds: number[],
): Promise<Settling["open"]> {
  if (sourceIds.length === 0) return { amount: 0, worth: 0 };
  const ofRecords = and(
    eq(glEntriesTable.sourceType, sourceType),
    inArray(glEntriesTable.sourceId, sourceIds),
  );
  const [row] = await tenantDb
    .select({
      amount:
        sql<number>`coalesce(sum(coalesce(${glLinesTable.sourceDebit}, ${glLinesTable.debit}) - coalesce(${glLinesTable.sourceCredit}, ${glLinesTable.credit})), 0)`.mapWith(
          Number,
        ),
      worth:
        sql<number>`coalesce(sum(${glLinesTable.debit} - ${glLinesTable.credit}), 0)`.mapWith(
          Number,
        ),
    })
    .from(glLinesTable)
    .innerJoin(glEntriesTable, eq(glLinesTable.entryId, glEntriesTable.id))
    .where(
      and(
        eq(glLinesTable.accountCode, accountCode),
        inTheBooks,
        // an entry reversed by hand does not carry the record on its reversal
        or(
          ofRecords,
          inArray(
            glEntriesTable.reversesEntryId,
            tenantDb
              .select({ id: glEntriesTable.id })
              .from(glEntriesTable)
              .where(ofRecords),
          ),
        ),
      ),
    );
  return row;
}

/** A foreign record's lines as the books keep them; null without 5120. */
async function converted(
  tenantDb: TenantDb,
  request: LedgerRequest,
  rows: Row[],
  rate: number,
  exchangeAccount:
    | {
        id: number;
        code: string;
        nameAr: string;
        isPostable: boolean;
        isActive: boolean;
      }
    | undefined,
): Promise<Row[] | null> {
  const { settles } = request;
  const lines: ForeignLine[] = rows.map((row, index) => ({
    accountCode: row.accountCode ?? "",
    amount: (cents(row.debit) - cents(row.credit)) / 100,
    worth: request.lines[index].worth,
  }));
  const { worths, exchange } = intoBooks(
    lines,
    rate,
    settles && {
      accountCode: settles.accountCode,
      byMoney: settles.byMoney,
      open: await openOn(
        tenantDb,
        settles.accountCode,
        request.sourceType,
        settles.sourceIds,
      ),
    },
  );
  const sides = (value: number) => ({
    debit: fixed(Math.max(value, 0)),
    credit: fixed(Math.max(-value, 0)),
  });
  const written: Row[] = rows.map((row, index) => ({
    ...row,
    ...sides(worths[index]),
    sourceDebit: row.debit,
    sourceCredit: row.credit,
  }));
  if (exchange === 0) return written;
  if (!exchangeAccount?.isPostable || !exchangeAccount.isActive) return null;
  return [
    ...written,
    {
      accountId: exchangeAccount.id,
      accountCode: exchangeAccount.code,
      accountNameAr: exchangeAccount.nameAr,
      costCenter: "",
      department: "",
      description: "فرق سعر العملة",
      ...sides(exchange),
      sourceDebit: "0",
      sourceCredit: "0",
    },
  ];
}

export async function postToLedger(
  tenantDb: TenantDb,
  request: LedgerRequest,
): Promise<LedgerResult> {
  const codes = [...new Set(request.lines.map((line) => line.accountCode))];
  if (codes.length === 0)
    return {
      posted: false,
      reason: "no lines",
      reasonAr: "القيد بدون سطور",
    };

  const entryDate = request.entryDate ?? hotelToday();
  if (!isValidDate(entryDate)) {
    return {
      posted: false,
      reason: `"${entryDate}" is not a date the books can use (YYYY-MM-DD)`,
      reasonAr: `"${entryDate}" ليس تاريخاً صالحاً للدفاتر`,
    };
  }
  const currency = currencyOf(request.currency);
  const foreign = currency !== BOOKS_CURRENCY;
  const rate = await rateOn(tenantDb, currency, entryDate);
  if (rate === null) {
    return {
      posted: false,
      reason: `there is no exchange rate for ${currency} on ${entryDate}; add it, then post again`,
      reasonAr: `مفيش سعر صرف لعملة ${currency} يوم ${entryDate}؛ سجّله ثم رحّل من جديد`,
    };
  }

  const accounts = await tenantDb
    .select({
      id: glAccountsTable.id,
      code: glAccountsTable.code,
      nameAr: glAccountsTable.nameAr,
      costCenter: glAccountsTable.costCenter,
      isPostable: glAccountsTable.isPostable,
      isActive: glAccountsTable.isActive,
    })
    .from(glAccountsTable);

  const byCode = new Map(accounts.map((account) => [account.code, account]));
  const missing = codes.filter((code) => !byCode.has(code));
  if (missing.length > 0) {
    return {
      posted: false,
      reason: `the chart of accounts has no ${missing.join(", ")}; load the standard chart or add the account`,
      reasonAr: `دليل الحسابات لا يحتوي على ${missing.join("، ")}؛ حمّل الدليل القياسي أو أضف الحساب`,
    };
  }
  const headings = codes.filter((code) => !byCode.get(code)?.isPostable);
  if (headings.length > 0) {
    return {
      posted: false,
      reason: `${headings.join(", ")} is a heading, not a postable account`,
      reasonAr: `${headings.join("، ")} حساب رئيسي لا يقبل القيود`,
    };
  }
  const retired = codes.filter((code) => byCode.get(code)?.isActive === false);
  if (retired.length > 0) {
    return {
      posted: false,
      reason: `${retired.join(", ")} is not active in the chart of accounts`,
      reasonAr: `${retired.join("، ")} موقوف في دليل الحسابات`,
    };
  }

  let debitTotal = 0;
  let creditTotal = 0;
  const rows = request.lines.map((line) => {
    const account = byCode.get(line.accountCode)!;
    const debit = cents(line.debit);
    const credit = cents(line.credit);
    debitTotal += debit;
    creditTotal += credit;
    return {
      accountId: account.id,
      accountCode: account.code,
      accountNameAr: account.nameAr,
      costCenter: line.costCenter ?? account.costCenter ?? "",
      department: line.department ?? "",
      description: line.description ?? "",
      debit: fixed(debit / 100),
      credit: fixed(credit / 100),
    };
  });

  if (debitTotal !== creditTotal) {
    return {
      posted: false,
      reason: `debits ${fixed(debitTotal / 100)} do not equal credits ${fixed(creditTotal / 100)}`,
      reasonAr: `المدين ${fixed(debitTotal / 100)} لا يساوي الدائن ${fixed(creditTotal / 100)}`,
    };
  }
  if (debitTotal === 0) {
    return {
      posted: false,
      reason: "the entry is zero on both sides",
      reasonAr: "القيد بقيمة صفر",
    };
  }

  const period = entryDate.slice(0, 7);

  // A closed month is closed to every module, not only to manual entries:
  // the source record (a settled check, an approved payroll) still stands,
  // and the caller shows this reason so someone can reopen the month or
  // post the entry by hand.
  await lockLedger(tenantDb);
  if (!request.intoClosedPeriod && (await periodIsClosed(tenantDb, period))) {
    return {
      posted: false,
      reason: `the period ${period} is closed; reopen it before posting into it`,
      reasonAr: `شهر ${period} مقفول؛ أعد فتحه قبل الترحيل فيه`,
    };
  }

  const written = foreign
    ? await converted(tenantDb, request, rows, rate, byCode.get(EXCHANGE))
    : rows;
  if (!written)
    return {
      posted: false,
      reason: `the chart of accounts has no active ${EXCHANGE} for exchange differences`,
      reasonAr: `دليل الحسابات مفيهوش حساب ${EXCHANGE} لفروق العملة، أو موقوف`,
    };
  const bothSides = fixed(
    written.reduce((sum, row) => sum + cents(row.debit), 0) / 100,
  );

  const entryNo = await nextEntryNo(tenantDb, period);

  const [entry] = await tenantDb
    .insert(glEntriesTable)
    .values({
      entryNo,
      currency,
      exchangeRate: foreign ? String(rate) : null,
      entryDate,
      period,
      descriptionAr: request.descriptionAr,
      descriptionEn: request.descriptionEn ?? "",
      sourceType: request.sourceType,
      sourceId: request.sourceId ?? null,
      status: "posted",
      totalDebit: bothSides,
      totalCredit: bothSides,
      postedBy: `system:${request.sourceType}`,
      postedAt: new Date(),
    })
    .returning();

  await tenantDb
    .insert(glLinesTable)
    .values(written.map((row) => ({ ...row, entryId: entry.id })));

  return { posted: true, entryId: entry.id, entryNo };
}

type GlEntry = typeof glEntriesTable.$inferSelect;

export type ReversalOptions = {
  /** who undid it, as the journal shows it */
  by: string;
  /** the day of the correction; never earlier than the entry it corrects */
  date?: string;
  /** replaces the text on every line */
  lineText?: string;
  descriptionAr: string;
  descriptionEn: string;
  /** a module's own reversal keeps its source, so the record shows both halves */
  source?: { type: LedgerRequest["sourceType"]; id: number };
  /** undoing a year's close happens inside the year it closed */
  intoClosedPeriod?: boolean;
};

/**
 * Undo a posted entry: the same lines with the sides swapped, dated the day of
 * the correction, so the month the mistake was found in stays as it was. An
 * entry dated ahead (next month's payroll) is reversed on its own date, never
 * before it existed. Call lockLedger first.
 */
export async function reverseEntry(
  tenantDb: TenantDb,
  entry: GlEntry,
  options: ReversalOptions,
): Promise<{ reversal: GlEntry } | { closed: string }> {
  const date = options.date ?? hotelToday();
  const reversalDate = entry.entryDate > date ? entry.entryDate : date;
  const period = reversalDate.slice(0, 7);
  if (!options.intoClosedPeriod && (await periodIsClosed(tenantDb, period)))
    return { closed: period };

  const lines = await tenantDb
    .select()
    .from(glLinesTable)
    .where(eq(glLinesTable.entryId, entry.id));

  const [reversal] = await tenantDb
    .insert(glEntriesTable)
    .values({
      entryNo: await nextEntryNo(tenantDb, period),
      entryDate: reversalDate,
      period,
      descriptionAr: options.descriptionAr,
      descriptionEn: options.descriptionEn,
      sourceType: options.source?.type ?? "manual",
      sourceId: options.source?.id ?? null,
      status: "posted",
      currency: entry.currency,
      exchangeRate: entry.exchangeRate,
      totalDebit: entry.totalCredit,
      totalCredit: entry.totalDebit,
      postedBy: options.by,
      postedAt: new Date(),
      reversesEntryId: entry.id,
    })
    .returning();

  await tenantDb.insert(glLinesTable).values(
    lines.map((line) => ({
      entryId: reversal.id,
      accountId: line.accountId,
      accountCode: line.accountCode,
      accountNameAr: line.accountNameAr,
      costCenter: line.costCenter,
      department: line.department,
      description: options.lineText || `Reversal of ${entry.entryNo}`,
      debit: line.credit,
      credit: line.debit,
      sourceDebit: line.sourceCredit,
      sourceCredit: line.sourceDebit,
    })),
  );

  await tenantDb
    .update(glEntriesTable)
    .set({ status: "reversed", reversedByEntryId: reversal.id })
    .where(eq(glEntriesTable.id, entry.id));

  return { reversal };
}

/**
 * Take a voided record out of the books: every entry it still has there is
 * reversed. A record that never reached the books has nothing to reverse, and
 * that is not an error. When the month is closed nothing is written, and the
 * caller must refuse the void: a record that is void on screen and alive in the
 * books is exactly what this exists to prevent.
 */
export async function reverseSource(
  tenantDb: TenantDb,
  source: { type: LedgerRequest["sourceType"]; id: number },
  options: { by: string; date?: string },
): Promise<{ entryNos: string[] } | { closed: string }> {
  await lockLedger(tenantDb);
  const entries = await tenantDb
    .select()
    .from(glEntriesTable)
    .where(
      and(
        eq(glEntriesTable.sourceType, source.type),
        eq(glEntriesTable.sourceId, source.id),
        eq(glEntriesTable.status, "posted"),
        isNull(glEntriesTable.reversesEntryId),
      ),
    )
    .orderBy(glEntriesTable.id);

  const entryNos: string[] = [];
  for (const entry of entries) {
    const result = await reverseEntry(tenantDb, entry, {
      by: options.by,
      date: options.date,
      descriptionAr: `إلغاء ${entry.descriptionAr}`,
      descriptionEn: `Void ${entry.descriptionEn}`,
      source,
    });
    if ("closed" in result) {
      // The first entry decides for the usual single-entry record; a later one
      // can only differ when it is dated ahead, and then nothing may stay half
      // done.
      if (entryNos.length > 0) {
        throw new Error(
          `the period ${result.closed} is closed; the void was rolled back`,
        );
      }
      return result;
    }
    entryNos.push(result.reversal.entryNo);
  }
  return { entryNos };
}

/** What a person reads when a void needs a month that is closed. */
export function closedPeriodRefusal(period: string): {
  message: string;
  messageAr: string;
} {
  return {
    message: `the period ${period} is closed; reopen it before reversing into it`,
    messageAr: `شهر ${period} مقفول؛ أعد فتحه قبل عكس القيد فيه`,
  };
}

/**
 * The journal entries a module's record produced, with their lines.
 *
 * Every posting carries the record it came from as (sourceType, sourceId), so
 * this is how a bill, a payroll run or a settled check shows what actually
 * reached the books - including nothing at all, when the posting was refused.
 * A record page and the accounting screen both read it from here so they can
 * never disagree about what was posted.
 */
export type SourceEntry = {
  id: number;
  entryNo: string;
  entryDate: string;
  period: string;
  descriptionAr: string;
  descriptionEn: string;
  status: string;
  totalDebit: string;
  totalCredit: string;
  currency: string;
  exchangeRate: string | null;
  lines: {
    entryId: number;
    accountCode: string;
    accountNameAr: string;
    accountNameEn: string | null;
    costCenter: string;
    description: string;
    debit: string;
    credit: string;
  }[];
};

export async function entriesForSource(
  tenantDb: TenantDb,
  sourceType: LedgerRequest["sourceType"],
  sourceId: number,
): Promise<SourceEntry[]> {
  const entries = await tenantDb
    .select({
      id: glEntriesTable.id,
      entryNo: glEntriesTable.entryNo,
      entryDate: glEntriesTable.entryDate,
      period: glEntriesTable.period,
      descriptionAr: glEntriesTable.descriptionAr,
      descriptionEn: glEntriesTable.descriptionEn,
      status: glEntriesTable.status,
      totalDebit: glEntriesTable.totalDebit,
      totalCredit: glEntriesTable.totalCredit,
      currency: glEntriesTable.currency,
      exchangeRate: glEntriesTable.exchangeRate,
    })
    .from(glEntriesTable)
    .where(
      and(
        eq(glEntriesTable.sourceType, sourceType),
        eq(glEntriesTable.sourceId, sourceId),
      ),
    )
    .orderBy(desc(glEntriesTable.id));

  if (entries.length === 0) return [];

  const lines = await tenantDb
    .select({
      entryId: glLinesTable.entryId,
      accountCode: glLinesTable.accountCode,
      accountNameAr: glLinesTable.accountNameAr,
      accountNameEn: glAccountsTable.nameEn,
      costCenter: glLinesTable.costCenter,
      description: glLinesTable.description,
      debit: glLinesTable.debit,
      credit: glLinesTable.credit,
    })
    .from(glLinesTable)
    .leftJoin(glAccountsTable, eq(glLinesTable.accountId, glAccountsTable.id))
    .where(
      inArray(
        glLinesTable.entryId,
        entries.map((entry) => entry.id),
      ),
    )
    .orderBy(glLinesTable.id);

  return entries.map((entry) => ({
    ...entry,
    lines: lines.filter((line) => line.entryId === entry.id),
  }));
}
