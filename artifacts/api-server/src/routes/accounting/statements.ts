/**
 * Accounting · the statements an accountant reads the ledger through.
 *
 *   one account     what it opened with, every line since, and where it stands
 *   balance sheet   what the hotel owns and owes on a day
 *   aged debts      who owes, or is owed, and for how long
 *
 * All of them read posted entries only. The aged lists come from the bills and
 * the guest accounts themselves, and are put beside the ledger's own figure, so
 * a difference between the two shows instead of hiding.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  clientAccountsTable,
  clientLinesTable,
  folioPostingsTable,
  foliosTable,
  glAccountsTable,
  glEntriesTable,
  glLinesTable,
  supplierInvoicePaymentsTable,
  supplierInvoicesTable,
  suppliersTable,
  withTenant,
  type ClientAccount,
  type ClientLine,
} from "@workspace/db";
import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  lt,
  ne,
  sql,
} from "drizzle-orm";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  AccountStatementQuery,
  AgingQuery,
  AsOfDateQuery,
} from "../../validation/schemas.js";
import {
  ageDebts,
  balanceSheetFrom,
  type AccountBalance,
  type Debt,
} from "../../lib/financial-statements.js";
import { openCharges } from "../../lib/client-accounts.js";
import { hotelToday } from "../../lib/business-date.js";
import { toCsv } from "../../lib/csv.js";
import { BOOKS_CURRENCY, inTheBooks } from "../../lib/ledger.js";
import { addDays, isValidDate } from "../../lib/rates.js";
import { getTenantId } from "../../lib/request-utils.js";

const router: Router = Router();

/** More lines than this is a shorter range, not a longer page. */
const MOST_LINES = 5_000;

const round = (value: number) => Math.round(value * 100) / 100;

const debitSum = sql<number>`coalesce(sum(${glLinesTable.debit}), 0)`.mapWith(
  Number,
);
const creditSum = sql<number>`coalesce(sum(${glLinesTable.credit}), 0)`.mapWith(
  Number,
);

export function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (propertyId) return propertyId;
  res.status(400).json({
    success: false,
    message: "معرّف الفندق مطلوب",
    messageEn: "propertyId required",
  });
  return null;
}

/** A heading stands for every account under it, however deep. */
function accountAndBelow(
  accounts: Array<{ id: number; parentId: number | null }>,
  id: number,
): number[] {
  const found = [id];
  // `found` grows while it is walked; an account is only ever added once.
  for (const parent of found)
    for (const account of accounts)
      if (account.parentId === parent && !found.includes(account.id))
        found.push(account.id);
  return found;
}

router.get(
  "/accounts/:id/statement",
  requirePermission("accounting", "view"),
  validate({ params: IdParams, query: AccountStatementQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);
      const to = String(req.query.to ?? "") || hotelToday();
      const from = String(req.query.from ?? "") || `${to.slice(0, 7)}-01`;
      if (from > to) {
        res.status(400).json({
          success: false,
          message: "تاريخ البداية بعد تاريخ النهاية",
          messageEn: "the start date is after the end date",
        });
        return;
      }

      const data = await withTenant(propertyId, async (tenantDb) => {
        const accounts = await tenantDb.select().from(glAccountsTable);
        const account = accounts.find((row) => row.id === id);
        if (!account) return null;
        const ids = accountAndBelow(accounts, id);
        const ofAccount = and(inTheBooks, inArray(glLinesTable.accountId, ids));

        const [before] = await tenantDb
          .select({ debit: debitSum, credit: creditSum })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .where(and(ofAccount, lt(glEntriesTable.entryDate, from)));

        const lines = await tenantDb
          .select({
            id: glLinesTable.id,
            entryId: glEntriesTable.id,
            entryNo: glEntriesTable.entryNo,
            entryDate: glEntriesTable.entryDate,
            sourceType: glEntriesTable.sourceType,
            sourceId: glEntriesTable.sourceId,
            descriptionAr: glEntriesTable.descriptionAr,
            descriptionEn: glEntriesTable.descriptionEn,
            lineDescription: glLinesTable.description,
            accountCode: glLinesTable.accountCode,
            costCenter: glLinesTable.costCenter,
            debit: sql<number>`${glLinesTable.debit}`.mapWith(Number),
            credit: sql<number>`${glLinesTable.credit}`.mapWith(Number),
          })
          .from(glLinesTable)
          .innerJoin(
            glEntriesTable,
            eq(glLinesTable.entryId, glEntriesTable.id),
          )
          .where(
            and(
              ofAccount,
              gte(glEntriesTable.entryDate, from),
              lte(glEntriesTable.entryDate, to),
            ),
          )
          .orderBy(
            asc(glEntriesTable.entryDate),
            asc(glEntriesTable.id),
            asc(glLinesTable.id),
          )
          .limit(MOST_LINES + 1);

        // Read the way the account reads: a supplier's balance is what is
        // owed, not a negative amount of something owned.
        const sign = account.normalBalance === "credit" ? -1 : 1;
        const opening = round(sign * (before.debit - before.credit));
        let balance = opening;
        return {
          account: {
            id: account.id,
            code: account.code,
            nameAr: account.nameAr,
            nameEn: account.nameEn,
            accountType: account.accountType,
            normalBalance: account.normalBalance,
          },
          from,
          to,
          opening,
          lines: lines.map((line) => {
            balance = round(balance + sign * (line.debit - line.credit));
            return { ...line, balance };
          }),
          totals: {
            debit: round(lines.reduce((sum, line) => sum + line.debit, 0)),
            credit: round(lines.reduce((sum, line) => sum + line.credit, 0)),
          },
          closing: balance,
        };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "الحساب غير موجود",
          messageEn: "account not found",
        });
        return;
      }
      if (data.lines.length > MOST_LINES) {
        res.status(400).json({
          success: false,
          message: `الكشف أكثر من ${MOST_LINES} سطر؛ اختر مدة أقصر`,
          messageEn: `the statement is longer than ${MOST_LINES} lines; choose a shorter range`,
        });
        return;
      }
      if (req.query.format === "csv") {
        type Row = (typeof data.lines)[number];
        const body = toCsv<Partial<Row>>(
          [
            {
              entryDate: from,
              descriptionAr: "رصيد أول المدة",
              balance: data.opening,
            },
            ...data.lines,
          ],
          [
            {
              key: "date",
              headerAr: "التاريخ",
              headerEn: "Date",
              value: (r) => r.entryDate,
            },
            {
              key: "entryNo",
              headerAr: "رقم القيد",
              headerEn: "Entry no.",
              value: (r) => r.entryNo,
            },
            {
              key: "account",
              headerAr: "الحساب",
              headerEn: "Account",
              value: (r) => r.accountCode,
            },
            {
              key: "description",
              headerAr: "البيان",
              headerEn: "Description",
              value: (r) => r.lineDescription || r.descriptionAr,
            },
            {
              key: "debit",
              headerAr: "مدين",
              headerEn: "Debit",
              value: (r) => r.debit,
            },
            {
              key: "credit",
              headerAr: "دائن",
              headerEn: "Credit",
              value: (r) => r.credit,
            },
            {
              key: "balance",
              headerAr: "الرصيد",
              headerEn: "Balance",
              value: (r) => r.balance,
            },
          ],
        );
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="account-${data.account.id}-${from}-${to}.csv"`,
        );
        res.send(body);
        return;
      }
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/balance-sheet",
  requirePermission("accounting", "view"),
  validate({ query: AsOfDateQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const date = String(req.query.date ?? "") || hotelToday();
      const rows: AccountBalance[] = await withTenant(propertyId, (tenantDb) =>
        tenantDb
          .select({
            accountId: glAccountsTable.id,
            code: glAccountsTable.code,
            nameAr: glAccountsTable.nameAr,
            nameEn: glAccountsTable.nameEn,
            accountType: glAccountsTable.accountType,
            debit: debitSum,
            credit: creditSum,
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
          .where(and(inTheBooks, lte(glEntriesTable.entryDate, date)))
          .groupBy(glAccountsTable.id)
          .orderBy(asc(glAccountsTable.code)),
      );
      res.json({ success: true, data: { date, ...balanceSheetFrom(rows) } });
    } catch (err) {
      next(err);
    }
  },
);

/** The date written on the bill, or the supplier's terms counted from its day. */
function dueOn(
  written: string,
  billed: string,
  termsDays: number,
  asOf: string,
): string {
  if (isValidDate(written)) return written;
  return isValidDate(billed) ? addDays(billed, termsDays) : asOf;
}

/** What the hotel still owes its suppliers on a day, one row to a bill. */
async function unpaidBills(tenantDb: any, date: string): Promise<Debt[]> {
  const bills = await tenantDb
    .select({
      id: supplierInvoicesTable.id,
      partyId: supplierInvoicesTable.supplierId,
      name: suppliersTable.name,
      nameAr: suppliersTable.nameAr,
      document: supplierInvoicesTable.invoiceNumber,
      date: supplierInvoicesTable.invoiceDate,
      dueDate: supplierInvoicesTable.dueDate,
      termsDays: suppliersTable.paymentTermsDays,
      currency: supplierInvoicesTable.currency,
      total: sql<number>`${supplierInvoicesTable.totalAmount}`.mapWith(Number),
      paid: sql<number>`coalesce((
        select sum(p.amount) from ${supplierInvoicePaymentsTable} p
         where p.invoice_id = ${supplierInvoicesTable.id}
           and (p.paid_at at time zone ${process.env.BUSINESS_TIMEZONE || "Africa/Cairo"})::date <= ${date}::date
      ), 0)`.mapWith(Number),
    })
    .from(supplierInvoicesTable)
    .innerJoin(
      suppliersTable,
      eq(supplierInvoicesTable.supplierId, suppliersTable.id),
    )
    .where(
      and(
        ne(supplierInvoicesTable.status, "void"),
        lte(supplierInvoicesTable.invoiceDate, date),
      ),
    );
  return bills.map((bill: any) => ({
    ...bill,
    partyKey: String(bill.partyId),
    dueDate: dueOn(bill.dueDate, bill.date, bill.termsDays, date),
    amount: round(bill.total - bill.paid),
  }));
}

/** What guests still owe on a day. An account is due the day its guest leaves. */
async function unpaidFolios(tenantDb: any, date: string): Promise<Debt[]> {
  const folios = await tenantDb
    .select({
      id: foliosTable.id,
      name: foliosTable.guestName,
      date: foliosTable.checkInDate,
      dueDate: foliosTable.checkOutDate,
      currency: foliosTable.currency,
      amount:
        sql<number>`coalesce(sum(${folioPostingsTable.amount}), 0)`.mapWith(
          Number,
        ),
    })
    .from(foliosTable)
    .innerJoin(
      folioPostingsTable,
      eq(folioPostingsTable.folioId, foliosTable.id),
    )
    .where(
      and(
        sql`${folioPostingsTable.voidedAt} is null`,
        lte(folioPostingsTable.businessDate, date),
      ),
    )
    .groupBy(foliosTable.id);
  return folios.map((folio: any) => ({
    ...folio,
    // Two guests can share a name, and one guest's stays are separate accounts.
    partyKey: `folio-${folio.id}`,
    nameAr: "",
    document: `#${folio.id}`,
    dueDate: dueOn(folio.dueDate, folio.date, 0, date),
    amount: round(folio.amount),
  }));
}

/** What companies still owe on a day, each charge less what has cleared it. */
async function unpaidClients(tenantDb: any, date: string): Promise<Debt[]> {
  const rows: { line: ClientLine; client: ClientAccount }[] = await tenantDb
    .select({ line: clientLinesTable, client: clientAccountsTable })
    .from(clientLinesTable)
    .innerJoin(
      clientAccountsTable,
      eq(clientLinesTable.clientId, clientAccountsTable.id),
    )
    .where(
      and(
        isNull(clientLinesTable.voidedAt),
        lte(clientLinesTable.lineDate, date),
      ),
    );
  const byClient = new Map<number, typeof rows>();
  for (const row of rows)
    byClient.set(row.client.id, [...(byClient.get(row.client.id) ?? []), row]);
  return [...byClient.values()].flatMap((own) => {
    const { client } = own[0];
    const debt = {
      // the account is the document to open
      id: client.id,
      partyKey: String(client.id),
      name: client.nameEn || client.nameAr,
      nameAr: client.nameAr,
      currency: BOOKS_CURRENCY,
    };
    const { open, credit } = openCharges(own.map((row) => row.line));
    return [
      ...open.map((line) => ({
        ...debt,
        document: line.folioId ? `#${line.folioId} ${line.note}` : line.note,
        date: line.lineDate,
        dueDate: line.dueDate,
        amount: line.left,
      })),
      { ...debt, document: "", date, dueDate: date, amount: -credit },
    ];
  });
}

const AGED = {
  company: { account: "1080", sign: 1, read: unpaidClients },
  payable: { account: "2010", sign: -1, read: unpaidBills },
  receivable: { account: "1030", sign: 1, read: unpaidFolios },
} as const;

router.get(
  "/aging",
  requirePermission("accounting", "view"),
  validate({ query: AgingQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const { account, sign, read } = AGED[req.query.side as keyof typeof AGED];
      const date = String(req.query.date ?? "") || hotelToday();

      const data = await withTenant(propertyId, async (tenantDb) => {
        const aged = ageDebts(await read(tenantDb, date), date);
        // Set beside the list currency by currency: a bill in dollars is on the
        // list in dollars, and in the books at what those were worth.
        const books = await tenantDb
          .select({
            currency: glEntriesTable.currency,
            worth:
              sql<number>`sum(${glLinesTable.debit} - ${glLinesTable.credit})`.mapWith(
                Number,
              ),
            amount:
              sql<number>`sum(coalesce(${glLinesTable.sourceDebit}, ${glLinesTable.debit}) - coalesce(${glLinesTable.sourceCredit}, ${glLinesTable.credit}))`.mapWith(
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
              eq(glAccountsTable.code, account),
              lte(glEntriesTable.entryDate, date),
            ),
          )
          .groupBy(glEntriesTable.currency);
        const differences = [
          ...new Set([
            BOOKS_CURRENCY,
            ...books.map((row) => row.currency),
            ...aged.totals.map((row) => row.currency),
          ]),
        ].map((currency) => ({
          currency,
          difference: round(
            sign *
              (books.find((row) => row.currency === currency)?.amount ?? 0) -
              (aged.totals.find((row) => row.currency === currency)?.total ??
                0),
          ),
        }));
        return {
          side: req.query.side,
          date,
          ...aged,
          ledger: {
            account,
            balance: round(
              sign * books.reduce((sum, row) => sum + row.worth, 0),
            ),
            difference: differences[0].difference,
            foreign: differences.slice(1).filter((row) => row.difference !== 0),
          },
        };
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
