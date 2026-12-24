import { and, eq, sql } from "drizzle-orm";
import { cashMovementsTable, cashShiftsTable } from "@workspace/db";
import { BOOKS_CURRENCY } from "./ledger.js";
import { readControls } from "./controls.js";
import { Refusal } from "./refusal.js";

/** Money that is in somebody's hand. A room charge or a gift is not. */
const MONEY_METHODS = new Set([
  "cash",
  "card",
  "transfer",
  "bank_transfer",
  "cheque",
  "ota",
]);

/**
 * Writes down money taken (positive) or handed back (negative) at a desk, in
 * the open shift of whoever did it. Called in the same transaction as the sale,
 * so a drawer can never disagree with the bill. Where the hotel asks for a
 * shift, cash without one is refused and the sale with it.
 */
export async function recordMoney(
  tenantDb: any,
  by: { userId: number | null; name: string },
  taken: {
    method?: string | null;
    amount: number;
    currency?: string | null;
    source:
      | "front_office"
      | "restaurant"
      | "membership"
      | "sports"
      | "client_account";
    sourceId: number;
    note: string;
  },
): Promise<void> {
  const amount = Math.round(taken.amount * 100) / 100;
  const method = taken.method || "cash";
  if (!amount || !MONEY_METHODS.has(method)) return;

  // Held until the sale is saved, so a close waits for it and counts it.
  const [shift] = by.userId
    ? await tenantDb
        .select({ id: cashShiftsTable.id })
        .from(cashShiftsTable)
        .where(
          and(
            eq(cashShiftsTable.userId, by.userId),
            eq(cashShiftsTable.status, "open"),
          ),
        )
        .for("share")
    : [];
  if (
    !shift &&
    method === "cash" &&
    (await readControls(tenantDb)).requireCashShift
  )
    throw new Refusal(
      409,
      "open your cash shift before taking or returning cash",
      "افتح وردية الخزينة قبل ما تستلم أو ترد نقدية",
    );

  await tenantDb.insert(cashMovementsTable).values({
    shiftId: shift?.id ?? null,
    userId: by.userId,
    userName: by.name,
    method,
    amount: amount.toFixed(2),
    currency: taken.currency || BOOKS_CURRENCY,
    sourceType: taken.source,
    sourceId: taken.sourceId,
    note: taken.note,
  });
}

/** What the drawer should hold: the float and every cash line since. */
export async function expectedCash(
  tenantDb: any,
  shift: { id: number; openingFloat: string },
): Promise<number> {
  const [row] = await tenantDb
    .select({
      moved:
        sql<number>`coalesce(sum(${cashMovementsTable.amount}), 0)`.mapWith(
          Number,
        ),
    })
    .from(cashMovementsTable)
    .where(
      and(
        eq(cashMovementsTable.shiftId, shift.id),
        eq(cashMovementsTable.method, "cash"),
        eq(cashMovementsTable.currency, BOOKS_CURRENCY),
      ),
    );
  return Math.round((Number(shift.openingFloat) + row.moved) * 100) / 100;
}
