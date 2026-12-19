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
import { membersTable } from "./memberships";

/**
 * Sports activities — the club's classes, courts and coaching.
 *
 * An activity is the thing the hotel sells ("Aqua aerobics", "Tennis coaching",
 * "Kids football"); a session is when it happens (a weekly slot with a coach and
 * a venue); an enrolment is a person booked into the activity; attendance is
 * marked per session occurrence, not per enrolment, so a member who skips a
 * Tuesday does not lose their place in the class.
 *
 * Members and non-members are priced apart on the activity itself, and a
 * non-member enrolment carries the guest's own name and phone instead of a
 * member id - that is how a hotel sells a pool class to a walk-in without
 * inventing a membership for them.
 *
 * Tables live in the property's tenant schema like everything else.
 */

export const sportActivitiesTable = pgTable(
  "sport_activities",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    // fitness | water | court | kids | wellness | other
    category: text("category").notNull().default("fitness"),
    coachName: text("coach_name").notNull().default(""),
    // the staff profile of the coach, when the coach is one of ours
    coachProfileId: integer("coach_profile_id"),
    venue: text("venue").notNull().default(""),
    capacity: integer("capacity").notNull().default(0),
    durationMinutes: integer("duration_minutes").notNull().default(60),
    memberPrice: numeric("member_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    nonMemberPrice: numeric("non_member_price", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // whether the activity is free for tiers that include activities
    includedInTiers: boolean("included_in_tiers").notNull().default(false),
    // planned | running | paused | ended
    status: text("status").notNull().default("planned"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_sport_activities_code").on(table.code),
    index("idx_sport_activities_status").on(table.status),
    index("idx_sport_activities_category").on(table.category),
  ],
);

export const sportSessionsTable = pgTable(
  "sport_sessions",
  {
    id: serial("id").primaryKey(),
    activityId: integer("activity_id")
      .notNull()
      .references(() => sportActivitiesTable.id, { onDelete: "restrict" }),
    // 0 = Sunday … 6 = Saturday, the way the rest of the app reads a week
    dayOfWeek: integer("day_of_week").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    venue: text("venue").notNull().default(""),
    coachName: text("coach_name").notNull().default(""),
    capacity: integer("capacity").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_sport_sessions_activity").on(table.activityId),
    index("idx_sport_sessions_day").on(table.dayOfWeek),
  ],
);

export const sportEnrollmentsTable = pgTable(
  "sport_enrollments",
  {
    id: serial("id").primaryKey(),
    activityId: integer("activity_id")
      .notNull()
      .references(() => sportActivitiesTable.id, { onDelete: "restrict" }),
    // a member enrolment has member_id; a walk-in has the guest fields instead
    memberId: integer("member_id").references(() => membersTable.id, {
      onDelete: "set null",
    }),
    guestName: text("guest_name").notNull().default(""),
    guestPhone: text("guest_phone").notNull().default(""),
    // member | guest
    participantKind: text("participant_kind").notNull().default("member"),
    // enrolled | cancelled | completed
    status: text("status").notNull().default("enrolled"),
    price: numeric("price", { precision: 12, scale: 2 }).notNull().default("0"),
    paidAmount: numeric("paid_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    enrolledAt: date("enrolled_at").notNull(),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_sport_enrollments_activity").on(table.activityId),
    index("idx_sport_enrollments_member").on(table.memberId),
    index("idx_sport_enrollments_status").on(table.status),
  ],
);

export const sportAttendanceTable = pgTable(
  "sport_attendance",
  {
    id: serial("id").primaryKey(),
    sessionId: integer("session_id")
      .notNull()
      .references(() => sportSessionsTable.id, { onDelete: "restrict" }),
    enrollmentId: integer("enrollment_id")
      .notNull()
      .references(() => sportEnrollmentsTable.id, { onDelete: "cascade" }),
    // the occurrence this row is about, so the same enrolment is marked once
    // per date rather than once per activity
    sessionDate: date("session_date").notNull(),
    // present | absent | late | excused
    status: text("status").notNull().default("present"),
    markedBy: text("marked_by").notNull().default(""),
    markedAt: timestamp("marked_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_sport_attendance_slot").on(
      table.sessionId,
      table.enrollmentId,
      table.sessionDate,
    ),
    index("idx_sport_attendance_date").on(table.sessionDate),
  ],
);

export type SportActivity = typeof sportActivitiesTable.$inferSelect;
export type SportSession = typeof sportSessionsTable.$inferSelect;
export type SportEnrollment = typeof sportEnrollmentsTable.$inferSelect;
export type SportAttendance = typeof sportAttendanceTable.$inferSelect;
