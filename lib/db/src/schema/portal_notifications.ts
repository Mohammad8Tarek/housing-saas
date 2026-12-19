import {
  pgTable,
  text,
  serial,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Portal Notifications — stored per-tenant (inside withTenant schema)
export const portalNotificationsTable = pgTable(
  "portal_notifications",
  {
    id: serial("id").primaryKey(),
    propertyId: integer("property_id").notNull(),
    title: text("title").notNull(),
    titleAr: text("title_ar"),
    message: text("message").notNull(),
    messageAr: text("message_ar"),
    type: text("type").notNull().default("announcement"), // activity | evaluation | document | announcement
    // What this notification is about, when it is about a record: the activity
    // it announces, so the announcement can be withdrawn with it.
    relatedActivityId: integer("related_activity_id"),
    priority: text("priority").notNull().default("medium"), // low | medium | high
    targetAll: boolean("target_all").notNull().default(true),
    department: text("department"), // null = all departments
    createdBy: integer("created_by"), // admin userId
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_portal_notifications_property_id").on(table.propertyId),
    index("idx_portal_notifications_type").on(table.type),
    index("idx_portal_notifications_created_at").on(table.createdAt),
  ],
);

// Read receipts — which profiles read which notification
export const portalNotificationReadsTable = pgTable(
  "portal_notification_reads",
  {
    id: serial("id").primaryKey(),
    notificationId: integer("notification_id").notNull(),
    profileId: integer("profile_id").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("uq_portal_notification_reads").on(
      t.notificationId,
      t.profileId,
    ),
    index("idx_portal_notification_reads_profile_id").on(t.profileId),
  ],
);

// Push Subscriptions — Web Push notification subscriptions
export const pushSubscriptionsTable = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id").notNull(),
    propertyId: integer("property_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dhKey: text("p256dh_key").notNull(),
    authKey: text("auth_key").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_push_subscriptions").on(t.endpoint),
    index("idx_push_subscriptions_profile_id").on(t.profileId),
    index("idx_push_subscriptions_property_id").on(t.propertyId),
  ],
);

// Device Tokens — native FCM registration tokens (Android/iOS Capacitor app)
export const deviceTokensTable = pgTable(
  "device_tokens",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id").notNull(),
    propertyId: integer("property_id").notNull(),
    token: text("token").notNull(),
    platform: text("platform").notNull().default("android"), // android | ios | web
    deviceName: text("device_name"),
    userAgent: text("user_agent"),
    failureCount: integer("failure_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("uq_device_tokens_token").on(t.token),
    index("idx_device_tokens_profile_id").on(t.profileId),
    index("idx_device_tokens_property_id").on(t.propertyId),
  ],
);

export const insertPortalNotificationSchema = createInsertSchema(
  portalNotificationsTable,
).omit({ id: true, createdAt: true });
export type InsertPortalNotification = z.infer<
  typeof insertPortalNotificationSchema
>;
export type PortalNotification = typeof portalNotificationsTable.$inferSelect;
