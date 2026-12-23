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
import { and, count, desc, eq, inArray } from "drizzle-orm";

type TenantDb = Parameters<
  Parameters<typeof import("@workspace/db").withTenant>[1]
>[0];

export type LedgerLine = {
  /** the account code as it appears in the chart, e.g. "5020" */
  accountCode: string;
  debit?: string | number;
  credit?: string | number;
  costCenter?: string;
  /** the department the cost belongs to, beside the cost centre */
  department?: string;
  description?: string;
};

export type LedgerRequest = {
  entryDate?: string;
  descriptionAr: string;
  descriptionEn?: string;
  sourceType:
    | "manual"
    | "restaurant"
    | "procurement"
    | "payroll"
    | "membership"
    | "sports"
    | "front_office";
  sourceId?: number | null;
  lines: LedgerLine[];
};

export type LedgerResult =
  | { posted: true; entryId: number; entryNo: string }
  | { posted: false; reason: string };

const cents = (value: string | number | undefined): number =>
  Math.round(Number(value ?? 0) * 100);

const fixed = (value: string | number | undefined): string =>
  (cents(value) / 100).toFixed(2);

export async function postToLedger(
  tenantDb: TenantDb,
  request: LedgerRequest,
): Promise<LedgerResult> {
  const codes = [...new Set(request.lines.map((line) => line.accountCode))];
  if (codes.length === 0) return { posted: false, reason: "no lines" };

  const accounts = await tenantDb
    .select({
      id: glAccountsTable.id,
      code: glAccountsTable.code,
      nameAr: glAccountsTable.nameAr,
      costCenter: glAccountsTable.costCenter,
      isPostable: glAccountsTable.isPostable,
    })
    .from(glAccountsTable);

  const byCode = new Map(accounts.map((account) => [account.code, account]));
  const missing = codes.filter((code) => !byCode.has(code));
  if (missing.length > 0) {
    return {
      posted: false,
      reason: `the chart of accounts has no ${missing.join(", ")}; load the standard chart or add the account`,
    };
  }
  const headings = codes.filter((code) => !byCode.get(code)?.isPostable);
  if (headings.length > 0) {
    return {
      posted: false,
      reason: `${headings.join(", ")} is a heading, not a postable account`,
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
    };
  }
  if (debitTotal === 0) {
    return { posted: false, reason: "the entry is zero on both sides" };
  }

  const entryDate = request.entryDate ?? new Date().toISOString().slice(0, 10);
  const period = entryDate.slice(0, 7);

  // A closed month is closed to every module, not only to manual entries:
  // the source record (a settled check, an approved payroll) still stands,
  // and the caller shows this reason so someone can reopen the month or
  // post the entry by hand.
  const [periodRow] = await tenantDb
    .select({ status: glPeriodsTable.status })
    .from(glPeriodsTable)
    .where(eq(glPeriodsTable.period, period))
    .limit(1);
  if (periodRow?.status === "closed") {
    return {
      posted: false,
      reason: `the period ${period} is closed; reopen it before posting into it`,
    };
  }

  const [seq] = await tenantDb
    .select({ total: count() })
    .from(glEntriesTable)
    .where(eq(glEntriesTable.period, period));
  const entryNo = `JE-${period.replace("-", "")}-${String((seq?.total ?? 0) + 1).padStart(4, "0")}`;

  const [entry] = await tenantDb
    .insert(glEntriesTable)
    .values({
      entryNo,
      entryDate,
      period,
      descriptionAr: request.descriptionAr,
      descriptionEn: request.descriptionEn ?? "",
      sourceType: request.sourceType,
      sourceId: request.sourceId ?? null,
      status: "posted",
      totalDebit: fixed(debitTotal / 100),
      totalCredit: fixed(creditTotal / 100),
      postedBy: `system:${request.sourceType}`,
      postedAt: new Date(),
    })
    .returning();

  await tenantDb
    .insert(glLinesTable)
    .values(rows.map((row) => ({ ...row, entryId: entry.id })));

  return { posted: true, entryId: entry.id, entryNo };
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
  lines: {
    entryId: number;
    accountCode: string;
    accountNameAr: string;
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
      costCenter: glLinesTable.costCenter,
      description: glLinesTable.description,
      debit: glLinesTable.debit,
      credit: glLinesTable.credit,
    })
    .from(glLinesTable)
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
