/**
 * Inventory — shared helpers.
 *
 * The one place that writes to the stock ledger. Everything that moves stock
 * goes through `postStockMove`: an issue from the store screen, a transfer
 * between stores, an adjustment after a count, a return, and the goods receipt
 * posted by the procurement module.
 *
 * Posting reads the current balance for that item in that location, writes the
 * new row with the balance it produced, and refuses to take stock below zero
 * for a movement that is supposed to be backed by stock on hand (an issue or a
 * transfer out). An adjustment may go negative, because a count that finds less
 * than the system believed is exactly what an adjustment is for.
 */
import { and, eq, sql } from "drizzle-orm";
import { stockMovesTable, storeItemsTable } from "@workspace/db";
import { money, num } from "../procurement/shared.js";

/**
 * The money a movement carries, with the direction it went.
 *
 * A movement stores its value as a positive amount - what those units are worth -
 * and its direction in the sign of the quantity: a receipt is +5, an issue is -5.
 * Summing the stored value directly therefore adds an issue to the stock value
 * instead of taking it out. This fragment gives every aggregate the signed
 * figure, so the value on hand follows the quantity on hand.
 */
export const signedMoveValue = sql`(case when ${stockMovesTable.quantity} < 0 then -${stockMovesTable.value} else ${stockMovesTable.value} end)`;

/**
 * The one aggregate every stock figure goes through: how much the store is
 * holding, in money. Signed, so value on hand follows quantity on hand.
 */
export const stockValueAggregate =
  sql<number>`coalesce(sum(${signedMoveValue}), 0)`.mapWith(Number);

export type MoveKind =
  | "receipt"
  | "issue"
  | "transfer_in"
  | "transfer_out"
  | "adjustment"
  | "return";

export const MOVE_KINDS: MoveKind[] = [
  "receipt",
  "issue",
  "transfer_in",
  "transfer_out",
  "adjustment",
  "return",
];

/** Kinds that may not take a location below zero. */
// A count can correct a store down to nothing, never below it.
const MUST_BE_BACKED = new Set<MoveKind>([
  "issue",
  "transfer_out",
  "adjustment",
]);

export type StockMoveInput = {
  itemId: number;
  locationId: number;
  kind: MoveKind;
  /** Signed quantity: positive in, negative out. */
  quantity: number;
  unitCost?: number;
  referenceType?: string;
  referenceId?: number | null;
  referenceNumber?: string;
  department?: string;
  costCenterId?: number | null;
  notes?: string;
  /** When the movement happened, for back-dated postings (imports, demo data). */
  movedAt?: Date;
  actor?: { userId: number | null; name: string };
};

export type StockMoveResult =
  | { ok: true; move: typeof stockMovesTable.$inferSelect }
  | { ok: false; error: "bad_quantity" | "insufficient_stock" | "not_found" };

/** On-hand quantity for one item in one location, straight from the ledger. */
export async function balanceOf(
  tenantDb: any,
  itemId: number,
  locationId: number,
): Promise<number> {
  const [row] = await tenantDb
    .select({
      balance:
        sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
          Number,
        ),
    })
    .from(stockMovesTable)
    .where(
      and(
        eq(stockMovesTable.itemId, itemId),
        eq(stockMovesTable.locationId, locationId),
      ),
    );
  return num(row?.balance);
}

/** Write one ledger row. The only function in the app that inserts a move. */
export async function postStockMove(
  tenantDb: any,
  input: StockMoveInput,
): Promise<StockMoveResult> {
  const quantity = Math.round(num(input.quantity) * 100) / 100;
  if (quantity === 0) return { ok: false, error: "bad_quantity" };

  // Hold the item until the move is written: two issues at the same moment must
  // not both read the last unit.
  await tenantDb
    .select({ id: storeItemsTable.id })
    .from(storeItemsTable)
    .where(eq(storeItemsTable.id, input.itemId))
    .for("update");
  const current = await balanceOf(tenantDb, input.itemId, input.locationId);
  const after = Math.round((current + quantity) * 100) / 100;
  if (MUST_BE_BACKED.has(input.kind) && quantity < 0 && after < 0) {
    return { ok: false, error: "insufficient_stock" };
  }

  const unitCost = num(input.unitCost);
  const [move] = await tenantDb
    .insert(stockMovesTable)
    .values({
      itemId: input.itemId,
      locationId: input.locationId,
      kind: input.kind,
      quantity: money(quantity),
      unitCost: money(unitCost),
      value: money(Math.abs(quantity) * unitCost),
      balanceAfter: money(after),
      referenceType: input.referenceType ?? "manual",
      referenceId: input.referenceId ?? null,
      referenceNumber: input.referenceNumber ?? "",
      department: input.department ?? "",
      costCenterId: input.costCenterId ?? null,
      notes: input.notes ?? "",
      movedAt: input.movedAt ?? new Date(),
      createdByUserId: input.actor?.userId ?? null,
      createdByName: input.actor?.name ?? "system",
    })
    .returning();

  const moveNumber = documentNumberOf(move.id);
  await tenantDb
    .update(stockMovesTable)
    .set({ moveNumber })
    .where(eq(stockMovesTable.id, move.id));

  return { ok: true, move: { ...move, moveNumber } };
}

/** SM-2026-0001 — the ledger's own reference, like PR/PO/GRN elsewhere. */
export function documentNumberOf(id: number): string {
  const year = new Date().getFullYear();
  return `SM-${year}-${String(id).padStart(4, "0")}`;
}

export const MOVE_ERROR_MESSAGES: Record<string, [number, string, string]> = {
  bad_quantity: [
    400,
    "Quantity must not be zero",
    "الكمية لا يمكن أن تكون صفراً",
  ],
  insufficient_stock: [
    409,
    "There is not enough stock in that location",
    "الرصيد في هذا المخزن لا يكفي لهذه الكمية",
  ],
  not_found: [
    404,
    "Store item or location not found",
    "الصنف أو المخزن غير موجود",
  ],
};
