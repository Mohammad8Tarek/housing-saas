import { sql } from "drizzle-orm";
import {
  date,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** A company or travel agent whose guests' bills it pays later. */
export const clientAccountsTable = pgTable(
  "client_accounts",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull().default(""),
    nameEn: text("name_en").notNull().default(""),
    // company | agent | other
    kind: text("kind").notNull().default("company"),
    taxId: text("tax_id").notNull().default(""),
    contactName: text("contact_name").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    address: text("address").notNull().default(""),
    // null: no limit
    creditLimit: numeric("credit_limit", { precision: 14, scale: 2 }),
    paymentDays: integer("payment_days").notNull().default(30),
    // active | inactive
    status: text("status").notNull().default("active"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex("uq_client_accounts_code").on(table.code)],
);

/**
 * What a client was charged and what it paid, signed: positive is owed. The
 * balance is their sum, and payments clear the oldest charge first.
 */
export const clientLinesTable = pgTable(
  "client_lines",
  {
    id: serial("id").primaryKey(),
    clientId: integer("client_id")
      .notNull()
      .references(() => clientAccountsTable.id, { onDelete: "restrict" }),
    // folio | payment | opening
    kind: text("kind").notNull(),
    lineDate: date("line_date").notNull(),
    dueDate: date("due_date").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    folioId: integer("folio_id"),
    folioPostingId: integer("folio_posting_id"),
    method: text("method").notNull().default(""),
    reference: text("reference").notNull().default(""),
    note: text("note").notNull().default(""),
    createdBy: text("created_by").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: text("voided_by").notNull().default(""),
  },
  (table) => [
    index("idx_client_lines_client").on(table.clientId, table.lineDate),
    uniqueIndex("uq_client_lines_folio_posting")
      .on(table.folioPostingId)
      .where(sql`${table.folioPostingId} is not null`),
  ],
);

export type ClientAccount = typeof clientAccountsTable.$inferSelect;
export type ClientLine = typeof clientLinesTable.$inferSelect;
