import {
  pgTable,
  text,
  serial,
  integer,
  timestamp,
  index,
  uniqueIndex,
  boolean,
  jsonb,
  primaryKey,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { propertiesTable } from "./properties";

export const usersTable = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),

    propertyId: integer("property_id").references(() => propertiesTable.id, {
      onDelete: "set null",
    }),

    username: text("username").notNull().unique(),
    email: text("email"),
    phone: text("phone"),
    department: text("department"),
    jobTitle: text("job_title"),
    nationalId: text("national_id"),
    passwordHash: text("password_hash").notNull(),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    roles: text("roles").array().notNull().default([]),
    permissions: text("permissions").array().notNull().default([]),
    // Explicit deny list: these permissions are removed even when a role or the
    // stored list would grant them (deny wins). Does not affect super/system
    // admins, so a root account can never be locked out.
    deniedPermissions: text("denied_permissions").array().notNull().default([]),
    // Per-permission property scope: maps a "module.action" key to the list of
    // property ids where that permission applies. A key that is absent (or an
    // empty list) is unrestricted — the permission applies in every property
    // the user belongs to. Scopes only narrow access, never widen it, and are
    // ignored for super/system admins.
    permissionScopes: jsonb("permission_scopes")
      .$type<Record<string, number[]>>()
      .notNull()
      .default({}),
    // Linked role template: editing the template updates this user's
    // permissions. Null = permissions managed individually.
    roleTemplateId: integer("role_template_id"),
    status: text("status").notNull().default("active"),

    propertyIds: integer("property_ids").array().notNull().default([]),
    lastPropertyId: integer("last_property_id"),

    // ─── Account Lockout ──────────────────────────────────────────────
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),

    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("uq_users_username").on(table.username),
    index("idx_users_role").on(table.roles),
    index("idx_users_is_active").on(table.status),
    index("idx_users_active_role").on(table.status, table.roles),
  ],
);

export const insertUserSchema = createInsertSchema(usersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const updateUserSchema = insertUserSchema.partial() as any;

export type InsertUser = typeof usersTable.$inferInsert;
export type User = typeof usersTable.$inferSelect;

export const userPasswordResetOtpsTable = pgTable(
  "user_password_reset_otps",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => usersTable.id, { onDelete: "cascade" })
      .notNull(),
    identifier: text("identifier").notNull(),
    otpHash: text("otp_hash").notNull(),
    tokenHash: text("token_hash"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    isVerified: boolean("is_verified").notNull().default(false),
    resendCount: integer("resend_count").notNull().default(0),
    lastResendAt: timestamp("last_resend_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_user_otps_user").on(table.userId),
    index("idx_user_otps_identifier").on(table.identifier),
    index("idx_user_otps_expires").on(table.expiresAt),
  ],
);

export type UserPasswordResetOtp =
  typeof userPasswordResetOtpsTable.$inferSelect;
export type InsertUserPasswordResetOtp =
  typeof userPasswordResetOtpsTable.$inferInsert;

// Role templates: named permission sets. Users linked to a template get its
// permissions, and editing the template updates every linked user.
export const roleTemplatesTable = pgTable("role_templates", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  permissions: text("permissions").array().notNull().default([]),
  isSystem: boolean("is_system").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
export type RoleTemplate = typeof roleTemplatesTable.$inferSelect;

// One row per one-time change to stored permissions, so it is never run again:
// a second run would hand back what an administrator had since taken away.
export const permissionUpgradesTable = pgTable("permission_upgrades", {
  name: text("name").primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// What every user and role template held just before such a change, so it can
// be put back person by person.
export const permissionUpgradeSnapshotsTable = pgTable(
  "permission_upgrade_snapshots",
  {
    upgrade: text("upgrade").notNull(),
    kind: text("kind").notNull(), // user | role_template
    recordId: integer("record_id").notNull(),
    permissions: text("permissions").array(),
    deniedPermissions: text("denied_permissions").array(),
    permissionScopes: jsonb("permission_scopes"),
  },
  (table) => [
    primaryKey({ columns: [table.upgrade, table.kind, table.recordId] }),
  ],
);
