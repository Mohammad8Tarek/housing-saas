import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Suppliers module — the supplier master and the cost-centre dimension.
 *
 * Every table lives in the PROPERTY's own tenant schema, like rooms, folios and
 * assignments: one property's suppliers, requests and orders can never be read
 * or written by another. Money columns are `numeric(12,2)` so Postgres does the
 * arithmetic exactly; the API converts at the edges.
 *
 * `cost_centers` is the shared dimension the rest of the buy side points at
 * (a supplier may be pinned to one, and every purchase request and order
 * carries one), so spend can be read per centre without a schema change.
 *
 * The procurement module depends on this one: its tables reference
 * `suppliers.id` and `cost_centers.id`.
 */

export const costCentersTable = pgTable(
  "cost_centers",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    nameAr: text("name_ar").notNull().default(""),
    // active | inactive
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
    uniqueIndex("uq_cost_centers_code").on(t.code),
    index("idx_cost_centers_status").on(t.status),
  ],
);

export const suppliersTable = pgTable(
  "suppliers",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    nameAr: text("name_ar").notNull().default(""),
    // general | maintenance | housekeeping | food | services | other
    category: text("category").notNull().default("general"),
    contactName: text("contact_name").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    address: text("address").notNull().default(""),
    taxId: text("tax_id").notNull().default(""),
    currency: text("currency").notNull().default("EGP"),
    paymentTermsDays: integer("payment_terms_days").notNull().default(30),
    // Optional link: a supplier kept against one cost centre.
    costCenterId: integer("cost_center_id").references(
      () => costCentersTable.id,
      { onDelete: "set null" },
    ),
    // active | inactive
    status: text("status").notNull().default("active"),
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
    uniqueIndex("uq_suppliers_code").on(t.code),
    index("idx_suppliers_status").on(t.status),
    index("idx_suppliers_category").on(t.category),
    index("idx_suppliers_cost_center").on(t.costCenterId),
  ],
);


export type CostCenter = typeof costCentersTable.$inferSelect;
export type Supplier = typeof suppliersTable.$inferSelect;
