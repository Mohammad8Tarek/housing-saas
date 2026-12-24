import type { PrintContent } from "@/lib/use-print-document";
import { PAYMENT_METHODS, money, type CheckLine } from "./shared";

type Check = {
  id: number;
  checkNumber: string | null;
  status: string;
  guests: number;
  roomLabel: string;
  waiterName: string;
  subtotal: string;
  discountAmount: string;
  serviceCharge: string;
  taxAmount: string;
  total: string;
  paymentMethod: string;
  openedAt: string;
  settledAt: string | null;
};

const when = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-GB", {
        timeZone: "Africa/Cairo",
        dateStyle: "short",
        timeStyle: "short",
      })
    : "";

/** The slip a guest is handed at the table, sized for a till printer. */
export function checkDocument(
  check: Check,
  outlet: { nameAr: string; nameEn: string } | null,
  items: CheckLine[],
  ar: boolean,
): PrintContent {
  const method = PAYMENT_METHODS[check.paymentMethod];
  const notice: Record<string, [string, string]> = {
    open: ["لم يُدفع بعد", "Not paid yet"],
    void: ["ملغي", "Void"],
  };
  return {
    receipt: true,
    title: (ar ? outlet?.nameAr : outlet?.nameEn) || (ar ? "شيك" : "Check"),
    number: check.checkNumber ?? `#${check.id}`,
    notice: notice[check.status]?.[ar ? 0 : 1],
    facts: [
      [ar ? "الوقت" : "Time", when(check.settledAt ?? check.openedAt)],
      [ar ? "الأغطية" : "Covers", check.guests],
      [ar ? "الغرفة" : "Room", check.roomLabel],
      [ar ? "الويتر" : "Waiter", check.waiterName],
      [
        ar ? "الدفع" : "Paid by",
        check.status === "settled" ? method?.[ar ? "ar" : "en"] : "",
      ],
    ],
    columns: [
      { label: ar ? "الصنف" : "Item" },
      { label: ar ? "الكمية" : "Qty", number: true },
      { label: ar ? "الإجمالي" : "Total", number: true },
    ],
    rows: items
      .filter((line) => line.status !== "void")
      .map((line) => [
        (ar ? line.nameAr : line.nameEn) || line.nameAr,
        Number(line.quantity),
        money(line.lineTotal),
      ]),
    totals: (
      [
        [ar ? "المجموع" : "Subtotal", check.subtotal],
        [ar ? "خصم" : "Discount", -Number(check.discountAmount)],
        [ar ? "خدمة" : "Service", check.serviceCharge],
        [ar ? "ضريبة" : "Tax", check.taxAmount],
        [ar ? "الإجمالي" : "Total", check.total],
      ] as Array<[string, string | number]>
    )
      .filter(
        ([, value], index, all) =>
          index === all.length - 1 || Number(value) !== 0,
      )
      .map(([label, value]) => [label, money(value)]),
  };
}
