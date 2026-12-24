import { formatDate } from "@/lib/date-utils";
import { lineAccountName, systemLineText } from "@/components/journal-entries";
import type { PrintContent } from "@/lib/use-print-document";
import { ENTRY_STATUS, SOURCE_TYPES, money, type Entry } from "./shared";

export type EntryLine = {
  accountCode: string;
  accountNameAr: string;
  accountNameEn: string | null;
  costCenter: string;
  description: string;
  debit: string;
  credit: string;
};

/** "USD at 50.25": what a foreign record was in, and its rate that day. */
export const foreignNote = (
  entry: { currency: string; exchangeRate: string | null },
  ar: boolean,
) =>
  entry.exchangeRate
    ? `${entry.currency} ${ar ? "بسعر" : "at"} ${Number(entry.exchangeRate)}`
    : "";

/** The voucher an accountant files behind the papers it came from. */
export function entryDocument(
  entry: Entry,
  lines: EntryLine[],
  ar: boolean,
): PrintContent {
  const language = ar ? "ar" : "en";
  // A person words these lines; every other kind of entry is worded by us.
  const typed = ["manual", "opening", "accounting"].includes(entry.sourceType);
  return {
    title: ar ? "قيد يومية" : "Journal entry",
    number: entry.entryNo,
    notice:
      entry.status === "posted"
        ? undefined
        : (ENTRY_STATUS[entry.status]?.[language] ?? entry.status),
    facts: [
      [ar ? "التاريخ" : "Date", formatDate(entry.entryDate)],
      [
        ar ? "المصدر" : "Source",
        SOURCE_TYPES[entry.sourceType]?.[language] ?? entry.sourceType,
      ],
      [
        ar ? "البيان" : "Description",
        ar ? entry.descriptionAr : entry.descriptionEn || entry.descriptionAr,
      ],
      [ar ? "العملة" : "Currency", foreignNote(entry, ar)],
      [
        ar ? "رحّله" : "Posted by",
        // Entries a module posts by itself carry its internal name.
        entry.postedBy.startsWith("system:")
          ? ar
            ? "السيستم"
            : "The system"
          : entry.postedBy,
      ],
    ],
    columns: [
      { label: ar ? "الحساب" : "Account", width: "12%" },
      { label: ar ? "الاسم" : "Name" },
      { label: ar ? "البيان" : "Description" },
      { label: ar ? "مركز التكلفة" : "Cost centre", width: "14%" },
      { label: ar ? "مدين" : "Debit", number: true, width: "14%" },
      { label: ar ? "دائن" : "Credit", number: true, width: "14%" },
    ],
    rows: lines.map((line) => [
      line.accountCode,
      lineAccountName(line, ar),
      typed ? line.description : systemLineText(line, entry, ar),
      line.costCenter,
      Number(line.debit) ? money(line.debit) : "",
      Number(line.credit) ? money(line.credit) : "",
    ]),
    totals: [
      [ar ? "إجمالي المدين" : "Total debit", money(entry.totalDebit)],
      [ar ? "إجمالي الدائن" : "Total credit", money(entry.totalCredit)],
    ],
    signatures: ar
      ? ["المحاسب", "المراجع", "المدير المالي"]
      : ["Accountant", "Reviewed by", "Finance manager"],
  };
}
