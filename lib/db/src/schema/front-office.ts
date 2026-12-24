import {
  pgTable,
  text,
  serial,
  integer,
  boolean,
  numeric,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Front office core: rates, folios, business date.
 *
 * Every table here lives in the PROPERTY's own tenant schema, like rooms,
 * assignments and reservations: one hotel's rates and folios can never be read
 * or written by another hotel. Money columns are `numeric(12,2)` so Postgres
 * does the arithmetic exactly; the API converts at the edges.
 */

export const ratePlansTable = pgTable(
  "rate_plans",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull().default(""),
    currency: text("currency").notNull().default("EGP"),
    // nightly | weekly | monthly
    pricingMode: text("pricing_mode").notNull().default("nightly"),
    baseAmount: numeric("base_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    taxPercent: numeric("tax_percent", { precision: 6, scale: 3 })
      .notNull()
      .default("0"),
    includedAdults: integer("included_adults").notNull().default(1),
    extraAdultAmount: numeric("extra_adult_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    validFrom: text("valid_from").notNull().default(""),
    validTo: text("valid_to").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    // Cancellation policy. Zero free days and zero penalty nights is the
    // default and means what every plan does today: cancel freely, charge
    // nothing. A property opts in by setting either.
    cancelFreeDays: integer("cancel_free_days").notNull().default(0),
    cancelPenaltyNights: integer("cancel_penalty_nights").notNull().default(0),
    // How many nights a no-show charges. Zero, the default, charges nothing:
    // marking a guest as a no-show is a state change, not a bill, until a
    // property says otherwise.
    noShowChargeNights: integer("no_show_charge_nights").notNull().default(0),
    // The dimensions this plan's revenue belongs to, so a cancellation fee or a
    // no-show charge reaches the ledger with a cost centre like a room night.
    costCenter: text("cost_center").notNull().default(""),
    department: text("department").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_rate_plans_code").on(t.code),
    index("idx_rate_plans_active").on(t.isActive),
  ],
);

export const ratePlanPricesTable = pgTable(
  "rate_plan_prices",
  {
    id: serial("id").primaryKey(),
    ratePlanId: integer("rate_plan_id")
      .notNull()
      .references(() => ratePlansTable.id, { onDelete: "cascade" }),
    roomType: text("room_type").notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("uq_rate_plan_prices_type").on(t.ratePlanId, t.roomType)],
);

export const rateSeasonsTable = pgTable(
  "rate_seasons",
  {
    id: serial("id").primaryKey(),
    ratePlanId: integer("rate_plan_id")
      .notNull()
      .references(() => ratePlansTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    multiplier: numeric("multiplier", { precision: 6, scale: 3 })
      .notNull()
      .default("1"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_rate_seasons_plan").on(t.ratePlanId)],
);

export const foliosTable = pgTable(
  "folios",
  {
    id: serial("id").primaryKey(),
    // in_house | reservation
    stayType: text("stay_type").notNull().default("in_house"),
    profileId: integer("profile_id"),
    reservationId: integer("reservation_id"),
    roomId: integer("room_id"),
    roomType: text("room_type").notNull().default(""),
    guestName: text("guest_name").notNull(),
    ratePlanId: integer("rate_plan_id").references(() => ratePlansTable.id, {
      onDelete: "set null",
    }),
    checkInDate: text("check_in_date").notNull(),
    checkOutDate: text("check_out_date").notNull(),
    // open | closed
    status: text("status").notNull().default("open"),
    currency: text("currency").notNull().default("EGP"),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    openedBy: text("opened_by"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_folios_status").on(t.status),
    index("idx_folios_room").on(t.roomId),
    index("idx_folios_checkout").on(t.checkOutDate),
  ],
);

export const folioPostingsTable = pgTable(
  "folio_postings",
  {
    id: serial("id").primaryKey(),
    folioId: integer("folio_id")
      .notNull()
      .references(() => foliosTable.id, { onDelete: "cascade" }),
    // The business date the posting belongs to, not the wall clock.
    businessDate: text("business_date").notNull(),
    // charge | payment | adjustment
    kind: text("kind").notNull(),
    code: text("code").notNull().default(""),
    description: text("description").notNull().default(""),
    quantity: numeric("quantity", { precision: 10, scale: 2 })
      .notNull()
      .default("1"),
    unitAmount: numeric("unit_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // Signed: charges positive, payments negative, adjustments as entered.
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    // cash | card | transfer | ota (payments only)
    method: text("method"),
    reference: text("reference"),
    // rate | manual | payment | adjustment | tax
    source: text("source").notNull().default("manual"),
    // The room's cost centre and department, carried onto the ledger entry.
    costCenter: text("cost_center").notNull().default(""),
    department: text("department").notNull().default(""),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: text("voided_by"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idx_folio_postings_folio").on(t.folioId),
    index("idx_folio_postings_date").on(t.businessDate),
  ],
);

export const businessDatesTable = pgTable(
  "business_dates",
  {
    id: serial("id").primaryKey(),
    currentDate: text("business_date").notNull(),
    status: text("status").notNull().default("open"),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastClosedAt: timestamp("last_closed_at", { withTimezone: true }),
    lastClosedBy: text("last_closed_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("idx_business_dates_current").on(t.currentDate)],
);

export const endOfDayRunsTable = pgTable(
  "end_of_day_runs",
  {
    id: serial("id").primaryKey(),
    businessDate: text("business_date").notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    closedBy: text("closed_by"),
    revenue: numeric("revenue", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    tax: numeric("tax", { precision: 12, scale: 2 }).notNull().default("0"),
    payments: numeric("payments", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    adjustments: numeric("adjustments", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    totals: jsonb("totals").notNull().default({}),
    exceptions: jsonb("exceptions").notNull().default([]),
    // closed | closed_with_exceptions
    status: text("status").notNull().default("closed"),
    // A close can be undone once. The row stays: who closed the day, who
    // reopened it, when, and why are all on the same record.
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    reopenedBy: text("reopened_by"),
    reopenReason: text("reopen_reason").notNull().default(""),
  },
  (t) => [uniqueIndex("uq_end_of_day_runs_date").on(t.businessDate)],
);

/**
 * One row per night the room charges were posted for. The unique business date
 * is what makes the night audit idempotent: the second run for the same night
 * finds the row and refuses instead of charging the guests twice.
 */
export const nightAuditRunsTable = pgTable(
  "night_audit_runs",
  {
    id: serial("id").primaryKey(),
    businessDate: text("business_date").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    postedBy: text("posted_by"),
    folios: integer("folios").notNull().default(0),
    roomCharges: numeric("room_charges", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    taxes: numeric("taxes", { precision: 12, scale: 2 }).notNull().default("0"),
    currency: text("currency").notNull().default("EGP"),
    // Folios the run could not price. They are why the day cannot close yet.
    exceptions: jsonb("exceptions").$type<unknown[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("uq_night_audit_runs_date").on(t.businessDate)],
);
