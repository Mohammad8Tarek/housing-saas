/**
 * Procurement — shared helpers.
 *
 * Small pure helpers used by every procurement route: money normalisation, the
 * human-readable document numbers (PR-2026-0001), the acting user, and the two
 * "totals from lines" calculations. Keeping them here means the request, the
 * order and the invoice all add up the same way.
 */

import { hotelToday } from "../../lib/business-date.js";

/** numeric(12,2) columns come back as strings; the API speaks numbers. */
export function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Round to 2 decimals and hand back the string Postgres expects. */
export function money(value: unknown): string {
  return (Math.round(num(value) * 100) / 100).toFixed(2);
}

export function lineTotal(quantity: unknown, unitPrice: unknown): number {
  return Math.round(num(quantity) * num(unitPrice) * 100) / 100;
}

export function sumLines(
  lines: Array<{ quantity?: unknown; unitPrice?: unknown }>,
): number {
  return (
    Math.round(
      lines.reduce((acc, l) => acc + lineTotal(l.quantity, l.unitPrice), 0) *
        100,
    ) / 100
  );
}

/** PR-2026-0007 — prefix, current year, zero-padded row id. */
export function documentNumber(prefix: string, id: number): string {
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(id).padStart(4, "0")}`;
}

/** Today as YYYY-MM-DD (the app stores dates as text, DD/MM/YYYY on screen). */
export function today(): string {
  return hotelToday();
}

export type Actor = { userId: number | null; name: string };

/** Who is acting: the authenticated user the permission middleware loaded. */
export function actorOf(req: any): Actor {
  const auth = req?.authUser ?? {};
  const userId = Number(auth.id ?? req?.session?.userId ?? 0) || null;
  const name = String(
    auth.username ?? req?.session?.username ?? auth.email ?? "system",
  );
  return { userId, name };
}

export function isSystemAdmin(req: any): boolean {
  return Boolean(req?.authUser?.isSystemAdmin);
}

/**
 * A supplier that has been retired stays on record - orders, invoices and
 * payments point at it - but nothing new may be raised against it. The refusal
 * names the supplier, in both languages, so the person knows which one to
 * reactivate or which to pick instead.
 */
export function inactiveSupplierRefusal(supplier: {
  name: string;
  nameAr?: string | null;
}): { message: string; messageAr: string } {
  const name = supplier.nameAr || supplier.name;
  return {
    message: `Supplier ${supplier.name} is retired; choose an active supplier or reactivate it`,
    messageAr: `المورد ${name} متوقف؛ اختر مورداً نشطاً أو أعد تفعيله`,
  };
}
