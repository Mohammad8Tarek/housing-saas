import { formatDate } from "@/lib/date-utils";
import type { PrintContent } from "@/lib/use-print-document";
import { deskWord, money, type Folio } from "./shared";

/** What was handed over, when it was not in the bill's currency. */
export const tenderedText = (line: Folio["postings"][number]) =>
  line.tenderedCurrency
    ? money(line.tenderedAmount ?? 0, line.tenderedCurrency)
    : "";

/** A guest's bill. Until the account is closed it says that it is not final. */
export function folioDocument(folio: Folio, ar: boolean): PrintContent {
  const live = folio.postings.filter((line) => !line.voided);
  const amount = (value: number) => money(value, folio.currency);
  const charged = live.filter((line) => line.kind !== "payment");
  const tax = charged
    .filter((line) => line.source === "tax")
    .reduce((sum, line) => sum + line.amount, 0);
  const total = charged.reduce((sum, line) => sum + line.amount, 0);
  const open = folio.status === "open";
  return {
    title: open
      ? ar
        ? "كشف حساب نزيل"
        : "Guest statement"
      : ar
        ? "فاتورة نزيل"
        : "Guest bill",
    number: `#${folio.id}`,
    notice: open
      ? ar
        ? "الحساب ما زال مفتوحاً، وهذا ليس فاتورة نهائية."
        : "This account is still open; this is not a final bill."
      : undefined,
    facts: [
      [ar ? "النزيل" : "Guest", folio.guestName],
      [ar ? "نوع الغرفة" : "Room type", folio.roomType],
      [ar ? "الوصول" : "Check-in", formatDate(folio.checkInDate)],
      [ar ? "المغادرة" : "Check-out", formatDate(folio.checkOutDate)],
    ],
    columns: [
      { label: ar ? "التاريخ" : "Date", width: "18%" },
      { label: ar ? "البيان" : "Description" },
      { label: ar ? "على النزيل" : "Charges", number: true, width: "20%" },
      { label: ar ? "المدفوع" : "Payments", number: true, width: "20%" },
    ],
    rows: live.map((line) => {
      const payment = line.kind === "payment";
      return [
        formatDate(line.businessDate),
        [
          line.description || deskWord(line.kind, ar),
          payment && line.method ? deskWord(line.method, ar) : "",
          tenderedText(line),
        ]
          .filter(Boolean)
          .join(" · "),
        payment ? "" : amount(line.amount),
        payment ? amount(-line.amount) : "",
      ];
    }),
    totals: [
      [ar ? "قبل الضريبة" : "Before tax", amount(total - tax)],
      [ar ? "الضريبة" : "Tax", amount(tax)],
      [ar ? "الإجمالي" : "Total", amount(total)],
      [ar ? "المدفوع" : "Paid", amount(folio.summary.payments)],
      [ar ? "المتبقي" : "Balance due", amount(folio.summary.balance)],
    ],
    signatures: ar ? ["الاستقبال", "النزيل"] : ["Front desk", "Guest"],
  };
}
