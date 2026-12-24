import {
  pgTable,
  text,
  serial,
  integer,
  numeric,
  boolean,
  date,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Accounting — the ledger every other module posts into.
 *
 * A chart of accounts with the five usual types; a journal entry that carries
 * lines; and the rule that decides whether an entry may exist: debits must equal
 * credits, in the same currency, to the piastre. An entry is a draft until it is
 * posted, and a posted entry is never edited - it is reversed by another entry,
 * because a ledger that can be rewritten is not a ledger.
 *
 * Everything else in the ERP that moves money (a settled restaurant check, a
 * supplier invoice, a payroll run) posts here through a journal entry with a
 * source type and id, so the ledger can always say where a line came from.
 *
 * Tables live in the property's tenant schema like everything else.
 */

export const glAccountsTable = pgTable(
  "gl_accounts",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull().default(""),
    // asset | liability | equity | revenue | expense
    accountType: text("account_type").notNull(),
    // the heading this account reports under
    parentId: integer("parent_id"),
    // a heading is not postable; only leaf accounts take lines
    isPostable: boolean("is_postable").notNull().default(true),
    // debit or credit — the side a positive balance sits on
    normalBalance: text("normal_balance").notNull().default("debit"),
    // free text so a hotel can use its own cost centre codes
    costCenter: text("cost_center").notNull().default(""),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("uq_gl_accounts_code").on(table.code),
    index("idx_gl_accounts_type").on(table.accountType),
    index("idx_gl_accounts_parent").on(table.parentId),
    index("idx_gl_accounts_active").on(table.isActive),
  ],
);

export const glEntriesTable = pgTable(
  "gl_entries",
  {
    id: serial("id").primaryKey(),
    entryNo: text("entry_no").notNull(),
    entryDate: date("entry_date").notNull(),
    // "2026-12" — the period the entry belongs to, so a closed month is closed
    period: text("period").notNull(),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    // manual | restaurant | procurement | payroll | membership | membership_dues
    sourceType: text("source_type").notNull().default("manual"),
    sourceId: integer("source_id"),
    // draft | posted | reversed
    status: text("status").notNull().default("draft"),
    totalDebit: numeric("total_debit", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    totalCredit: numeric("total_credit", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    // the currency the record was in, and what one unit was worth that day; the
    // totals and the lines are always in the books' own
    currency: text("currency").notNull().default("EGP"),
    exchangeRate: numeric("exchange_rate", { precision: 16, scale: 6 }),
    // who typed it; null on what a module posted, and on older entries
    createdByUserId: integer("created_by_user_id"),
    createdByName: text("created_by_name").notNull().default(""),
    postedBy: text("posted_by").notNull().default(""),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    // the entry that reverses this one, and the one this reverses
    reversedByEntryId: integer("reversed_by_entry_id"),
    reversesEntryId: integer("reverses_entry_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("uq_gl_entries_no").on(table.entryNo),
    index("idx_gl_entries_period").on(table.period),
    index("idx_gl_entries_date").on(table.entryDate),
    index("idx_gl_entries_status").on(table.status),
    index("idx_gl_entries_source").on(table.sourceType, table.sourceId),
  ],
);

export const glLinesTable = pgTable(
  "gl_lines",
  {
    id: serial("id").primaryKey(),
    entryId: integer("entry_id")
      .notNull()
      .references(() => glEntriesTable.id, { onDelete: "cascade" }),
    accountId: integer("account_id")
      .notNull()
      .references(() => glAccountsTable.id, { onDelete: "restrict" }),
    // the account code and name at the time of posting, so a later rename does
    // not rewrite a ledger that has already been posted
    accountCode: text("account_code").notNull().default(""),
    accountNameAr: text("account_name_ar").notNull().default(""),
    costCenter: text("cost_center").notNull().default(""),
    department: text("department").notNull().default(""),
    description: text("description").notNull().default(""),
    debit: numeric("debit", { precision: 14, scale: 2 }).notNull().default("0"),
    credit: numeric("credit", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    // the same line in the entry's currency; null when that is the books' own
    sourceDebit: numeric("source_debit", { precision: 14, scale: 2 }),
    sourceCredit: numeric("source_credit", { precision: 14, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_gl_lines_entry").on(table.entryId),
    index("idx_gl_lines_account").on(table.accountId),
    index("idx_gl_lines_cost_center").on(table.costCenter),
    index("idx_gl_lines_department").on(table.department),
  ],
);

export type GlAccount = typeof glAccountsTable.$inferSelect;
export type GlEntry = typeof glEntriesTable.$inferSelect;
export type GlLine = typeof glLinesTable.$inferSelect;

/**
 * Accounting periods — one row per month a property has closed.
 *
 * A closed month refuses new entries and refuses to post a draft, which is the
 * only way "the books for November are final" means anything. Closing is
 * recorded with who did it and when, and reopening is allowed but visible, so a
 * reopened month never looks like it was never closed.
 */
export const glPeriodsTable = pgTable(
  "gl_periods",
  {
    id: serial("id").primaryKey(),
    period: text("period").notNull(),
    // open | closed
    status: text("status").notNull().default("open"),
    closedBy: text("closed_by").notNull().default(""),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    reopenedBy: text("reopened_by").notNull().default(""),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex("uq_gl_periods_period").on(table.period)],
);

export type GlPeriod = typeof glPeriodsTable.$inferSelect;
