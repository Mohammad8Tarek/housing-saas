import type { ReactNode } from "react";
import { formatDateTime } from "@/lib/date-utils";
import { money } from "../accounting/shared";
import { headClass } from "../accounting/statements/parts";

export type Movement = {
  id: number;
  userName: string;
  method: string;
  amount: string;
  currency: string;
  sourceType: string;
  note: string;
  createdAt: string;
};

export type Shift = {
  id: number;
  shiftNumber: string;
  userName: string;
  status: "open" | "closed";
  openedAt: string;
  openingFloat: string;
  closedAt: string | null;
  closedByName: string;
  expectedCash: string | null;
  countedCash: string | null;
  note: string;
};

export type ShiftDetail = Shift & {
  totals: { method: string; currency: string; total: number; lines: number }[];
  movements: Movement[];
};

type Names = Record<string, { ar: string; en: string }>;

const METHODS: Names = {
  cash: { ar: "نقدي", en: "Cash" },
  card: { ar: "بطاقة", en: "Card" },
  transfer: { ar: "تحويل", en: "Transfer" },
  bank_transfer: { ar: "تحويل بنكي", en: "Bank transfer" },
  cheque: { ar: "شيك", en: "Cheque" },
  ota: { ar: "موقع حجز", en: "Booking site" },
};

const SOURCES: Names = {
  front_office: { ar: "حساب نزيل", en: "Guest bill" },
  restaurant: { ar: "المطعم", en: "Restaurant" },
  membership: { ar: "عضوية النادي", en: "Club membership" },
  sports: { ar: "نشاط رياضي", en: "Sports" },
  client_account: { ar: "تحصيل من شركة", en: "Company payment" },
  drop: { ar: "توريد للخزنة الرئيسية", en: "Moved to the safe" },
  top_up: { ar: "زيادة العهدة", en: "Added to the float" },
};

const named = (names: Names, key: string, ar: boolean) =>
  names[key]?.[ar ? "ar" : "en"] ?? key;

export const methodName = (key: string, ar: boolean) => named(METHODS, key, ar);

/** The amount, with its currency only when it is not the hotel's own. */
export const amountIn = (amount: string | number, currency: string) =>
  currency === "EGP" ? money(amount) : `${money(amount)} ${currency}`;

/** Counted less expected: what the drawer was over (+) or short (-). */
export function differenceOf(shift: Shift): number | null {
  if (shift.countedCash === null || shift.expectedCash === null) return null;
  return (
    Math.round((Number(shift.countedCash) - Number(shift.expectedCash)) * 100) /
    100
  );
}

export function Difference({
  shift,
  ar,
}: {
  shift: Shift;
  ar: boolean;
}): ReactNode {
  const value = differenceOf(shift);
  if (value === null) return "—";
  if (value === 0)
    return (
      <span className="text-status-approved-text">
        {ar ? "مطابقة" : "Balanced"}
      </span>
    );
  return (
    <span className="text-status-rejected-text">
      {value < 0 ? (ar ? "عجز" : "Short") : ar ? "زيادة" : "Over"}{" "}
      {money(Math.abs(value))}
    </span>
  );
}

export function Movements({
  movements,
  ar,
  showWho = false,
}: {
  movements: Movement[];
  ar: boolean;
  showWho?: boolean;
}) {
  return (
    <table className="w-full text-[13px]">
      <thead className={headClass}>
        <tr>
          <th className="p-3 text-start">{ar ? "الوقت" : "Time"}</th>
          {showWho && (
            <th className="p-3 text-start">{ar ? "المستخدم" : "User"}</th>
          )}
          <th className="p-3 text-start">{ar ? "الحركة" : "Movement"}</th>
          <th className="p-3 text-start">{ar ? "الطريقة" : "Method"}</th>
          <th className="p-3 text-end">{ar ? "المبلغ" : "Amount"}</th>
        </tr>
      </thead>
      <tbody>
        {movements.length === 0 && (
          <tr>
            <td
              colSpan={showWho ? 5 : 4}
              className="p-6 text-center text-muted-foreground"
            >
              {ar ? "لا توجد حركات" : "No movements"}
            </td>
          </tr>
        )}
        {movements.map((row) => (
          <tr key={row.id} className="border-t border-border">
            <td className="p-3">{formatDateTime(row.createdAt)}</td>
            {showWho && <td className="p-3">{row.userName}</td>}
            <td className="p-3">
              {named(SOURCES, row.sourceType, ar)}
              {row.note && (
                <span className="text-muted-foreground"> · {row.note}</span>
              )}
            </td>
            <td className="p-3">{methodName(row.method, ar)}</td>
            <td className="p-3 text-end tabular-nums" dir="ltr">
              {amountIn(row.amount, row.currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
