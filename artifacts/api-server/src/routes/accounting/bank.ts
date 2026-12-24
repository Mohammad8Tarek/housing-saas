/**
 * Accounting · Bank reconciliation.
 *
 * The bank's statement comes in as lines, and each is matched with the ledger
 * lines that are the same money. What is left on either side explains why the
 * two balances differ. Money the bank moved and the books never heard of, like
 * a fee, is posted from here as it is matched.
 *
 * An account is reconciled up to a day once every line of the bank up to it is
 * matched and the lines come to the balance printed on the statement. From
 * then on nothing up to that day changes, until it is undone.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import {
  bankLinesTable,
  bankMatchesTable,
  bankMatchLinesTable,
  bankReconciliationsTable,
  glAccountsTable,
  glEntriesTable,
  glLinesTable,
  withTenant,
  type OpenItem,
} from "@workspace/db";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { mayHere, requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import {
  BankImportBody,
  BankLineBody,
  BankMatchBody,
  BankReconcileBody,
  IdParams,
} from "../../validation/schemas.js";
import { logActivity } from "../../lib/activity-logger.js";
import {
  STATEMENT_COLUMNS,
  certainPairs,
  newRows,
  readStatement,
  type StatementRow,
} from "../../lib/bank-statement.js";
import { hotelToday } from "../../lib/business-date.js";
import { readControls } from "../../lib/controls.js";
import { csvTemplate, issue, parseCsv } from "../../lib/csv.js";
import { inTheBooks, lockLedger, postToLedger } from "../../lib/ledger.js";
import { Refusal } from "../../lib/refusal.js";
import { actorOf, money } from "../procurement/shared.js";
import { requireProperty } from "./statements.js";

const router: Router = Router();

const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);
const total = (rows: Array<{ amount: unknown }>) =>
  rows.reduce((sum, row) => sum + cents(row.amount), 0) / 100;

type Handler = (
  req: Request,
  res: Response,
  propertyId: number,
) => Promise<void>;
const inHotel =
  (handler: Handler) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (propertyId) await handler(req, res, propertyId);
    } catch (err) {
      next(err);
    }
  };

/** An account that can stand for one at a bank. */
async function bankAccount(tenantDb: any, id: number) {
  const [account] = await tenantDb
    .select()
    .from(glAccountsTable)
    .where(eq(glAccountsTable.id, id));
  if (!account || account.accountType !== "asset" || !account.isPostable)
    throw new Refusal(
      404,
      "choose an asset account that takes entries",
      "اختر حساب أصول يقبل القيود",
    );
  return account;
}

async function lastReconciled(tenantDb: any, accountId: number) {
  const [last] = await tenantDb
    .select()
    .from(bankReconciliationsTable)
    .where(eq(bankReconciliationsTable.accountId, accountId))
    .orderBy(desc(bankReconciliationsTable.statementDate))
    .limit(1);
  return last ?? null;
}

/** Refuses a change to a day the account was already reconciled up to. */
async function stillOpen(tenantDb: any, accountId: number, date: string) {
  const last = await lastReconciled(tenantDb, accountId);
  if (last && date <= last.statementDate)
    throw new Refusal(
      409,
      `the account is reconciled up to ${last.statementDate}; undo that first`,
      `الحساب متطابق لحد ${last.statementDate}؛ الغِ المطابقة دي الأول`,
    );
}

const bookAmount = sql<number>`${glLinesTable.debit} - ${glLinesTable.credit}`;

/** The account's posted ledger lines, each with the match it is in. */
const booksOf = (tenantDb: any, accountId: number, ...filters: any[]) =>
  tenantDb
    .select({
      id: glLinesTable.id,
      entryId: glEntriesTable.id,
      entryNo: glEntriesTable.entryNo,
      reversesEntryId: glEntriesTable.reversesEntryId,
      date: glEntriesTable.entryDate,
      descriptionAr: glEntriesTable.descriptionAr,
      descriptionEn: glEntriesTable.descriptionEn,
      lineDescription: glLinesTable.description,
      amount: bookAmount.mapWith(Number),
      matchId: bankMatchLinesTable.matchId,
    })
    .from(glLinesTable)
    .innerJoin(glEntriesTable, eq(glLinesTable.entryId, glEntriesTable.id))
    .leftJoin(
      bankMatchLinesTable,
      eq(bankMatchLinesTable.glLineId, glLinesTable.id),
    )
    .leftJoin(
      bankMatchesTable,
      eq(bankMatchesTable.id, bankMatchLinesTable.matchId),
    )
    .where(and(inTheBooks, eq(glLinesTable.accountId, accountId), ...filters))
    .orderBy(asc(glEntriesTable.entryDate), asc(glLinesTable.id));

const bankOf = (tenantDb: any, accountId: number, ...filters: any[]) =>
  tenantDb
    .select({
      id: bankLinesTable.id,
      date: bankLinesTable.lineDate,
      description: bankLinesTable.description,
      reference: bankLinesTable.reference,
      amount: sql<number>`${bankLinesTable.amount}`.mapWith(Number),
      matchId: bankLinesTable.matchId,
    })
    .from(bankLinesTable)
    .leftJoin(bankMatchesTable, eq(bankMatchesTable.id, bankLinesTable.matchId))
    .where(and(eq(bankLinesTable.accountId, accountId), ...filters))
    .orderBy(asc(bankLinesTable.lineDate), asc(bankLinesTable.id));

const noMatch = isNull(bankMatchesTable.id);
const unmatched = {
  books: (tenantDb: any, id: number) => booksOf(tenantDb, id, noMatch),
  bank: (tenantDb: any, id: number) => bankOf(tenantDb, id, noMatch),
};

/** Both balances on a day, and the lines that were open on it. */
/** Lines the system words are English only; their entry has the Arabic. */
const inArabic = (text: string) => (/[\u0600-\u06FF]/.test(text) ? text : "");

async function standingOn(tenantDb: any, accountId: number, date: string) {
  const openThen = or(noMatch, gt(bankMatchesTable.settledOn, date));
  const [books] = await tenantDb
    .select({
      amount: sql<number>`coalesce(sum(${bookAmount}), 0)`.mapWith(Number),
    })
    .from(glLinesTable)
    .innerJoin(glEntriesTable, eq(glLinesTable.entryId, glEntriesTable.id))
    .where(
      and(
        inTheBooks,
        eq(glLinesTable.accountId, accountId),
        lte(glEntriesTable.entryDate, date),
      ),
    );
  const [bank] = await tenantDb
    .select({
      amount: sql<number>`coalesce(sum(${bankLinesTable.amount}), 0)`.mapWith(
        Number,
      ),
    })
    .from(bankLinesTable)
    .where(
      and(
        eq(bankLinesTable.accountId, accountId),
        lte(bankLinesTable.lineDate, date),
      ),
    );
  return {
    bookBalance: books.amount as number,
    bankBalance: bank.amount as number,
    openBooks: await booksOf(
      tenantDb,
      accountId,
      lte(glEntriesTable.entryDate, date),
      openThen,
    ),
    openBank: await bankOf(
      tenantDb,
      accountId,
      lte(bankLinesTable.lineDate, date),
      openThen,
    ),
  };
}

/** Ties lines together as one movement of money. */
async function tie(
  tenantDb: any,
  accountId: number,
  by: string,
  bank: Array<{ id: number; date: string }>,
  books: Array<{ id: number; date: string }>,
): Promise<number> {
  const settledOn = [...bank, ...books]
    .map((row) => row.date)
    .sort()
    .at(-1)!;
  const [match] = await tenantDb
    .insert(bankMatchesTable)
    .values({ accountId, settledOn, createdBy: by })
    .returning();
  if (bank.length > 0)
    await tenantDb
      .update(bankLinesTable)
      .set({ matchId: match.id })
      .where(
        inArray(
          bankLinesTable.id,
          bank.map((row) => row.id),
        ),
      );
  if (books.length > 0)
    await tenantDb
      .insert(bankMatchLinesTable)
      .values(books.map((row) => ({ glLineId: row.id, matchId: match.id })));
  return match.id;
}

router.get(
  "/bank/template.csv",
  requirePermission("accounting", "view"),
  (_req: Request, res: Response) => {
    const body = csvTemplate<Record<string, string>>(
      Object.entries(STATEMENT_COLUMNS).map(([key, [headerAr, headerEn]]) => ({
        key,
        headerAr,
        headerEn,
        value: (row) => row[key],
      })),
      {
        date: hotelToday(),
        description: "إيداع",
        reference: "12345",
        moneyIn: "1500.00",
        moneyOut: "",
      },
    );
    res
      .type("text/csv; charset=utf-8")
      .attachment("bank-statement-template.csv")
      .send(body);
  },
);

router.get(
  "/bank/:id",
  requirePermission("accounting", "view"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const id = Number(req.params.id);
    const data = await withTenant(propertyId, async (tenantDb) => {
      await bankAccount(tenantDb, id);
      const bank = await unmatched.bank(tenantDb, id);
      const books = await unmatched.books(tenantDb, id);
      const matches = await tenantDb
        .select()
        .from(bankMatchesTable)
        .where(eq(bankMatchesTable.accountId, id))
        .orderBy(desc(bankMatchesTable.id))
        .limit(50);
      const ids = matches.map((match) => match.id);
      const inside = ids.length
        ? {
            bank: await bankOf(
              tenantDb,
              id,
              inArray(bankLinesTable.matchId, ids),
            ),
            books: await booksOf(
              tenantDb,
              id,
              inArray(bankMatchLinesTable.matchId, ids),
            ),
          }
        : { bank: [], books: [] };
      const { bookBalance, bankBalance } = await standingOn(
        tenantDb,
        id,
        "9999-12-31",
      );
      return {
        bookBalance,
        bankBalance,
        bank,
        books,
        matches: matches.map((match) => ({
          ...match,
          bank: inside.bank.filter((row: any) => row.matchId === match.id),
          books: inside.books.filter((row: any) => row.matchId === match.id),
        })),
        reconciliations: await tenantDb
          .select()
          .from(bankReconciliationsTable)
          .where(eq(bankReconciliationsTable.accountId, id))
          .orderBy(desc(bankReconciliationsTable.statementDate)),
      };
    });
    res.json({ success: true, data });
  }),
);

router.post(
  "/bank/:id/lines",
  requirePermission("accounting", "create"),
  validate({ params: IdParams, body: BankLineBody }),
  inHotel(async (req, res, propertyId) => {
    const accountId = Number(req.params.id);
    const { date, ...body } = BankLineBody.parse(req.body);
    const [line] = await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      await bankAccount(tenantDb, accountId);
      await stillOpen(tenantDb, accountId, date);
      return tenantDb
        .insert(bankLinesTable)
        .values({
          accountId,
          lineDate: date,
          ...body,
          amount: money(body.amount),
          createdBy: actorOf(req).name,
        })
        .returning();
    });
    res.status(201).json({ success: true, data: line });
  }),
);

router.delete(
  "/bank/lines/:id",
  requirePermission("accounting", "create"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const id = Number(req.params.id);
    const line = await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      const [found] = await tenantDb
        .select()
        .from(bankLinesTable)
        .where(eq(bankLinesTable.id, id));
      if (!found) throw new Refusal(404, "line not found", "السطر غير موجود");
      if (found.matchId)
        throw new Refusal(
          409,
          "the line is matched; undo the match first",
          "السطر متطابق؛ فك المطابقة الأول",
        );
      await stillOpen(tenantDb, found.accountId, found.lineDate);
      await tenantDb.delete(bankLinesTable).where(eq(bankLinesTable.id, id));
      return found;
    });
    const actor = actorOf(req);
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Removed bank line of ${line.lineDate}: ${line.amount}`,
      actionType: "DELETE",
      module: "accounting",
      entityType: "bank_line",
      entityId: id,
      details: line,
      severity: "warning",
    });
    res.json({ success: true });
  }),
);

router.post(
  "/bank/:id/import",
  requirePermission("accounting", "create"),
  validate({ params: IdParams, body: BankImportBody }),
  inHotel(async (req, res, propertyId) => {
    const accountId = Number(req.params.id);
    const { csv, dryRun } = BankImportBody.parse(req.body);
    const parsed = parseCsv(csv);
    const { missing, issues, rows } = readStatement(parsed);
    if (missing.length > 0)
      throw new Refusal(
        400,
        `the file is missing: ${missing.join(", ")}`,
        `الملف ناقص الأعمدة: ${missing.join("، ")}`,
      );
    const actor = actorOf(req);
    const data = await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      await bankAccount(tenantDb, accountId);
      const last = await lastReconciled(tenantDb, accountId);
      const known: StatementRow[] = await bankOf(tenantDb, accountId);
      const fresh = newRows(rows, known);
      const late = last
        ? fresh.filter((row) => row.date <= last.statementDate)
        : [];
      if (late.length > 0)
        issues.push(
          issue(
            0,
            "التاريخ",
            `${late.length} new lines are dated on or before ${last!.statementDate}, which is already reconciled.`,
            `${late.length} سطر جديد تاريخهم لحد ${last!.statementDate}، والمدة دي متطابقة خلاص.`,
          ),
        );
      const write = dryRun === false && issues.length === 0;
      if (write)
        for (let from = 0; from < fresh.length; from += 1_000)
          await tenantDb.insert(bankLinesTable).values(
            fresh.slice(from, from + 1_000).map(({ date, ...row }) => ({
              accountId,
              lineDate: date,
              ...row,
              amount: money(row.amount),
              createdBy: actor.name,
            })),
          );
      return {
        total: parsed.rows.length,
        toCreate: fresh.length,
        known: rows.length - fresh.length,
        issues,
        written: write,
      };
    });
    if (data.written)
      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Imported ${data.toCreate} bank lines`,
        actionType: "CREATE",
        module: "accounting",
        entityType: "bank_line",
        entityId: accountId,
        severity: "info",
      });
    res.json({ success: true, data });
  }),
);

/** Everything with only one possible partner, in one press. */
router.post(
  "/bank/:id/auto-match",
  requirePermission("accounting", "create"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const accountId = Number(req.params.id);
    const by = actorOf(req).name;
    const matched = await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      await bankAccount(tenantDb, accountId);
      const bank = await unmatched.bank(tenantDb, accountId);
      let books = await unmatched.books(tenantDb, accountId);
      let count = 0;

      // An entry and its reversal cancel out, and the bank never saw either.
      const byEntry = new Map<number, any[]>();
      for (const row of books)
        byEntry.set(row.entryId, [...(byEntry.get(row.entryId) ?? []), row]);
      const cancelled = new Set<number>();
      for (const [, lines] of byEntry) {
        const original = byEntry.get(lines[0].reversesEntryId);
        if (!original || total([...lines, ...original]) !== 0) continue;
        await tie(tenantDb, accountId, by, [], [...lines, ...original]);
        for (const row of [...lines, ...original]) cancelled.add(row.id);
        count++;
      }
      books = books.filter((row: any) => !cancelled.has(row.id));

      const bankById = new Map(bank.map((row: any) => [row.id, row]));
      const bookById = new Map(books.map((row: any) => [row.id, row]));
      for (const [bankId, bookId] of certainPairs(bank, books)) {
        await tie(
          tenantDb,
          accountId,
          by,
          [bankById.get(bankId) as any],
          [bookById.get(bookId) as any],
        );
        count++;
      }
      return count;
    });
    res.json({ success: true, data: { matched } });
  }),
);

router.post(
  "/bank/:id/matches",
  requirePermission("accounting", "create"),
  validate({ params: IdParams, body: BankMatchBody }),
  inHotel(async (req, res, propertyId) => {
    const accountId = Number(req.params.id);
    const body = BankMatchBody.parse(req.body);
    const actor = actorOf(req);
    const result = await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      const account = await bankAccount(tenantDb, accountId);
      const pick = async (rows: Promise<any[]>, ids: number[]) => {
        const wanted = new Set(ids);
        const found = (await rows).filter((row) => wanted.has(row.id));
        if (found.length !== wanted.size)
          throw new Refusal(
            409,
            "some of these lines are gone or already matched; refresh and choose again",
            "بعض السطور دي اتطابقت أو اتشالت؛ حدّث الصفحة واختر تاني",
          );
        return found;
      };
      const bank = await pick(
        unmatched.bank(tenantDb, accountId),
        body.bankLineIds,
      );
      const books = await pick(
        unmatched.books(tenantDb, accountId),
        body.bookLineIds,
      );
      const gap = (cents(total(bank)) - cents(total(books))) / 100;
      if (gap === 0) {
        if (body.difference)
          throw new Refusal(
            409,
            "the two sides already agree, so there is no difference to post",
            "الجانبين متساويين، فمفيش فرق يترحّل",
          );
        return {
          matchId: await tie(tenantDb, accountId, actor.name, bank, books),
          entryNo: null,
        };
      }
      if (!body.difference)
        throw new Refusal(
          400,
          `the two sides differ by ${money(gap)}; choose other lines, or the account the difference goes to`,
          `الفرق بين الجانبين ${money(gap)}؛ غيّر السطور أو اختر الحساب اللي يتقيد عليه الفرق`,
        );
      if (bank.length === 0)
        throw new Refusal(
          400,
          "choose the bank line the difference comes from",
          "اختر سطر البنك اللي الفرق جاي منه",
        );

      if (!mayHere(req, "accounting", "post"))
        throw new Refusal(
          403,
          "posting the difference needs the permission to post entries",
          "ترحيل الفرق محتاج صلاحية ترحيل القيود",
        );
      if ((await readControls(tenantDb)).separateEntryPosting)
        throw new Refusal(
          403,
          "entries here are typed by one person and posted by another; write this one in the journal, then match it",
          "القيود هنا شخص يسجّلها وشخص تاني يرحّلها؛ اكتب القيد في اليومية وبعد ترحيله طابقه",
        );
      if (body.difference.accountId === accountId)
        throw new Refusal(
          400,
          "choose another account for the difference",
          "اختر حساب تاني للفرق",
        );
      const [other] = await tenantDb
        .select()
        .from(glAccountsTable)
        .where(eq(glAccountsTable.id, body.difference.accountId));
      if (!other)
        throw new Refusal(404, "account not found", "الحساب غير موجود");

      const text =
        body.difference.description ||
        bank.map((row) => row.description || row.reference).find(Boolean) ||
        "فرق مطابقة البنك";
      const date = bank
        .map((row) => row.date as string)
        .sort()
        .at(-1)!;
      const amount = money(Math.abs(gap));
      const [debit, credit] =
        gap > 0 ? [account.code, other.code] : [other.code, account.code];
      const entry = await postToLedger(tenantDb, {
        entryDate: date,
        descriptionAr: text,
        descriptionEn: text,
        sourceType: "bank",
        sourceId: bank[0].id,
        lines: [
          { accountCode: debit, debit: amount, description: text },
          { accountCode: credit, credit: amount, description: text },
        ],
      });
      if (!entry.posted)
        throw new Refusal(
          409,
          `the difference was not posted: ${entry.reason}`,
          `الفرق ما اترحّلش: ${entry.reasonAr}`,
        );
      const added = await booksOf(
        tenantDb,
        accountId,
        eq(glEntriesTable.id, entry.entryId),
      );
      return {
        matchId: await tie(tenantDb, accountId, actor.name, bank, [
          ...books,
          ...added,
        ]),
        entryNo: entry.entryNo,
      };
    });
    if (result.entryNo)
      await logActivity({
        req,
        propertyId,
        username: actor.name,
        userId: actor.userId,
        action: `Posted ${result.entryNo} from the bank statement`,
        actionType: "POST",
        module: "accounting",
        entityType: "bank_match",
        entityId: result.matchId,
        severity: "info",
      });
    res.status(201).json({ success: true, data: result });
  }),
);

/** The lines are open again. An entry posted with the match stays posted. */
router.delete(
  "/bank/matches/:id",
  requirePermission("accounting", "create"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const id = Number(req.params.id);
    await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      const [match] = await tenantDb
        .select()
        .from(bankMatchesTable)
        .where(eq(bankMatchesTable.id, id));
      if (!match)
        throw new Refusal(404, "match not found", "المطابقة غير موجودة");
      await stillOpen(tenantDb, match.accountId, match.settledOn);
      await tenantDb
        .delete(bankMatchesTable)
        .where(eq(bankMatchesTable.id, id));
    });
    res.json({ success: true });
  }),
);

router.post(
  "/bank/:id/reconciliations",
  requirePermission("accounting", "close_period"),
  validate({ params: IdParams, body: BankReconcileBody }),
  inHotel(async (req, res, propertyId) => {
    const accountId = Number(req.params.id);
    const { statementDate, statementBalance } = BankReconcileBody.parse(
      req.body,
    );
    if (statementDate > hotelToday())
      throw new Refusal(
        400,
        "the statement date is in the future",
        "تاريخ الكشف لسه ما جاش",
      );
    const actor = actorOf(req);
    const done = await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      const account = await bankAccount(tenantDb, accountId);
      await stillOpen(tenantDb, accountId, statementDate);
      const { bookBalance, bankBalance, openBooks, openBank } =
        await standingOn(tenantDb, accountId, statementDate);
      const loose = openBank.filter((row: any) => !row.matchId).length;
      if (loose > 0)
        throw new Refusal(
          409,
          `${loose} bank lines up to ${statementDate} are not matched yet`,
          `فيه ${loose} سطر من البنك لحد ${statementDate} لسه من غير مطابقة`,
        );
      const gap = (cents(statementBalance) - cents(bankBalance)) / 100;
      if (gap !== 0)
        throw new Refusal(
          409,
          `the bank lines here come to ${money(bankBalance)}, which is ${money(Math.abs(gap))} ${gap > 0 ? "less" : "more"} than the statement; a line is missing or entered twice`,
          `سطور البنك هنا مجموعها ${money(bankBalance)}، ${gap > 0 ? "أقل" : "أكتر"} من الكشف بـ ${money(Math.abs(gap))}؛ فيه سطر ناقص أو مكرر`,
        );
      const books: OpenItem[] = openBooks.map((row: any) => ({
        date: row.date,
        text: row.lineDescription || row.descriptionEn || row.descriptionAr,
        textAr: inArabic(row.lineDescription) || row.descriptionAr,
        reference: row.entryNo,
        amount: row.amount,
      }));
      const bank: OpenItem[] = openBank.map((row: any) => ({
        date: row.date,
        text: row.description,
        reference: row.reference,
        amount: row.amount,
      }));
      const [created] = await tenantDb
        .insert(bankReconciliationsTable)
        .values({
          accountId,
          statementDate,
          statementBalance: money(statementBalance),
          bookBalance: money(bookBalance),
          openItems: { books, bank },
          createdBy: actor.name,
        })
        .returning();
      return { created, account };
    });
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Reconciled account ${done.account.code} up to ${statementDate}`,
      actionType: "CREATE",
      module: "accounting",
      entityType: "bank_reconciliation",
      entityId: done.created.id,
      severity: "info",
    });
    res.status(201).json({ success: true, data: done.created });
  }),
);

/** Only the last one: an earlier one is what the later ones stand on. */
router.delete(
  "/bank/reconciliations/:id",
  requirePermission("accounting", "reopen_period"),
  validate({ params: IdParams }),
  inHotel(async (req, res, propertyId) => {
    const id = Number(req.params.id);
    const undone = await withTenant(propertyId, async (tenantDb) => {
      await lockLedger(tenantDb);
      const [found] = await tenantDb
        .select()
        .from(bankReconciliationsTable)
        .where(eq(bankReconciliationsTable.id, id));
      if (!found) throw new Refusal(404, "not found", "المطابقة غير موجودة");
      const last = await lastReconciled(tenantDb, found.accountId);
      if (last.id !== id)
        throw new Refusal(
          409,
          `undo the one of ${last.statementDate} first`,
          `الغِ مطابقة ${last.statementDate} الأول`,
        );
      await tenantDb
        .delete(bankReconciliationsTable)
        .where(eq(bankReconciliationsTable.id, id));
      return found;
    });
    const actor = actorOf(req);
    await logActivity({
      req,
      propertyId,
      username: actor.name,
      userId: actor.userId,
      action: `Undid the bank reconciliation of ${undone.statementDate}`,
      actionType: "DELETE",
      module: "accounting",
      entityType: "bank_reconciliation",
      entityId: id,
      details: undone,
      severity: "warning",
    });
    res.json({ success: true });
  }),
);

export default router;
