/**
 * Reading a bank's statement, and pairing it with the books.
 *
 * Only pairs with one possible partner are made here. Two deposits of the same
 * amount on the same day are left for a person, who can see which is which.
 */
import { issue, type ImportIssue, type ParsedCsv } from "./csv.js";
import { isValidDate } from "./rates.js";

export type StatementRow = {
  date: string;
  description: string;
  reference: string;
  amount: number;
};

/** Each column in Arabic and in English; a file may use either. */
export const STATEMENT_COLUMNS = {
  date: ["التاريخ", "Date"],
  description: ["البيان", "Description"],
  reference: ["المرجع", "Reference"],
  moneyIn: ["وارد", "Money in"],
  moneyOut: ["منصرف", "Money out"],
} as const;

/** 2026-03-05 and 05/03/2026 are the same day; the day comes first. */
function dayOf(text: string): string | null {
  const parts = text.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const day = parts
    ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`
    : text.trim();
  return isValidDate(day) ? day : null;
}

/** 1,250.50 → 1250.5; an empty cell is nothing; anything else is not a sum. */
function sumOf(text: string): number | null {
  const plain = text.replace(/[,\s]/g, "");
  if (plain === "") return 0;
  return /^\d+(\.\d{1,2})?$/.test(plain) ? Number(plain) : null;
}

export function readStatement(parsed: ParsedCsv): {
  missing: string[];
  issues: ImportIssue[];
  rows: StatementRow[];
} {
  const named = (key: keyof typeof STATEMENT_COLUMNS) =>
    STATEMENT_COLUMNS[key].find((name) => parsed.headers.includes(name));
  const missing = (["date", "moneyIn", "moneyOut"] as const)
    .filter((key) => !named(key))
    .map((key) => STATEMENT_COLUMNS[key][0]);
  const issues: ImportIssue[] = [];
  const rows: StatementRow[] = [];
  if (missing.length > 0) return { missing, issues, rows };

  for (const { line, values } of parsed.rows) {
    const cell = (key: keyof typeof STATEMENT_COLUMNS) =>
      values[named(key) ?? ""] ?? "";
    const date = dayOf(cell("date"));
    const moneyIn = sumOf(cell("moneyIn"));
    const moneyOut = sumOf(cell("moneyOut"));
    if (!date)
      issues.push(
        issue(
          line,
          STATEMENT_COLUMNS.date[0],
          "Write the date as 2026-03-05 or 05/03/2026.",
          "اكتب التاريخ كده: 2026-03-05 أو 05/03/2026.",
        ),
      );
    if (moneyIn === null || moneyOut === null)
      issues.push(
        issue(
          line,
          STATEMENT_COLUMNS[moneyIn === null ? "moneyIn" : "moneyOut"][0],
          "Write the amount as a plain number.",
          "اكتب المبلغ رقم فقط.",
        ),
      );
    else if (moneyIn > 0 === moneyOut > 0)
      issues.push(
        issue(
          line,
          STATEMENT_COLUMNS.moneyIn[0],
          "Fill in one of money in or money out.",
          "اكتب المبلغ في الوارد أو في المنصرف، واحد فقط.",
        ),
      );
    else if (date)
      rows.push({
        date,
        description: cell("description").slice(0, 500),
        reference: cell("reference").slice(0, 200),
        amount: moneyIn > 0 ? moneyIn : -moneyOut,
      });
  }
  return { missing, issues, rows };
}

const sameLine = (row: StatementRow) =>
  JSON.stringify([
    row.date,
    Math.round(row.amount * 100),
    row.reference,
    row.description,
  ]);

/**
 * The rows not already here. Statements overlap, so a line seen before is left
 * out; two equal lines on one statement are two lines.
 */
export function newRows(
  rows: StatementRow[],
  known: StatementRow[],
): StatementRow[] {
  const seen = new Map<string, number>();
  for (const row of known)
    seen.set(sameLine(row), (seen.get(sameLine(row)) ?? 0) + 1);
  return rows.filter((row) => {
    const left = seen.get(sameLine(row)) ?? 0;
    if (left > 0) seen.set(sameLine(row), left - 1);
    return left === 0;
  });
}

type Side = { id: number; date: string; amount: number };

/** How far apart the bank and the books may date the same money. */
const DAYS_APART = 7;

const daysBetween = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/** Bank line → book line, wherever each has no other candidate. */
export function certainPairs(
  bank: Side[],
  books: Side[],
): Array<[bankId: number, bookId: number]> {
  const pairs: Array<[number, number]> = [];
  const byAmount = new Map<number, { bank: Side[]; books: Side[] }>();
  const group = (row: Side) => {
    const key = Math.round(row.amount * 100);
    if (!byAmount.has(key)) byAmount.set(key, { bank: [], books: [] });
    return byAmount.get(key)!;
  };
  for (const row of bank) group(row).bank.push(row);
  for (const row of books) group(row).books.push(row);

  // The same day settles what it can before a nearby day is considered.
  for (const reach of [0, DAYS_APART])
    for (const sides of byAmount.values()) {
      const near = (a: Side) => (b: Side) =>
        daysBetween(a.date, b.date) <= reach;
      const found = sides.bank.flatMap((line) => {
        const partners = sides.books.filter(near(line));
        return partners.length === 1 &&
          sides.bank.filter(near(partners[0])).length === 1
          ? [[line, partners[0]] as const]
          : [];
      });
      for (const [line, partner] of found) pairs.push([line.id, partner.id]);
      sides.bank = sides.bank.filter((a) => !found.some(([b]) => a === b));
      sides.books = sides.books.filter((a) => !found.some(([, b]) => a === b));
    }
  return pairs;
}
