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
import {
  costCentersTable,
  goodsReceiptsTable,
  purchaseOrdersTable,
  stockMovesTable,
  storeItemsTable,
} from "@workspace/db";
import {
  logActivity,
  postingRefusalFields,
} from "../../lib/activity-logger.js";
import { hotelToday } from "../../lib/business-date.js";
import { stockMovePosting } from "../../lib/ledger-postings.js";
import {
  lockLedger,
  postToLedger,
  type LedgerResult,
} from "../../lib/ledger.js";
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
  /** What a receipt cost. Every other kind moves at the store's own average. */
  unitCost?: number;
  /** The money leaving the other store, so a transfer arrives with it whole. */
  transferValue?: number;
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

type StockMoveRow = typeof stockMovesTable.$inferSelect;

export type StockMoveResult =
  | { ok: true; move: StockMoveRow; ledger: LedgerResult | null }
  | { ok: false; error: "bad_quantity" | "insufficient_stock" | "not_found" };

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** What one item holds, in units and in money, in one store or in all. */
export async function holding(
  tenantDb: any,
  itemId: number,
  locationId?: number,
): Promise<{ quantity: number; value: number }> {
  const [row] = await tenantDb
    .select({
      quantity:
        sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
          Number,
        ),
      value: stockValueAggregate,
    })
    .from(stockMovesTable)
    .where(
      locationId === undefined
        ? eq(stockMovesTable.itemId, itemId)
        : and(
            eq(stockMovesTable.itemId, itemId),
            eq(stockMovesTable.locationId, locationId),
          ),
    );
  return { quantity: num(row?.quantity), value: num(row?.value) };
}

/**
 * Write one ledger row. The only function in the app that inserts a move.
 *
 * Stock is valued at a moving average per store: a receipt comes in at what it
 * cost, and whatever leaves takes its share of the money the store holds, so
 * the last unit out leaves the value at zero and not at a rounding remainder.
 * The same value goes to the books in the same transaction. A posting the books
 * refuse does not stop the goods: the move stands, and the caller logs why.
 */
export async function postStockMove(
  tenantDb: any,
  input: StockMoveInput,
): Promise<StockMoveResult> {
  const quantity = round2(num(input.quantity));
  if (quantity === 0) return { ok: false, error: "bad_quantity" };

  // The books are locked before the item, and by every mover, so two documents
  // that touch the same items in a different order wait instead of deadlocking.
  await lockLedger(tenantDb);
  // Hold the item until the move is written: two issues at the same moment must
  // not both read the last unit.
  const [item] = await tenantDb
    .select()
    .from(storeItemsTable)
    .where(eq(storeItemsTable.id, input.itemId))
    .for("update");
  if (!item) return { ok: false, error: "not_found" };

  const held = await holding(tenantDb, input.itemId, input.locationId);
  const after = round2(held.quantity + quantity);
  if (MUST_BE_BACKED.has(input.kind) && quantity < 0 && after < 0) {
    return { ok: false, error: "insufficient_stock" };
  }

  const size = Math.abs(quantity);
  const average =
    held.quantity > 0 && held.value > 0
      ? held.value / held.quantity
      : num(item.unitCost);
  const value =
    input.transferValue ??
    (input.kind === "receipt"
      ? round2(size * num(input.unitCost ?? item.unitCost))
      : after === 0 && held.value > 0
        ? held.value
        : round2(size * average));

  const [inserted] = await tenantDb
    .insert(stockMovesTable)
    .values({
      itemId: input.itemId,
      locationId: input.locationId,
      kind: input.kind,
      quantity: money(quantity),
      unitCost: money(value / size),
      value: money(value),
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

  const moveNumber = documentNumberOf(inserted.id);
  await tenantDb
    .update(stockMovesTable)
    .set({ moveNumber })
    .where(eq(stockMovesTable.id, inserted.id));

  // The item card shows the average the hotel is holding it at.
  const all = await holding(tenantDb, input.itemId);
  if (all.quantity > 0 && all.value > 0) {
    await tenantDb
      .update(storeItemsTable)
      .set({ unitCost: money(all.value / all.quantity) })
      .where(eq(storeItemsTable.id, input.itemId));
  }

  const move = { ...inserted, moveNumber };
  const ledger = await postMoveToLedger(tenantDb, move, item);
  return {
    ok: true,
    move: ledger?.posted ? { ...move, glEntryId: ledger.entryId } : move,
    ledger,
  };
}

/** Put a saved move in the books; null when it has nothing to say there. */
export async function postMoveToLedger(
  tenantDb: any,
  move: StockMoveRow,
  item: { name: string; nameAr: string; category: string },
): Promise<LedgerResult | null> {
  let costCenter = "";
  if (move.costCenterId) {
    const [found] = await tenantDb
      .select({ nameAr: costCentersTable.nameAr, name: costCentersTable.name })
      .from(costCentersTable)
      .where(eq(costCentersTable.id, move.costCenterId));
    costCenter = found?.nameAr || found?.name || "";
  }
  // A receipt that kept its rate is already valued in the books' currency. One
  // from before rates were kept holds the order's own figures.
  let currency: string | null = null;
  if (move.referenceType === "goods_receipt" && move.referenceId) {
    const [order] = await tenantDb
      .select({
        currency: purchaseOrdersTable.currency,
        exchangeRate: goodsReceiptsTable.exchangeRate,
      })
      .from(goodsReceiptsTable)
      .innerJoin(
        purchaseOrdersTable,
        eq(purchaseOrdersTable.id, goodsReceiptsTable.orderId),
      )
      .where(eq(goodsReceiptsTable.id, move.referenceId));
    currency = order?.exchangeRate ? null : (order?.currency ?? null);
  }
  const request = stockMovePosting({
    id: move.id,
    moveNumber: move.moveNumber,
    kind: move.kind,
    quantity: move.quantity,
    value: move.value,
    category: item.category,
    itemName: item.nameAr || item.name,
    entryDate: hotelToday(new Date(move.movedAt)),
    currency,
    costCenter,
    department: move.department,
  });
  if (!request) return null;
  const ledger = await postToLedger(tenantDb, request);
  if (ledger.posted) {
    await tenantDb
      .update(stockMovesTable)
      .set({ glEntryId: ledger.entryId })
      .where(eq(stockMovesTable.id, move.id));
  }
  return ledger;
}

/** Every move the books refused gets its own line on the refusals list. */
export async function logRefusedMoves(
  context: Pick<
    Parameters<typeof logActivity>[0],
    "req" | "propertyId" | "username" | "userId"
  >,
  moves: Array<{ move: StockMoveRow; ledger: LedgerResult | null }>,
): Promise<void> {
  for (const { move, ledger } of moves) {
    if (!ledger || ledger.posted) continue;
    await logActivity({
      ...context,
      action: `Stock ${move.kind} ${move.moveNumber ?? ""}`.trim(),
      module: "inventory",
      entityType: "stock_move",
      entityId: move.id,
      ...postingRefusalFields(ledger),
    });
  }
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
