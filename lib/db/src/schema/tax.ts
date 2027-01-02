/**
 * Taxes as objects, not a rate typed onto each document.
 *
 * A tax has a rate and an account it posts to. The documents point at the tax
 * instead of copying a percentage, and the VAT return reads the accounts from
 * here rather than naming two of them in the code.
 *
 * The general Egyptian VAT rate is 14%: Law 67/2016 Article 3, which set 13%
 * for FY2016/2017 and 14% from FY2017/2018 onwards, restated unchanged by Law
 * 149/2026 (Official Gazette 2026-08).
 */
import {
  pgTable,
  text,
  serial,
  boolean,
  numeric,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const taxesTable = pgTable(
  "taxes",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull().default(""),
    rate: numeric("rate", { precision: 6, scale: 3 }).notNull().default("0"),
    // sales = collected on what the hotel sells (output VAT);
    // purchase = paid on what it buys (input VAT, recoverable)
    scope: text("scope").notNull().default("sales"),
    // the ledger account this tax posts to
    accountCode: text("account_code").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_taxes_code_scope").on(table.code, table.scope),
    index("idx_taxes_scope").on(table.scope),
  ],
);

export type Tax = typeof taxesTable.$inferSelect;
