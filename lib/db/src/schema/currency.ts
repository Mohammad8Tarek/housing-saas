import {
  date,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * What one unit of a currency is worth in the currency of the books, from a
 * day on, until a later day says otherwise.
 */
export const exchangeRatesTable = pgTable(
  "exchange_rates",
  {
    id: serial("id").primaryKey(),
    // USD, EUR, ...; never the books' own
    currency: text("currency").notNull(),
    rateDate: date("rate_date").notNull(),
    rate: numeric("rate", { precision: 16, scale: 6 }).notNull(),
    createdBy: text("created_by").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_exchange_rates_day").on(table.currency, table.rateDate),
  ],
);

export type ExchangeRate = typeof exchangeRatesTable.$inferSelect;
