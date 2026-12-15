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
 * Memberships module — the hotel's own club.
 *
 * A hotel sells memberships to people who are not staying tonight: residents
 * who use the pool and the gym, families who join for the season, companies
 * that buy a block for their staff. So the shape is hotel-shaped, not
 * gym-shaped: tiers carry a price and a billing period, a member belongs to one
 * tier at a time through a subscription, a subscription can be frozen (a
 * travel month, a medical leave) without losing its end date, and a card is
 * issued against a subscription rather than against the person.
 *
 * Every table lives in the property's own tenant schema like rooms, folios and
 * purchase orders: one property's members are never readable from another.
 *
 * The chain the screens follow:
 *   tier -> member (+ family) -> subscription -> card
 * and every subscription is the thing accounting and the activity register hang
 * off, so a member's page can show their subscriptions, their cards and what
 * they owe without a join through the person again.
 */

export const membershipTiersTable = pgTable(
  "membership_tiers",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    descriptionAr: text("description_ar").notNull().default(""),
    descriptionEn: text("description_en").notNull().default(""),
    // individual | family | corporate — decides whether family members are allowed
    kind: text("kind").notNull().default("individual"),
    price: numeric("price", { precision: 12, scale: 2 }).notNull().default("0"),
    // monthly | quarterly | semi_annual | annual
    billingPeriod: text("billing_period").notNull().default("annual"),
    // how many family members the tier carries; 0 for individual tiers
    maxFamilyMembers: integer("max_family_members").notNull().default(0),
    // activities are priced per tier, so a tier either includes them or does not
    includesActivities: boolean("includes_activities").notNull().default(false),
    // % off restaurant and other outlets, 0 when the tier carries no discount
    discountPercent: numeric("discount_percent", {
      precision: 5,
      scale: 2,
    })
      .notNull()
      .default("0"),
    // how long a member may freeze the subscription, in days; 0 means no freeze
    freezeDaysPerYear: integer("freeze_days_per_year").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_membership_tiers_code").on(table.code),
    index("idx_membership_tiers_active").on(table.isActive),
  ],
);

export const membersTable = pgTable(
  "members",
  {
    id: serial("id").primaryKey(),
    // MEM-2026-0001, filled right after insert so it is nullable + unique.
    memberNumber: text("member_number"),
    fullNameAr: text("full_name_ar").notNull(),
    fullNameEn: text("full_name_en").notNull().default(""),
    // individual | family | corporate
    memberKind: text("member_kind").notNull().default("individual"),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    nationalId: text("national_id").notNull().default(""),
    address: text("address").notNull().default(""),
    // the company name when member_kind is corporate
    companyName: text("company_name").notNull().default(""),
    joinDate: date("join_date").notNull(),
    // active | frozen | expired | cancelled — the person's standing, kept in
    // step with their newest subscription rather than typed by hand
    status: text("status").notNull().default("active"),
    photoUrl: text("photo_url").notNull().default(""),
    notes: text("notes").notNull().default(""),
    // set when the member is also a resident or a staff profile, so the two
    // records can be opened from each other instead of living apart
    residentProfileId: integer("resident_profile_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_members_number").on(table.memberNumber),
    index("idx_members_status").on(table.status),
    index("idx_members_phone").on(table.phone),
    index("idx_members_name").on(table.fullNameEn),
  ],
);

export const memberFamilyTable = pgTable(
  "member_family",
  {
    id: serial("id").primaryKey(),
    memberId: integer("member_id")
      .notNull()
      .references(() => membersTable.id, { onDelete: "cascade" }),
    fullNameAr: text("full_name_ar").notNull(),
    fullNameEn: text("full_name_en").notNull().default(""),
    // spouse | child | parent | other
    relation: text("relation").notNull().default("other"),
    birthDate: date("birth_date"),
    nationalId: text("national_id").notNull().default(""),
    // a family member can be suspended on their own without touching the member
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_member_family_member").on(table.memberId)],
);

export const memberSubscriptionsTable = pgTable(
  "member_subscriptions",
  {
    id: serial("id").primaryKey(),
    // SUB-2026-0001, filled right after insert so it is nullable + unique.
    subscriptionNumber: text("subscription_number"),
    memberId: integer("member_id")
      .notNull()
      .references(() => membersTable.id, { onDelete: "restrict" }),
    tierId: integer("tier_id")
      .notNull()
      .references(() => membershipTiersTable.id, { onDelete: "restrict" }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    price: numeric("price", { precision: 12, scale: 2 }).notNull().default("0"),
    // what was actually collected, so a renewal shows a balance rather than a flag
    paidAmount: numeric("paid_amount", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    // active | frozen | expired | cancelled
    status: text("status").notNull().default("active"),
    // a freeze keeps the original end date and extends it by the frozen days
    // when it is lifted, which is why both dates are stored, not just a flag
    freezeStart: date("freeze_start"),
    freezeEnd: date("freeze_end"),
    freezeReason: text("freeze_reason").notNull().default(""),
    frozenDaysUsed: integer("frozen_days_used").notNull().default(0),
    // the subscription this one renewed, so a member's history is a chain
    renewedFromId: integer("renewed_from_id"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_member_subscriptions_number").on(table.subscriptionNumber),
    index("idx_member_subscriptions_member").on(table.memberId),
    index("idx_member_subscriptions_tier").on(table.tierId),
    index("idx_member_subscriptions_status").on(table.status),
    index("idx_member_subscriptions_end").on(table.endDate),
  ],
);

export const membershipCardsTable = pgTable(
  "membership_cards",
  {
    id: serial("id").primaryKey(),
    cardNumber: text("card_number").notNull(),
    memberId: integer("member_id")
      .notNull()
      .references(() => membersTable.id, { onDelete: "cascade" }),
    subscriptionId: integer("subscription_id").references(
      () => memberSubscriptionsTable.id,
      { onDelete: "set null" },
    ),
    issuedAt: date("issued_at").notNull(),
    expiresAt: date("expires_at").notNull(),
    // active | blocked | lost | replaced
    status: text("status").notNull().default("active"),
    // when a card is lost and re-issued, the old row points at its replacement
    // instead of disappearing, so the gate log keeps a readable trail
    replacedByCardId: integer("replaced_by_card_id"),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_membership_cards_number").on(table.cardNumber),
    index("idx_membership_cards_member").on(table.memberId),
    index("idx_membership_cards_status").on(table.status),
  ],
);

export type MembershipTier = typeof membershipTiersTable.$inferSelect;
export type Member = typeof membersTable.$inferSelect;
export type MemberFamily = typeof memberFamilyTable.$inferSelect;
export type MemberSubscription = typeof memberSubscriptionsTable.$inferSelect;
export type MembershipCard = typeof membershipCardsTable.$inferSelect;
