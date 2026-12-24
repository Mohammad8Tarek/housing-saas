/**
 * What the restaurant sells, taken out of the store.
 *
 * A sale writes down exactly what its recipes used, and the stock ledger then
 * moves by whatever is due: everything used so far less everything already
 * taken. The two are kept apart because the stock ledger counts in hundredths
 * and only gives what is on the shelf, while seven grams of coffee must not
 * become ten and a sale must never wait for a goods receipt. What a sale could
 * not take is taken by the next one, or from the store's own screen.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  menuConsumptionTable,
  menuRecipeLinesTable,
  restaurantCheckItemsTable,
  restaurantOutletsTable,
  stockMovesTable,
  storeItemsTable,
  storeLocationsTable,
} from "@workspace/db";
import { holding, postStockMove } from "../routes/inventory/shared.js";
import { lockLedger } from "./ledger.js";

type Actor = { userId: number | null; name: string };
type Moved = Extract<Awaited<ReturnType<typeof postStockMove>>, { ok: true }>;

const SALE = "restaurant_sale";

/**
 * A portion's cost at what the store holds its ingredients for today, for a
 * select from menu_items. The names are spelled out because a query on one
 * table leaves the table off its columns, and "id" here would be the recipe's.
 */
export const recipeCost = sql<string | null>`(
  select round(sum(line.quantity * ingredient.unit_cost), 2)
    from menu_recipe_lines line
    join store_items ingredient on ingredient.id = line.store_item_id
   where line.menu_item_id = menu_items.id)`;

/** How much to move for what is due, in the hundredths the store counts in. */
export function dueMove(used: number, taken: number, onShelf: number): number {
  const hundredths = (value: number) =>
    Math.trunc(Math.round(value * 10_000) / 100);
  const due = hundredths(used - taken);
  const take = Math.min(due, Math.max(0, hundredths(onShelf)));
  // `|| 0`: a due of nothing must not come back as minus zero
  return take / 100 || 0;
}

const usedSoFar = async (tenantDb: any, itemId: number, locationId: number) => {
  const [row] = await tenantDb
    .select({
      used: sql<number>`coalesce(sum(${menuConsumptionTable.quantity}), 0)`.mapWith(
        Number,
      ),
    })
    .from(menuConsumptionTable)
    .where(
      and(
        eq(menuConsumptionTable.storeItemId, itemId),
        eq(menuConsumptionTable.locationId, locationId),
      ),
    );
  return row.used as number;
};

const takenSoFar = async (
  tenantDb: any,
  itemId: number,
  locationId: number,
) => {
  const [row] = await tenantDb
    .select({
      moved: sql<number>`coalesce(sum(${stockMovesTable.quantity}), 0)`.mapWith(
        Number,
      ),
    })
    .from(stockMovesTable)
    .where(
      and(
        eq(stockMovesTable.itemId, itemId),
        eq(stockMovesTable.locationId, locationId),
        eq(stockMovesTable.referenceType, SALE),
      ),
    );
  return -(row.moved as number);
};

/** Brings the store in line with what was used, as far as its shelves allow. */
export async function takeWhatIsDue(
  tenantDb: any,
  itemIds: number[],
  locationId: number,
  context: {
    actor: Actor;
    department?: string;
    checkId?: number;
    checkNumber?: string | null;
  },
): Promise<Moved[]> {
  // Two sales must not both find the same grams due.
  await lockLedger(tenantDb);
  const moves: Moved[] = [];
  for (const itemId of [...new Set(itemIds)].sort((a, b) => a - b)) {
    const quantity = dueMove(
      await usedSoFar(tenantDb, itemId, locationId),
      await takenSoFar(tenantDb, itemId, locationId),
      (await holding(tenantDb, itemId, locationId)).quantity,
    );
    if (quantity === 0) continue;
    const move = await postStockMove(tenantDb, {
      itemId,
      locationId,
      kind: quantity > 0 ? "issue" : "return",
      quantity: -quantity,
      referenceType: SALE,
      referenceId: context.checkId ?? null,
      referenceNumber: context.checkNumber ?? "",
      department: context.department ?? "",
      actor: context.actor,
    });
    if (move.ok) moves.push(move);
  }
  return moves;
}

type Check = { id: number; outletId: number; checkNumber: string | null };

/** A settled check uses its recipes, when its outlet sells from a store. */
export async function consumeForCheck(
  tenantDb: any,
  check: Check,
  actor: Actor,
): Promise<Moved[]> {
  const [outlet] = await tenantDb
    .select()
    .from(restaurantOutletsTable)
    .where(eq(restaurantOutletsTable.id, check.outletId));
  if (!outlet?.storeLocationId) return [];
  const used: { storeItemId: number; quantity: string }[] = await tenantDb
    .select({
      storeItemId: menuRecipeLinesTable.storeItemId,
      quantity: sql<string>`sum(${menuRecipeLinesTable.quantity} * ${restaurantCheckItemsTable.quantity})`,
    })
    .from(restaurantCheckItemsTable)
    .innerJoin(
      menuRecipeLinesTable,
      eq(menuRecipeLinesTable.menuItemId, restaurantCheckItemsTable.menuItemId),
    )
    .where(
      and(
        eq(restaurantCheckItemsTable.checkId, check.id),
        sql`${restaurantCheckItemsTable.status} <> 'void'`,
      ),
    )
    .groupBy(menuRecipeLinesTable.storeItemId);
  if (!used.length) return [];
  await tenantDb.insert(menuConsumptionTable).values(
    used.map((row) => ({
      ...row,
      checkId: check.id,
      locationId: outlet.storeLocationId,
    })),
  );
  return takeWhatIsDue(
    tenantDb,
    used.map((row) => row.storeItemId),
    outlet.storeLocationId,
    {
      actor,
      department: outlet.nameEn,
      checkId: check.id,
      checkNumber: check.checkNumber,
    },
  );
}

/** A voided check gives back what it used, to the store it came from. */
export async function returnForCheck(
  tenantDb: any,
  check: Check,
  actor: Actor,
): Promise<Moved[]> {
  const used = await tenantDb
    .select()
    .from(menuConsumptionTable)
    .where(eq(menuConsumptionTable.checkId, check.id));
  if (!used.length) return [];
  await tenantDb.insert(menuConsumptionTable).values(
    used.map((row: typeof menuConsumptionTable.$inferSelect) => ({
      checkId: row.checkId,
      storeItemId: row.storeItemId,
      locationId: row.locationId,
      quantity: String(-Number(row.quantity)),
    })),
  );
  return takeWhatIsDue(
    tenantDb,
    used.map((row: { storeItemId: number }) => row.storeItemId),
    used[0].locationId,
    { actor, checkId: check.id, checkNumber: check.checkNumber },
  );
}

/** What was sold and is still on the store's books, because it was not there. */
export async function soldNotTaken(tenantDb: any) {
  const used: { itemId: number; locationId: number }[] = await tenantDb
    .selectDistinct({
      itemId: menuConsumptionTable.storeItemId,
      locationId: menuConsumptionTable.locationId,
    })
    .from(menuConsumptionTable);
  const behind = [];
  for (const row of used) {
    const due =
      (await usedSoFar(tenantDb, row.itemId, row.locationId)) -
      (await takenSoFar(tenantDb, row.itemId, row.locationId));
    const quantity = dueMove(due, 0, Infinity);
    if (quantity > 0) behind.push({ ...row, quantity });
  }
  if (!behind.length) return [];
  const items = await tenantDb
    .select({
      id: storeItemsTable.id,
      code: storeItemsTable.code,
      name: storeItemsTable.name,
      nameAr: storeItemsTable.nameAr,
      unit: storeItemsTable.unit,
    })
    .from(storeItemsTable)
    .where(
      inArray(
        storeItemsTable.id,
        behind.map((row) => row.itemId),
      ),
    );
  const stores = await tenantDb
    .select({
      id: storeLocationsTable.id,
      name: storeLocationsTable.name,
      nameAr: storeLocationsTable.nameAr,
    })
    .from(storeLocationsTable);
  return behind.map((row) => ({
    ...row,
    item: items.find((item: { id: number }) => item.id === row.itemId) ?? null,
    store:
      stores.find((store: { id: number }) => store.id === row.locationId) ??
      null,
  }));
}
