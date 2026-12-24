import { formatDate } from "@/lib/date-utils";
import { systemLineText } from "@/components/journal-entries";
import type { PrintContent } from "@/lib/use-print-document";
import { accountName, money, type Account } from "../shared";

export type BankRow = {
  id: number;
  date: string;
  description: string;
  reference: string;
  amount: number;
};

export type BookRow = {
  id: number;
  date: string;
  entryNo: string;
  descriptionAr: string;
  descriptionEn: string;
  lineDescription: string;
  amount: number;
};

type OpenItem = {
  date: string;
  text: string;
  textAr?: string;
  reference: string;
  amount: number;
};

export type Reconciliation = {
  id: number;
  statementDate: string;
  statementBalance: string;
  bookBalance: string;
  openItems: { books: OpenItem[]; bank: OpenItem[] };
  createdBy: string;
};

export type BankMatch = {
  id: number;
  settledOn: string;
  createdBy: string;
  bank: BankRow[];
  books: BookRow[];
};

export type BankView = {
  bookBalance: number;
  bankBalance: number;
  bank: BankRow[];
  books: BookRow[];
  matches: BankMatch[];
  reconciliations: Reconciliation[];
};

export const bookText = (row: BookRow, ar: boolean) =>
  systemLineText({ description: row.lineDescription }, row, ar) ||
  row.descriptionEn ||
  row.descriptionAr;

export const totalOf = (rows: Array<{ amount: number }>) =>
  Math.round(rows.reduce((sum, row) => sum + row.amount * 100, 0)) / 100;

/** The two balances on the day of the statement, and why they differ. */
export function reconciliationReport(
  account: Account,
  report: Reconciliation,
  ar: boolean,
): PrintContent {
  const { books, bank } = report.openItems;
  const row = (item: OpenItem, sign: 1 | -1) => [
    formatDate(item.date),
    (ar && item.textAr) || item.text,
    item.reference,
    sign > 0
      ? ar
        ? "في الدفاتر وليس في البنك"
        : "In the books, not at the bank"
      : ar
        ? "في البنك واتسجل بعدها"
        : "At the bank, booked later",
    money(sign * item.amount),
  ];
  return {
    title: ar ? "مذكرة تسوية البنك" : "Bank reconciliation",
    number: account.code,
    facts: [
      [ar ? "الحساب" : "Account", accountName(account, ar)],
      [ar ? "تاريخ الكشف" : "Statement date", formatDate(report.statementDate)],
      [ar ? "أعدّها" : "Prepared by", report.createdBy],
      [
        ar ? "رصيد كشف البنك" : "Balance on the statement",
        money(report.statementBalance),
      ],
    ],
    columns: [
      { label: ar ? "التاريخ" : "Date", width: "13%" },
      { label: ar ? "البيان" : "Description" },
      { label: ar ? "المرجع" : "Reference", width: "17%" },
      { label: ar ? "السبب" : "Why", width: "22%" },
      { label: ar ? "المبلغ" : "Amount", number: true, width: "14%" },
    ],
    rows: [
      ...books.map((item) => row(item, 1)),
      ...bank.map((item) => row(item, -1)),
    ],
    totals: [
      [ar ? "رصيد كشف البنك" : "Statement", money(report.statementBalance)],
      [ar ? "بنود معلقة" : "Open items", money(totalOf(books) - totalOf(bank))],
      [ar ? "رصيد الدفاتر" : "Books", money(report.bookBalance)],
    ],
  };
}
