import { sql } from "drizzle-orm";
import {
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** One person's time at a cash drawer, from the float to the count. */
export const cashShiftsTable = pgTable(
  "cash_shifts",
  {
    id: serial("id").primaryKey(),
    shiftNumber: text("shift_number").notNull().default(""),
    userId: integer("user_id").notNull(),
    userName: text("user_name").notNull().default(""),
    // open | closed
    status: text("status").notNull().default("open"),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    openingFloat: numeric("opening_float", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedByName: text("closed_by_name").notNull().default(""),
    // what the drawer should have held at the close, and what was counted
    expectedCash: numeric("expected_cash", { precision: 14, scale: 2 }),
    countedCash: numeric("counted_cash", { precision: 14, scale: 2 }),
    note: text("note").notNull().default(""),
  },
  (table) => [
    uniqueIndex("uq_cash_shifts_one_open")
      .on(table.userId)
      .where(sql`${table.status} = 'open'`),
    index("idx_cash_shifts_opened").on(table.openedAt),
  ],
);

/**
 * Money that changed hands at a desk, signed: positive into the drawer. Card
 * and transfer lines are kept so a shift can be checked against the card
 * machine, and never count as cash.
 */
export const cashMovementsTable = pgTable(
  "cash_movements",
  {
    id: serial("id").primaryKey(),
    // null: taken by someone who had no open shift
    shiftId: integer("shift_id").references(() => cashShiftsTable.id, {
      onDelete: "restrict",
    }),
    userId: integer("user_id"),
    userName: text("user_name").notNull().default(""),
    method: text("method").notNull().default("cash"),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    // foreign notes are listed apart; the drawer is counted in the books' own
    currency: text("currency").notNull().default("EGP"),
    // front_office | restaurant | membership | sports | drop | top_up
    sourceType: text("source_type").notNull(),
    sourceId: integer("source_id"),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_cash_movements_shift").on(table.shiftId),
    index("idx_cash_movements_created").on(table.createdAt),
  ],
);

export type CashShift = typeof cashShiftsTable.$inferSelect;
export type CashMovement = typeof cashMovementsTable.$inferSelect;
