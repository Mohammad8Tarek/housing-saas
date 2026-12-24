import { sql } from "drizzle-orm";
import {
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { glAccountsTable, glLinesTable } from "./accounting";

/**
 * Lines of the bank and lines of the books that are the same money. The two
 * sides of a match always come to the same amount.
 */
export const bankMatchesTable = pgTable(
  "bank_matches",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => glAccountsTable.id, { onDelete: "restrict" }),
    // the last date among its lines: before it, both sides were still open
    settledOn: date("settled_on").notNull(),
    createdBy: text("created_by").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_bank_matches_account").on(table.accountId)],
);

/** What the bank says happened: money in is positive, money out negative. */
export const bankLinesTable = pgTable(
  "bank_lines",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => glAccountsTable.id, { onDelete: "restrict" }),
    lineDate: date("line_date").notNull(),
    description: text("description").notNull().default(""),
    reference: text("reference").notNull().default(""),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    // null: not matched yet
    matchId: integer("match_id").references(() => bankMatchesTable.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_bank_lines_account").on(table.accountId, table.lineDate),
    index("idx_bank_lines_match").on(table.matchId),
  ],
);

/** The ledger lines inside each match; a line is matched once. */
export const bankMatchLinesTable = pgTable(
  "bank_match_lines",
  {
    glLineId: integer("gl_line_id")
      .primaryKey()
      .references(() => glLinesTable.id, { onDelete: "restrict" }),
    matchId: integer("match_id")
      .notNull()
      .references(() => bankMatchesTable.id, { onDelete: "cascade" }),
  },
  (table) => [index("idx_bank_match_lines_match").on(table.matchId)],
);

/** A line still open on the day an account was reconciled. */
export type OpenItem = {
  date: string;
  text: string;
  /** The Arabic wording of an entry; a bank's own text has only one. */
  textAr?: string;
  reference: string;
  amount: number;
};

/**
 * An account agreed with its bank as of a day. What was open that day is kept
 * as it was, so the report does not change when a late entry is posted.
 */
export const bankReconciliationsTable = pgTable(
  "bank_reconciliations",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => glAccountsTable.id, { onDelete: "restrict" }),
    statementDate: date("statement_date").notNull(),
    statementBalance: numeric("statement_balance", {
      precision: 14,
      scale: 2,
    }).notNull(),
    bookBalance: numeric("book_balance", { precision: 14, scale: 2 }).notNull(),
    openItems: jsonb("open_items")
      .$type<{ books: OpenItem[]; bank: OpenItem[] }>()
      .notNull()
      .default(sql`'{"books":[],"bank":[]}'::jsonb`),
    createdBy: text("created_by").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_bank_reconciliations").on(
      table.accountId,
      table.statementDate,
    ),
  ],
);

export type BankLine = typeof bankLinesTable.$inferSelect;
export type BankReconciliation = typeof bankReconciliationsTable.$inferSelect;
