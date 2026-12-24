import { formatDate } from "@/lib/date-utils";
import type { PrintContent } from "@/lib/use-print-document";
import { money } from "../shared";
import { clientName, lineText, type ClientDetail } from "./shared";

/** The statement sent to a company: every live line and what is due. */
export function clientStatement(
  client: ClientDetail,
  ar: boolean,
): PrintContent {
  return {
    title: ar ? "كشف حساب شركة" : "Company statement",
    number: client.code,
    facts: [
      [ar ? "الشركة" : "Company", clientName(client, ar)],
      [ar ? "الرقم الضريبي" : "Tax number", client.taxId],
      [ar ? "المسؤول" : "Contact", client.contactName],
      [
        ar ? "مدة السداد" : "Payment terms",
        ar ? `${client.paymentDays} يوم` : `${client.paymentDays} days`,
      ],
    ],
    columns: [
      { label: ar ? "التاريخ" : "Date", width: "13%" },
      { label: ar ? "البيان" : "Description" },
      { label: ar ? "الاستحقاق" : "Due", width: "13%" },
      { label: ar ? "مدين" : "Charged", number: true, width: "14%" },
      { label: ar ? "مسدد" : "Paid", number: true, width: "14%" },
      { label: ar ? "الرصيد" : "Balance", number: true, width: "14%" },
    ],
    rows: client.lines
      .filter((line) => !line.voidedAt)
      .map((line) => {
        const amount = Number(line.amount);
        return [
          formatDate(line.lineDate),
          lineText(line, ar),
          amount > 0 ? formatDate(line.dueDate) : "",
          amount > 0 ? money(amount) : "",
          amount < 0 ? money(-amount) : "",
          money(line.running),
        ];
      }),
    totals: [
      [ar ? "متأخر عن موعده" : "Overdue", money(client.overdue)],
      [ar ? "الرصيد المستحق" : "Balance due", money(client.balance)],
    ],
  };
}
