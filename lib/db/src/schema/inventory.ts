import {
  pgTable,
  text,
  serial,
  integer,
  boolean,
  numeric,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { costCentersTable } from "./suppliers";

/**
 * Inventory module — the hotel store.
 *
 * This is the store a hotel actually runs: the main store, the housekeeping
 * store, the engineering workshop, the F&B store. It holds consumables and
 * spares (amenities, cleaning chemicals, linen, bulbs, filters), not retail
 * stock and not a warehouse for resale.
 *
 * Everything is a ledger, never a mutable "quantity on hand" column:
 * `stock_moves` gets one row per movement — a goods receipt, an issue to a
 * department, a transfer between stores, an adjustment after a stock count, a
 * return — and the balance is the sum of those rows. Each row also stores the
 * balance it produced (`balance_after`) so a printed ledger reads like a bank
 * statement, and `unit_cost` + `value` so the store's value is auditable at the
 * moment of each move rather than re-priced later.
 *
 * Receipts from procurement post into this ledger automatically: the goods
 * receipt raises `receipt` moves for every order line that is linked to a store
 * item (`purchase_order_items.store_item_id`).
 *
 * Tables live in the PROPERTY's own tenant schema, like the rest of the ERP.
 */

export const storeLocationsTable = pgTable(
  "store_locations",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    nameAr: text("name_ar").notNull().default(""),
    // main | housekeeping | engineering | fnb | front_office | other
    kind: text("kind").notNull().default("main"),
    department: text("department").notNull().default(""),
    status: text("status").notNull().default("active"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_store_locations_code").on(t.code),
    index("idx_store_locations_status").on(t.status),
    index("idx_store_locations_kind").on(t.kind),
  ],
);

export const storeItemsTable = pgTable(
  "store_items",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    nameAr: text("name_ar").notNull().default(""),
    // amenities | cleaning | linen | engineering_spares | fnb | stationery |
    // safety | other
    category: text("category").notNull().default("other"),
    // pcs | kg | l | box | set | roll | pack
    unit: text("unit").notNull().default("pcs"),
    minLevel: numeric("min_level", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    maxLevel: numeric("max_level", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    unitCost: numeric("unit_cost", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    defaultLocationId: integer("default_location_id").references(
      () => storeLocationsTable.id,
      { onDelete: "set null" },
    ),
    costCenterId: integer("cost_center_id").references(
      () => costCentersTable.id,
      { onDelete: "set null" },
    ),
    status: text("status").notNull().default("active"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_store_items_code").on(t.code),
    index("idx_store_items_status").on(t.status),
    index("idx_store_items_category").on(t.category),
    index("idx_store_items_location").on(t.defaultLocationId),
  ],
);

export const stockMovesTable = pgTable(
  "stock_moves",
  {
    id: serial("id").primaryKey(),
    // SM-2026-0001, filled right after insert so it is nullable + unique.
    moveNumber: text("move_number"),
    itemId: integer("item_id")
      .notNull()
      .references(() => storeItemsTable.id, { onDelete: "restrict" }),
    locationId: integer("location_id")
      .notNull()
      .references(() => storeLocationsTable.id, { onDelete: "restrict" }),
    // receipt | issue | transfer_in | transfer_out | adjustment | return
    kind: text("kind").notNull(),
    // Signed: positive puts stock in, negative takes it out.
    quantity: numeric("quantity", { precision: 12, scale: 2 }).notNull(),
    unitCost: numeric("unit_cost", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    value: numeric("value", { precision: 12, scale: 2 }).notNull().default("0"),
    balanceAfter: numeric("balance_after", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // goods_receipt | purchase_order | manual | stock_count
    referenceType: text("reference_type").notNull().default("manual"),
    referenceId: integer("reference_id"),
    referenceNumber: text("reference_number").notNull().default(""),
    department: text("department").notNull().default(""),
    costCenterId: integer("cost_center_id").references(
      () => costCentersTable.id,
      { onDelete: "set null" },
    ),
    // The journal entry this move is part of; null while it is not in the books.
    glEntryId: integer("gl_entry_id"),
    // Written before stock posted to the ledger. These reach the books together,
    // in one opening entry, because their purchases were expensed at the time.
    beforeLedger: boolean("before_ledger").notNull().default(false),
    notes: text("notes").notNull().default(""),
    movedAt: timestamp("moved_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdByUserId: integer("created_by_user_id"),
    createdByName: text("created_by_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_stock_moves_number").on(t.moveNumber),
    index("idx_stock_moves_item").on(t.itemId),
    index("idx_stock_moves_location").on(t.locationId),
    index("idx_stock_moves_kind").on(t.kind),
    index("idx_stock_moves_moved_at").on(t.movedAt),
    index("idx_stock_moves_gl_entry").on(t.glEntryId),
    index("idx_stock_moves_reference").on(t.referenceType, t.referenceId),
  ],
);

/**
 * A store requisition: a department asking the store for consumables or spares.
 *
 * It exists so the issue is a decision and not a typing exercise. The
 * department raises the document, someone approves it, and only an approved
 * requisition can move the stock - the manual move stays for corrections and
 * count adjustments, not for the everyday ask.
 */
export const storeRequisitionsTable = pgTable(
  "store_requisitions",
  {
    id: serial("id").primaryKey(),
    // SR-2026-0001
    requisitionNumber: text("requisition_number"),
    department: text("department").notNull().default(""),
    costCenterId: integer("cost_center_id"),
    // draft | submitted | approved | rejected | issued | cancelled
    status: text("status").notNull().default("draft"),
    notes: text("notes").notNull().default(""),
    requestedByUserId: integer("requested_by_user_id"),
    requestedByName: text("requested_by_name").notNull().default(""),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByUserId: integer("approved_by_user_id"),
    approvedByName: text("approved_by_name").notNull().default(""),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    rejectedByName: text("rejected_by_name").notNull().default(""),
    rejectionReason: text("rejection_reason").notNull().default(""),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    issuedByName: text("issued_by_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_store_requisitions_status").on(t.status),
    index("idx_store_requisitions_department").on(t.department),
  ],
);

export const storeRequisitionItemsTable = pgTable(
  "store_requisition_items",
  {
    id: serial("id").primaryKey(),
    requisitionId: integer("requisition_id")
      .notNull()
      .references(() => storeRequisitionsTable.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => storeItemsTable.id, { onDelete: "restrict" }),
    locationId: integer("location_id")
      .notNull()
      .references(() => storeLocationsTable.id, { onDelete: "restrict" }),
    quantity: numeric("quantity", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    issuedQuantity: numeric("issued_quantity", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    notes: text("notes").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("idx_store_requisition_items_request").on(t.requisitionId)],
);

/**
 * The requisition's approval trail, the same shape the purchase request keeps:
 * one row per step, so who asked and who approved survives the status field.
 */
export const storeRequisitionApprovalsTable = pgTable(
  "store_requisition_approvals",
  {
    id: serial("id").primaryKey(),
    requisitionId: integer("requisition_id")
      .notNull()
      .references(() => storeRequisitionsTable.id, { onDelete: "cascade" }),
    // submitted | approved | rejected | issued
    action: text("action").notNull(),
    actorUserId: integer("actor_user_id"),
    actorName: text("actor_name").notNull().default(""),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_store_requisition_approvals_request").on(t.requisitionId)],
);

export type StoreRequisition = typeof storeRequisitionsTable.$inferSelect;
export type StoreRequisitionItem =
  typeof storeRequisitionItemsTable.$inferSelect;
