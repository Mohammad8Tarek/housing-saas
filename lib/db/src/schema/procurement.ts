import {
  pgTable,
  text,
  serial,
  integer,
  jsonb,
  numeric,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { costCentersTable, suppliersTable } from "./suppliers";

/**
 * Procurement module — purchase requests, orders, receipts, invoices, payments.
 *
 * Every table lives in the PROPERTY's own tenant schema, like rooms, folios and
 * assignments: one property's requests and orders can never be read or written
 * by another. Money columns are `numeric(12,2)` so Postgres does the arithmetic
 * exactly; the API converts at the edges.
 *
 * The chain is deliberately linked, not a set of separate screens:
 *   purchase_request -> purchase_order -> goods_receipt -> supplier_invoice -> payment
 * `purchase_orders.request_id` points back at the request it came from,
 * `purchase_order_items.request_item_id` keeps line-level traceability, and
 * receipts and invoices always hang off the order they belong to.
 *
 * Suppliers and cost centres come from the suppliers module.
 */

export const purchaseRequestsTable = pgTable(
  "purchase_requests",
  {
    id: serial("id").primaryKey(),
    // PR-2026-0001, filled right after insert so it is nullable + unique.
    requestNumber: text("request_number"),
    title: text("title").notNull(),
    department: text("department").notNull().default(""),
    costCenterId: integer("cost_center_id").references(
      () => costCentersTable.id,
      { onDelete: "set null" },
    ),
    // draft | submitted | approved | rejected | converted | cancelled
    status: text("status").notNull().default("draft"),
    // low | normal | high | urgent
    priority: text("priority").notNull().default("normal"),
    neededByDate: text("needed_by_date").notNull().default(""),
    currency: text("currency").notNull().default("EGP"),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    notes: text("notes").notNull().default(""),
    requestedByUserId: integer("requested_by_user_id"),
    requestedByName: text("requested_by_name").notNull().default(""),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedByUserId: integer("approved_by_user_id"),
    approvedByName: text("approved_by_name").notNull().default(""),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    rejectedByUserId: integer("rejected_by_user_id"),
    rejectedByName: text("rejected_by_name").notNull().default(""),
    rejectionReason: text("rejection_reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_purchase_requests_number").on(t.requestNumber),
    index("idx_purchase_requests_status").on(t.status),
    index("idx_purchase_requests_cost_center").on(t.costCenterId),
    index("idx_purchase_requests_created").on(t.createdAt),
  ],
);

export const purchaseRequestItemsTable = pgTable(
  "purchase_request_items",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => purchaseRequestsTable.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    // The store item this line buys, when the line came from the store's
    // reorder signal rather than being typed by hand. What stops a second
    // request for the same item while the first is still open.
    storeItemId: integer("store_item_id"),
    unit: text("unit").notNull().default("pcs"),
    quantity: numeric("quantity", { precision: 12, scale: 2 })
      .notNull()
      .default("1"),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    lineTotal: numeric("line_total", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    notes: text("notes").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("idx_purchase_request_items_request").on(t.requestId),
    index("idx_purchase_request_items_store_item").on(t.storeItemId),
  ],
);

export const purchaseOrdersTable = pgTable(
  "purchase_orders",
  {
    id: serial("id").primaryKey(),
    // PO-2026-0001
    orderNumber: text("order_number"),
    // The request this order was raised from. NULL only for a direct order.
    requestId: integer("request_id").references(
      () => purchaseRequestsTable.id,
      { onDelete: "set null" },
    ),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliersTable.id, { onDelete: "restrict" }),
    costCenterId: integer("cost_center_id").references(
      () => costCentersTable.id,
      { onDelete: "set null" },
    ),
    // draft | issued | partially_received | received | cancelled
    status: text("status").notNull().default("draft"),
    issueDate: text("issue_date").notNull().default(""),
    expectedDate: text("expected_date").notNull().default(""),
    currency: text("currency").notNull().default("EGP"),
    subtotal: numeric("subtotal", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    taxAmount: numeric("tax_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // Value of what has actually been received, kept in step by receipts.
    receivedAmount: numeric("received_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // The hotel's own reference for the order, from the import sheet. Two rows
    // with the same reference are one order even when they share a supplier and
    // an issue date; it is what makes a re-import recognise itself.
    sourceRef: text("source_ref"),
    notes: text("notes").notNull().default(""),
    createdByUserId: integer("created_by_user_id"),
    createdByName: text("created_by_name").notNull().default(""),
    issuedAt: timestamp("issued_at", { withTimezone: true }),
    issuedByUserId: integer("issued_by_user_id"),
    issuedByName: text("issued_by_name").notNull().default(""),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledByUserId: integer("cancelled_by_user_id"),
    cancelledByName: text("cancelled_by_name").notNull().default(""),
    cancelReason: text("cancel_reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_purchase_orders_number").on(t.orderNumber),
    index("idx_purchase_orders_status").on(t.status),
    index("idx_purchase_orders_supplier").on(t.supplierId),
    index("idx_purchase_orders_request").on(t.requestId),
    index("idx_purchase_orders_created").on(t.createdAt),
  ],
);

export const purchaseOrderItemsTable = pgTable(
  "purchase_order_items",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => purchaseOrdersTable.id, { onDelete: "cascade" }),
    // Line-level link back to the request line it came from.
    requestItemId: integer("request_item_id").references(
      () => purchaseRequestItemsTable.id,
      { onDelete: "set null" },
    ),
    description: text("description").notNull(),
    unit: text("unit").notNull().default("pcs"),
    quantity: numeric("quantity", { precision: 12, scale: 2 })
      .notNull()
      .default("1"),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    lineTotal: numeric("line_total", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // the account this line's cost lands in; empty means the invoice decides
    expenseAccountCode: text("expense_account_code").notNull().default(""),
    receivedQuantity: numeric("received_quantity", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // The store item this line feeds. Optional: a line without it is received
    // onto the order but not posted into the store ledger.
    storeItemId: integer("store_item_id"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("idx_purchase_order_items_order").on(t.orderId),
    index("idx_purchase_order_items_store_item").on(t.storeItemId),
    index("idx_purchase_order_items_request_item").on(t.requestItemId),
  ],
);

export const goodsReceiptsTable = pgTable(
  "goods_receipts",
  {
    id: serial("id").primaryKey(),
    // GRN-2026-0001
    receiptNumber: text("receipt_number"),
    orderId: integer("order_id")
      .notNull()
      .references(() => purchaseOrdersTable.id, { onDelete: "cascade" }),
    receivedDate: text("received_date").notNull().default(""),
    // what the order's currency was worth that day; the store holds the goods in
    // the books' own. Null when the order was already in it
    exchangeRate: numeric("exchange_rate", { precision: 16, scale: 6 }),
    notes: text("notes").notNull().default(""),
    // posted | void
    status: text("status").notNull().default("posted"),
    receivedByUserId: integer("received_by_user_id"),
    receivedByName: text("received_by_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_goods_receipts_number").on(t.receiptNumber),
    index("idx_goods_receipts_order").on(t.orderId),
  ],
);

export const goodsReceiptItemsTable = pgTable(
  "goods_receipt_items",
  {
    id: serial("id").primaryKey(),
    receiptId: integer("receipt_id")
      .notNull()
      .references(() => goodsReceiptsTable.id, { onDelete: "cascade" }),
    orderItemId: integer("order_item_id")
      .notNull()
      .references(() => purchaseOrderItemsTable.id, { onDelete: "cascade" }),
    quantityReceived: numeric("quantity_received", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // good | damaged | short
    condition: text("condition").notNull().default("good"),
    notes: text("notes").notNull().default(""),
  },
  (t) => [
    index("idx_goods_receipt_items_receipt").on(t.receiptId),
    index("idx_goods_receipt_items_order_item").on(t.orderItemId),
  ],
);

export const supplierInvoicesTable = pgTable(
  "supplier_invoices",
  {
    id: serial("id").primaryKey(),
    invoiceNumber: text("invoice_number").notNull(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliersTable.id, { onDelete: "restrict" }),
    orderId: integer("order_id").references(() => purchaseOrdersTable.id, {
      onDelete: "set null",
    }),
    // the dimensions the cost belongs to, carried so the ledger posting can
    // say which cost centre and department the money was spent for
    costCenterId: integer("cost_center_id").references(
      () => costCentersTable.id,
      { onDelete: "set null" },
    ),
    department: text("department").notNull().default(""),
    invoiceDate: text("invoice_date").notNull().default(""),
    dueDate: text("due_date").notNull().default(""),
    currency: text("currency").notNull().default("EGP"),
    subtotal: numeric("subtotal", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    taxAmount: numeric("tax_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    paidAmount: numeric("paid_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // recorded | partially_paid | paid | void
    status: text("status").notNull().default("recorded"),
    // the account the bill posted to, kept so a refused posting can be redone
    // without guessing; '' means it was never recorded (an old invoice)
    expenseAccountCode: text("expense_account_code").notNull().default(""),
    // how the net was split over accounts, when it was: [{accountCode, amount}],
    // with what a part is already worth in the books when it clears goods that
    // came in at an earlier rate
    allocations: jsonb("allocations")
      .$type<Array<{ accountCode: string; amount: number; worth?: number }>>()
      .notNull()
      .default([]),
    notes: text("notes").notNull().default(""),
    createdByUserId: integer("created_by_user_id"),
    createdByName: text("created_by_name").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_supplier_invoices_supplier").on(t.supplierId),
    index("idx_supplier_invoices_order").on(t.orderId),
    index("idx_supplier_invoices_status").on(t.status),
  ],
);

export const supplierInvoicePaymentsTable = pgTable(
  "supplier_invoice_payments",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoice_id")
      .notNull()
      .references(() => supplierInvoicesTable.id, { onDelete: "cascade" }),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    // cash | bank_transfer | cheque | card
    method: text("method").notNull().default("bank_transfer"),
    reference: text("reference").notNull().default(""),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    notes: text("notes").notNull().default(""),
    paidByUserId: integer("paid_by_user_id"),
    paidByName: text("paid_by_name").notNull().default(""),
  },
  (t) => [index("idx_supplier_invoice_payments_invoice").on(t.invoiceId)],
);

export type PurchaseRequest = typeof purchaseRequestsTable.$inferSelect;
export type PurchaseRequestItem = typeof purchaseRequestItemsTable.$inferSelect;
export type PurchaseOrder = typeof purchaseOrdersTable.$inferSelect;
export type PurchaseOrderItem = typeof purchaseOrderItemsTable.$inferSelect;
export type GoodsReceipt = typeof goodsReceiptsTable.$inferSelect;
export type GoodsReceiptItem = typeof goodsReceiptItemsTable.$inferSelect;
export type SupplierInvoice = typeof supplierInvoicesTable.$inferSelect;

/**
 * Every step a purchase request takes through approval, in the order it
 * happened. The request row keeps only the current status, so this is what
 * makes the trail auditable - who asked, who approved, who refused and why.
 */
export const purchaseRequestApprovalsTable = pgTable(
  "purchase_request_approvals",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => purchaseRequestsTable.id, { onDelete: "cascade" }),
    // submitted | approved | rejected
    action: text("action").notNull(),
    actorUserId: integer("actor_user_id"),
    actorName: text("actor_name").notNull().default(""),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_purchase_request_approvals_request").on(table.requestId),
  ],
);

export type PurchaseRequestApproval =
  typeof purchaseRequestApprovalsTable.$inferSelect;
export type SupplierInvoicePayment =
  typeof supplierInvoicePaymentsTable.$inferSelect;
