import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  numeric,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { roomsTable } from "./rooms";

export const reservationsTable = pgTable(
  "reservations",
  {
    id: serial("id").primaryKey(),
    roomId: integer("room_id").references(() => roomsTable.id, {
      onDelete: "restrict",
    }),
    roomType: text("room_type"),
    // The plan the stay is sold on. It decides the cancellation policy, and a
    // reservation with no plan keeps today's behaviour: cancel freely.
    ratePlanId: integer("rate_plan_id"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    checkInDate: text("check_in_date").notNull(),
    checkOutDate: text("check_out_date"),
    notes: text("notes").notNull().default(""),
    guestIdCardNumber: text("guest_id_card_number").notNull().default(""),
    guestPhone: text("guest_phone").notNull().default(""),
    jobTitle: text("job_title").notNull().default(""),
    department: text("department").notNull().default(""),
    nationality: text("nationality").notNull().default(""),
    gender: text("gender").notNull().default(""),
    profileCode: text("profile_code").notNull().default(""),
    level: text("level").notNull().default(""),
    bedNumber: text("bed_number").notNull().default(""),
    status: text("status").notNull().default("UPCOMING"),
    employmentType: text("employment_type").notNull().default("INTERNAL"),
    companyName: text("company_name").default(""),
    // A cancellation carries a reason and, when the rate plan has a policy,
    // the penalty it posted. The pointer is what lets a mistake be voided
    // instead of argued about.
    cancelledReason: text("cancelled_reason").notNull().default(""),
    penaltyAmount: numeric("penalty_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    penaltyFolioPostingId: integer("penalty_folio_posting_id"),
    // A no-show is its own act: the guest never came, the first night is
    // charged, the rest of the stay is released.
    noShowAt: timestamp("no_show_at", { withTimezone: true }),
    noShowBy: text("no_show_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_reservations_room_id").on(table.roomId),
    index("idx_reservations_status").on(table.status),
    index("idx_reservations_check_in_date").on(table.checkInDate),
  ],
);

export const insertReservationSchema = createInsertSchema(
  reservationsTable,
).omit({ id: true, createdAt: true });
export type InsertReservation = z.infer<typeof insertReservationSchema>;
export type Reservation = typeof reservationsTable.$inferSelect;
