import {
  pgTable,
  text,
  serial,
  integer,
  numeric,
  boolean,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { membersTable } from "./memberships";

/**
 * Restaurant & POS — the hotel's outlets, their menus, their tables and the
 * checks that run through them.
 *
 * Hotel-shaped, not retail-shaped: an outlet is a place (the main restaurant,
 * the pool bar, room service, the lobby café), a table belongs to one outlet, a
 * check is opened against a table or as room service, and its lines are menu
 * items priced at the moment they were ordered. Members get their tier discount
 * from the memberships module; residents can charge a check to their room,
 * which is why a check carries both a payment state and a settlement.
 *
 * Money is numeric(12,2) so Postgres does the arithmetic exactly, and every
 * total is stored on the check rather than recomputed on read, so a printed
 * bill never changes because a price was edited afterwards.
 *
 * Tables live in the property's tenant schema like everything else.
 */

export const restaurantOutletsTable = pgTable(
  "restaurant_outlets",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    // restaurant | bar | cafe | room_service | banquet
    kind: text("kind").notNull().default("restaurant"),
    // where the revenue lands: F&B, banquet, room service
    revenueCentre: text("revenue_centre").notNull().default("fnb"),
    phone: text("phone").notNull().default(""),
    openingTime: text("opening_time").notNull().default(""),
    closingTime: text("closing_time").notNull().default(""),
    // service charge and tax percentages applied to a check in this outlet
    serviceChargePercent: numeric("service_charge_percent", {
      precision: 5,
      scale: 2,
    })
      .notNull()
      .default("0"),
    taxPercent: numeric("tax_percent", { precision: 5, scale: 2 })
      .notNull()
      .default("0"),
    // the store its sales are taken from; null: sales leave the stock alone
    storeLocationId: integer("store_location_id"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_restaurant_outlets_code").on(table.code),
    index("idx_restaurant_outlets_kind").on(table.kind),
  ],
);

export const menuCategoriesTable = pgTable(
  "menu_categories",
  {
    id: serial("id").primaryKey(),
    outletId: integer("outlet_id")
      .notNull()
      .references(() => restaurantOutletsTable.id, { onDelete: "cascade" }),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_menu_categories_outlet").on(table.outletId)],
);

export const menuItemsTable = pgTable(
  "menu_items",
  {
    id: serial("id").primaryKey(),
    outletId: integer("outlet_id")
      .notNull()
      .references(() => restaurantOutletsTable.id, { onDelete: "cascade" }),
    categoryId: integer("category_id").references(
      () => menuCategoriesTable.id,
      {
        onDelete: "set null",
      },
    ),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    price: numeric("price", { precision: 12, scale: 2 }).notNull().default("0"),
    // cost is kept so a margin can be read without another module
    cost: numeric("cost", { precision: 12, scale: 2 }).notNull().default("0"),
    // food | beverage | service | other — decides the tax treatment if needed
    itemKind: text("item_kind").notNull().default("food"),
    // what the item consumes from the store, when it is a stocked product
    storeItemId: integer("store_item_id"),
    isAvailable: boolean("is_available").notNull().default(true),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_menu_items_code").on(table.code),
    index("idx_menu_items_outlet").on(table.outletId),
    index("idx_menu_items_category").on(table.categoryId),
  ],
);

export const restaurantTablesTable = pgTable(
  "restaurant_tables",
  {
    id: serial("id").primaryKey(),
    outletId: integer("outlet_id")
      .notNull()
      .references(() => restaurantOutletsTable.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    seats: integer("seats").notNull().default(2),
    // free | occupied | reserved | cleaning
    status: text("status").notNull().default("free"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_restaurant_tables_code").on(table.code),
    index("idx_restaurant_tables_outlet").on(table.outletId),
    index("idx_restaurant_tables_status").on(table.status),
  ],
);

export const restaurantChecksTable = pgTable(
  "restaurant_checks",
  {
    id: serial("id").primaryKey(),
    // CHK-2026-0001, filled right after insert so it is nullable + unique
    checkNumber: text("check_number"),
    outletId: integer("outlet_id")
      .notNull()
      .references(() => restaurantOutletsTable.id, { onDelete: "restrict" }),
    tableId: integer("table_id").references(() => restaurantTablesTable.id, {
      onDelete: "set null",
    }),
    // dine_in | room_service | takeaway | banquet
    serviceKind: text("service_kind").notNull().default("dine_in"),
    guests: integer("guests").notNull().default(1),
    // the member whose discount applies, when the guest is a member
    memberId: integer("member_id").references(() => membersTable.id, {
      onDelete: "set null",
    }),
    // the resident whose room the check is charged to, when it is charged
    residentProfileId: integer("resident_profile_id"),
    roomLabel: text("room_label").notNull().default(""),
    waiterName: text("waiter_name").notNull().default(""),
    // open | settled | void
    status: text("status").notNull().default("open"),
    subtotal: numeric("subtotal", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    discountAmount: numeric("discount_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    serviceCharge: numeric("service_charge", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    taxAmount: numeric("tax_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    total: numeric("total", { precision: 12, scale: 2 }).notNull().default("0"),
    // cash | card | room_charge | member_account | complimentary
    paymentMethod: text("payment_method").notNull().default(""),
    paidAmount: numeric("paid_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_restaurant_checks_number").on(table.checkNumber),
    index("idx_restaurant_checks_outlet").on(table.outletId),
    index("idx_restaurant_checks_status").on(table.status),
    index("idx_restaurant_checks_member").on(table.memberId),
    index("idx_restaurant_checks_opened").on(table.openedAt),
  ],
);

export const restaurantCheckItemsTable = pgTable(
  "restaurant_check_items",
  {
    id: serial("id").primaryKey(),
    checkId: integer("check_id")
      .notNull()
      .references(() => restaurantChecksTable.id, { onDelete: "cascade" }),
    menuItemId: integer("menu_item_id").references(() => menuItemsTable.id, {
      onDelete: "set null",
    }),
    // the name and price are copied onto the line, so a bill reprints as it was
    // even after the menu changes
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 3 })
      .notNull()
      .default("1"),
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    lineTotal: numeric("line_total", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    notes: text("notes").notNull().default(""),
    // open | sent | served | void
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_restaurant_check_items_check").on(table.checkId),
    index("idx_restaurant_check_items_item").on(table.menuItemId),
  ],
);

/** What one portion of a menu item takes from the store. */
export const menuRecipeLinesTable = pgTable(
  "menu_recipe_lines",
  {
    id: serial("id").primaryKey(),
    menuItemId: integer("menu_item_id")
      .notNull()
      .references(() => menuItemsTable.id, { onDelete: "cascade" }),
    storeItemId: integer("store_item_id").notNull(),
    // in the store item's own unit: 0.007 of a kilo is seven grams
    quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
  },
  (table) => [
    uniqueIndex("uq_menu_recipe_lines").on(table.menuItemId, table.storeItemId),
  ],
);

/**
 * What sales used, exactly, signed: a voided check writes its own back below
 * zero. The stock ledger moves in hundredths and only what is on the shelf, so
 * it follows the sum of these and catches up when it can.
 */
export const menuConsumptionTable = pgTable(
  "menu_consumption",
  {
    id: serial("id").primaryKey(),
    checkId: integer("check_id").notNull(),
    storeItemId: integer("store_item_id").notNull(),
    locationId: integer("location_id").notNull(),
    quantity: numeric("quantity", { precision: 16, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_menu_consumption_check").on(table.checkId),
    index("idx_menu_consumption_stock").on(table.storeItemId, table.locationId),
  ],
);

export type RestaurantOutlet = typeof restaurantOutletsTable.$inferSelect;
export type MenuCategory = typeof menuCategoriesTable.$inferSelect;
export type MenuItem = typeof menuItemsTable.$inferSelect;
export type RestaurantTable = typeof restaurantTablesTable.$inferSelect;
export type RestaurantCheck = typeof restaurantChecksTable.$inferSelect;
export type RestaurantCheckItem = typeof restaurantCheckItemsTable.$inferSelect;
