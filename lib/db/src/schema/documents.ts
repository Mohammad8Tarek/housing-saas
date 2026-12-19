import { pgTable, text, serial, timestamp, index } from "drizzle-orm/pg-core";

export const portalDocumentsTable = pgTable(
  "portal_documents",
  {
    id: serial("id").primaryKey(),
    titleAr: text("title_ar").notNull(),
    titleEn: text("title_en"),
    fileName: text("file_name").notNull(),
    fileType: text("file_type").notNull(),
    fileData: text("file_data").notNull(),
    category: text("category").notNull().default("policy"),
    // Who filed it. Nullable because documents uploaded before this column
    // existed have no author on record, and a name invented to fill the gap
    // would be worse than an empty cell.
    uploadedBy: text("uploaded_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_portal_documents_category").on(table.category)],
);
