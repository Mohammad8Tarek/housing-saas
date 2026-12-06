import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { propertiesTable } from "./properties";

/**
 * Property licensing / activation.
 *
 * A license lives in the PUBLIC schema, not in the tenant schema: it is
 * cross-property by nature (the platform owner issues it for a hotel) and it
 * must be readable before the tenant schema is even touched.
 *
 * One row per property — the CURRENT license. Every issue / extend / suspend /
 * resume appends a row to `property_license_events`, so the history is kept
 * without ever losing the current state.
 *
 * Status is derived, never stored:
 *   suspended  → suspended_at IS NOT NULL      (manual, full lock)
 *   not_started → starts_at > now()
 *   expired    → ends_at <= now()              (automatic, read-only)
 *   active     → otherwise
 */
export const propertyLicensesTable = pgTable(
  "property_licenses",
  {
    id: serial("id").primaryKey(),
    propertyId: integer("property_id")
      .notNull()
      .references(() => propertiesTable.id, { onDelete: "cascade" }),
    // monthly | annual | custom | legacy
    plan: text("plan").notNull().default("custom"),
    startsAt: timestamp("starts_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    // Number of beds (sum of rooms.capacity) the property may hold.
    bedCap: integer("bed_cap").notNull(),
    issuedByUserId: integer("issued_by_user_id"),
    issuedByUsername: text("issued_by_username"),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspendedByUserId: integer("suspended_by_user_id"),
    suspendedByUsername: text("suspended_by_username"),
    suspendReason: text("suspend_reason"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_property_licenses_property").on(table.propertyId),
    index("idx_property_licenses_ends_at").on(table.endsAt),
    index("idx_property_licenses_suspended").on(table.suspendedAt),
  ],
);

export const propertyLicenseEventsTable = pgTable(
  "property_license_events",
  {
    id: serial("id").primaryKey(),
    propertyId: integer("property_id").notNull(),
    licenseId: integer("license_id"),
    // issued | extended | suspended | resumed | backfilled
    action: text("action").notNull(),
    plan: text("plan"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    bedCap: integer("bed_cap"),
    previousEndsAt: timestamp("previous_ends_at", { withTimezone: true }),
    previousBedCap: integer("previous_bed_cap"),
    actorUserId: integer("actor_user_id"),
    actorUsername: text("actor_username"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_property_license_events_property").on(
      table.propertyId,
      table.createdAt,
    ),
  ],
);

export type PropertyLicense = typeof propertyLicensesTable.$inferSelect;
export type PropertyLicenseEvent =
  typeof propertyLicenseEventsTable.$inferSelect;
