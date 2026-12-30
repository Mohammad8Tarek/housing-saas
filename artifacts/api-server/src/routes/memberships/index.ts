/**
 * Memberships module — the hotel's own club.
 *
 * Mounted at /api/memberships and property-scoped like the rest of the ERP: the
 * request carries the property id and every query runs inside withTenant(), so
 * tiers, members, subscriptions and cards live in that property's own schema.
 *
 * The chain the screens follow, and the reason each record is reachable from
 * the other rather than living on its own page:
 *   tier -> member (+ family) -> subscription -> card
 * A subscription is what a member actually holds, so renewals chain through
 * renewed_from_id, a freeze stores both dates and extends the end date when it
 * is lifted, and a card is issued against a subscription rather than against
 * the person.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  membershipTiersTable,
  membersTable,
  memberFamilyTable,
  memberSubscriptionsTable,
  membershipCardsTable,
} from "@workspace/db";
import {
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { hotelToday } from "../../lib/business-date.js";
import { getTenantId } from "../../lib/request-utils.js";
import {
  denyPermission,
  mayHere,
  requireAnyPermission,
  requirePermission,
} from "../../middlewares/permissions.js";
import {
  logActivity,
  postingRefusalFields,
} from "../../lib/activity-logger.js";
import {
  given,
  moneyButton,
  overpaidRefusal,
  paymentMethodOf,
} from "../../lib/collections.js";
import { actorOf, money } from "../procurement/shared.js";
import { entriesForSource, postToLedger } from "../../lib/ledger.js";
import { membershipDuesPosting } from "../../lib/ledger-postings.js";
import dataRouter from "./data.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  CreateFamilyMemberBody,
  CreateMemberBody,
  CreateMembershipTierBody,
  CreateSubscriptionBody,
  FamilyMemberParams,
  IssueMemberCardBody,
  MembershipsListQuery,
  UpdateMemberBody,
  UpdateMemberCardBody,
  UpdateMembershipTierBody,
  UpdateSubscriptionBody,
} from "../../validation/schemas.js";

const router: Router = Router();

// Import and export come first: /members/export.csv must not be read as /members/:id.
router.use(dataRouter);

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف الفندق مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

const today = hotelToday;

function addPeriod(start: string, period: string): string {
  const d = new Date(`${start}T00:00:00Z`);
  const months =
    period === "monthly"
      ? 1
      : period === "quarterly"
        ? 3
        : period === "semi_annual"
          ? 6
          : 12;
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function addDays(start: string, days: number): string {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ─── Summary ──────────────────────────────────────────────────────────────

router.get(
  "/summary",
  requirePermission("memberships", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [members] = await tenantDb
          .select({
            active:
              sql<number>`count(*) filter (where ${membersTable.status} = 'active')`.mapWith(
                Number,
              ),
            frozen:
              sql<number>`count(*) filter (where ${membersTable.status} = 'frozen')`.mapWith(
                Number,
              ),
            total: count(),
          })
          .from(membersTable);

        const [subs] = await tenantDb
          .select({
            active:
              sql<number>`count(*) filter (where ${memberSubscriptionsTable.status} = 'active')`.mapWith(
                Number,
              ),
            expiringSoon:
              sql<number>`count(*) filter (where ${memberSubscriptionsTable.status} = 'active' and ${memberSubscriptionsTable.endDate} <= (current_date + interval '30 days'))`.mapWith(
                Number,
              ),
            // Money received is money received: a cancelled subscription that
            // was paid and not refunded still counts here. Only the billed side
            // skips cancelled rows, so the ratio reads against what is owed.
            collected:
              sql<number>`coalesce(sum(${memberSubscriptionsTable.paidAmount}), 0)`.mapWith(
                Number,
              ),
            billed:
              sql<number>`coalesce(sum(${memberSubscriptionsTable.price}) filter (where ${memberSubscriptionsTable.status} <> 'cancelled'), 0)`.mapWith(
                Number,
              ),
          })
          .from(memberSubscriptionsTable);

        const [cards] = await tenantDb
          .select({
            active:
              sql<number>`count(*) filter (where ${membershipCardsTable.status} = 'active')`.mapWith(
                Number,
              ),
            blocked:
              sql<number>`count(*) filter (where ${membershipCardsTable.status} <> 'active')`.mapWith(
                Number,
              ),
          })
          .from(membershipCardsTable);

        const [tiers] = await tenantDb
          .select({
            active:
              sql<number>`count(*) filter (where ${membershipTiersTable.isActive})`.mapWith(
                Number,
              ),
          })
          .from(membershipTiersTable);

        return { members, subscriptions: subs, cards, tiers };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Tiers ────────────────────────────────────────────────────────────────

router.get(
  "/tiers",
  requirePermission("memberships", "view"),
  validate({ query: MembershipsListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(membershipTiersTable)
          .orderBy(membershipTiersTable.sortOrder, membershipTiersTable.code),
      );

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * One tier, opened. A price list row is only half the answer: a tier's page
 * also carries the members who are on it, what each paid, and what is still
 * owed, so "is this tier worth keeping" is a question with numbers behind it.
 */
router.get(
  "/tiers/:id",
  requirePermission("memberships", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const found = await withTenant(propertyId, async (tenantDb) => {
        const [tier] = await tenantDb
          .select()
          .from(membershipTiersTable)
          .where(eq(membershipTiersTable.id, id))
          .limit(1);
        if (!tier) return null;

        const subscriptions = await tenantDb
          .select({
            id: memberSubscriptionsTable.id,
            subscriptionNumber: memberSubscriptionsTable.subscriptionNumber,
            memberId: memberSubscriptionsTable.memberId,
            memberNumber: membersTable.memberNumber,
            memberNameAr: membersTable.fullNameAr,
            memberNameEn: membersTable.fullNameEn,
            startDate: memberSubscriptionsTable.startDate,
            endDate: memberSubscriptionsTable.endDate,
            price: memberSubscriptionsTable.price,
            paidAmount: memberSubscriptionsTable.paidAmount,
            status: memberSubscriptionsTable.status,
            frozenDaysUsed: memberSubscriptionsTable.frozenDaysUsed,
          })
          .from(memberSubscriptionsTable)
          .innerJoin(
            membersTable,
            eq(membersTable.id, memberSubscriptionsTable.memberId),
          )
          .where(eq(memberSubscriptionsTable.tierId, id))
          .orderBy(desc(memberSubscriptionsTable.startDate));

        return { tier, subscriptions };
      });

      if (!found) {
        res.status(404).json({
          success: false,
          message: "الفئة غير موجودة",
          messageEn: "Tier not found",
        });
        return;
      }

      const rows = found.subscriptions;
      // Cancelled rows bill nothing, but cash that was actually received stays
      // received: only the billed side skips them.
      const liveRows = rows.filter((row) => row.status !== "cancelled");
      const collected = rows.reduce(
        (sum, row) => sum + Number(row.paidAmount ?? 0),
        0,
      );
      const billed = liveRows.reduce(
        (sum, row) => sum + Number(row.price ?? 0),
        0,
      );

      res.json({
        success: true,
        data: {
          tier: found.tier,
          subscriptions: rows,
          totals: {
            total: rows.length,
            active: rows.filter((row) => row.status === "active").length,
            frozen: rows.filter((row) => row.status === "frozen").length,
            expired: rows.filter((row) => row.status === "expired").length,
            cancelled: rows.filter((row) => row.status === "cancelled").length,
            billed,
            collected,
            outstanding: billed - collected,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/tiers",
  requirePermission("memberships", "manage_tiers"),
  validate({ body: CreateMembershipTierBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      if (!body.code || !body.nameAr || !body.nameEn) {
        res.status(400).json({
          success: false,
          message: "الكود والاسم بالعربية والاسم بالإنجليزية مطلوبة",
          messageEn: "code, nameAr and nameEn are required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(membershipTiersTable)
          .values({
            code: String(body.code),
            nameAr: String(body.nameAr),
            nameEn: String(body.nameEn),
            descriptionAr: String(body.descriptionAr ?? ""),
            descriptionEn: String(body.descriptionEn ?? ""),
            kind: String(body.kind ?? "individual"),
            price: String(body.price ?? "0"),
            billingPeriod: String(body.billingPeriod ?? "annual"),
            maxFamilyMembers: Number(body.maxFamilyMembers ?? 0),
            includesActivities: Boolean(body.includesActivities ?? false),
            discountPercent: String(body.discountPercent ?? "0"),
            freezeDaysPerYear: Number(body.freezeDaysPerYear ?? 0),
            isActive:
              body.isActive === undefined ? true : Boolean(body.isActive),
            sortOrder: Number(body.sortOrder ?? 0),
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created membership tier ${created.code}`,
        module: "memberships",
        entityType: "membership_tier",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/tiers/:id",
  requirePermission("memberships", "manage_tiers"),
  validate({ params: IdParams, body: UpdateMembershipTierBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const patch: Record<string, unknown> = {};
        if (body.nameAr !== undefined) patch.nameAr = String(body.nameAr);
        if (body.nameEn !== undefined) patch.nameEn = String(body.nameEn);
        if (body.descriptionAr !== undefined)
          patch.descriptionAr = String(body.descriptionAr);
        if (body.descriptionEn !== undefined)
          patch.descriptionEn = String(body.descriptionEn);
        if (body.kind !== undefined) patch.kind = String(body.kind);
        if (body.price !== undefined) patch.price = String(body.price);
        if (body.billingPeriod !== undefined)
          patch.billingPeriod = String(body.billingPeriod);
        if (body.maxFamilyMembers !== undefined)
          patch.maxFamilyMembers = Number(body.maxFamilyMembers);
        if (body.includesActivities !== undefined)
          patch.includesActivities = Boolean(body.includesActivities);
        if (body.discountPercent !== undefined)
          patch.discountPercent = String(body.discountPercent);
        if (body.freezeDaysPerYear !== undefined)
          patch.freezeDaysPerYear = Number(body.freezeDaysPerYear);
        if (body.isActive !== undefined)
          patch.isActive = Boolean(body.isActive);
        if (body.sortOrder !== undefined)
          patch.sortOrder = Number(body.sortOrder);

        const [row] = await tenantDb
          .update(membershipTiersTable)
          .set(patch as never)
          .where(eq(membershipTiersTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "الشريحة غير موجودة",
          messageEn: "tier not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated membership tier ${updated.code}`,
        module: "memberships",
        entityType: "membership_tier",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Members ──────────────────────────────────────────────────────────────

router.get(
  "/members",
  requirePermission("memberships", "view"),
  validate({ query: MembershipsListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const search = String(req.query.search ?? "").trim();
      const status = String(req.query.status ?? "all");
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
      const offset = (page - 1) * limit;

      const expiringWithin = req.query.expiringWithin
        ? Number(req.query.expiringWithin)
        : null;

      const filters: SQL[] = [];
      if (status !== "all") filters.push(eq(membersTable.status, status));
      // The KPI on the register says how many subscriptions end within 30 days;
      // this is the list behind that number, counted the same way the summary
      // counts it: an active subscription whose end date is inside the window.
      if (expiringWithin) {
        filters.push(sql`${membersTable.id} IN (
          SELECT ms.member_id
            FROM member_subscriptions ms
           WHERE ms.status = 'active'
             AND ms.end_date <= (current_date + (${expiringWithin} * interval '1 day'))
        )`);
      }
      if (search) {
        const like = `%${search}%`;
        filters.push(
          or(
            ilike(membersTable.fullNameEn, like),
            ilike(membersTable.fullNameAr, like),
            ilike(membersTable.phone, like),
            ilike(membersTable.memberNumber, like),
          ) as SQL,
        );
      }

      const where = filters.length ? and(...filters) : undefined;
      const { rows, total } = await withTenant(propertyId, async (tenantDb) => {
        const members = await tenantDb
          .select()
          .from(membersTable)
          .where(where)
          .orderBy(desc(membersTable.createdAt), desc(membersTable.id))
          .limit(limit)
          .offset(offset);
        const [counted] = await tenantDb
          .select({ total: count() })
          .from(membersTable)
          .where(where);
        if (members.length === 0)
          return { rows: [], total: Number(counted?.total ?? 0) };

        // the newest subscription per member, so the list can show the tier and
        // the expiry without a second screen
        const subs = await tenantDb
          .select({
            memberId: memberSubscriptionsTable.memberId,
            id: memberSubscriptionsTable.id,
            status: memberSubscriptionsTable.status,
            endDate: memberSubscriptionsTable.endDate,
            price: memberSubscriptionsTable.price,
            paidAmount: memberSubscriptionsTable.paidAmount,
            tierId: memberSubscriptionsTable.tierId,
            tierNameEn: membershipTiersTable.nameEn,
            tierNameAr: membershipTiersTable.nameAr,
          })
          .from(memberSubscriptionsTable)
          .innerJoin(
            membershipTiersTable,
            eq(membershipTiersTable.id, memberSubscriptionsTable.tierId),
          )
          .where(
            inArray(
              memberSubscriptionsTable.memberId,
              members.map((m) => m.id),
            ),
          )
          .orderBy(desc(memberSubscriptionsTable.startDate));

        // Two picks per member: the live subscription, which is the one whose
        // tier and end date the register may print, and the newest of any
        // status, so a cancelled or expired subscription is not mistaken for
        // the member's current one. A cancelled subscription used to print its
        // end date beside an active member.
        const latest = new Map<number, (typeof subs)[number]>();
        const latestAny = new Map<number, (typeof subs)[number]>();
        for (const s of subs) {
          if (!latestAny.has(s.memberId)) latestAny.set(s.memberId, s);
          if (s.status === "active" && !latest.has(s.memberId))
            latest.set(s.memberId, s);
        }

        return {
          rows: members.map((m) => ({
            ...m,
            subscription: latest.get(m.id) ?? null,
            lastSubscription: latestAny.get(m.id) ?? null,
          })),
          total: Number(counted?.total ?? 0),
        };
      });

      res.json({
        success: true,
        data: rows,
        pagination: { total, page, limit },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/members",
  requirePermission("memberships", "create"),
  validate({ body: CreateMemberBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as Record<string, unknown>;
      if (!body.fullNameAr) {
        res.status(400).json({
          success: false,
          message: "الاسم بالعربية مطلوب",
          messageEn: "fullNameAr is required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(membersTable)
          .values({
            fullNameAr: String(body.fullNameAr),
            fullNameEn: String(body.fullNameEn ?? ""),
            memberKind: String(body.memberKind ?? "individual"),
            phone: String(body.phone ?? ""),
            email: String(body.email ?? ""),
            nationalId: String(body.nationalId ?? ""),
            address: String(body.address ?? ""),
            companyName: String(body.companyName ?? ""),
            // An empty join date used to reach the date column as "" and
            // fail there as a bare 500. No date means today, the same default
            // the form starts with.
            joinDate: body.joinDate ? String(body.joinDate) : today(),
            status: String(body.status ?? "active"),
            photoUrl: String(body.photoUrl ?? ""),
            notes: String(body.notes ?? ""),
          })
          .returning();

        const number = `MEM-${new Date().getFullYear()}-${String(row.id).padStart(4, "0")}`;
        const [numbered] = await tenantDb
          .update(membersTable)
          .set({ memberNumber: number })
          .where(eq(membersTable.id, row.id))
          .returning();
        return numbered;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Created member ${created.memberNumber}`,
        module: "memberships",
        entityType: "member",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/members/:id",
  requirePermission("memberships", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [member] = await tenantDb
          .select()
          .from(membersTable)
          .where(eq(membersTable.id, id));
        if (!member) return null;

        const family = await tenantDb
          .select()
          .from(memberFamilyTable)
          .where(eq(memberFamilyTable.memberId, id))
          .orderBy(memberFamilyTable.id);

        const subscriptions = await tenantDb
          .select({
            id: memberSubscriptionsTable.id,
            subscriptionNumber: memberSubscriptionsTable.subscriptionNumber,
            tierId: memberSubscriptionsTable.tierId,
            tierNameEn: membershipTiersTable.nameEn,
            tierNameAr: membershipTiersTable.nameAr,
            startDate: memberSubscriptionsTable.startDate,
            endDate: memberSubscriptionsTable.endDate,
            price: memberSubscriptionsTable.price,
            paidAmount: memberSubscriptionsTable.paidAmount,
            status: memberSubscriptionsTable.status,
            freezeStart: memberSubscriptionsTable.freezeStart,
            freezeEnd: memberSubscriptionsTable.freezeEnd,
            freezeReason: memberSubscriptionsTable.freezeReason,
            frozenDaysUsed: memberSubscriptionsTable.frozenDaysUsed,
            renewedFromId: memberSubscriptionsTable.renewedFromId,
            createdAt: memberSubscriptionsTable.createdAt,
          })
          .from(memberSubscriptionsTable)
          .innerJoin(
            membershipTiersTable,
            eq(membershipTiersTable.id, memberSubscriptionsTable.tierId),
          )
          .where(eq(memberSubscriptionsTable.memberId, id))
          .orderBy(desc(memberSubscriptionsTable.startDate));

        const cards = await tenantDb
          .select()
          .from(membershipCardsTable)
          .where(eq(membershipCardsTable.memberId, id))
          .orderBy(desc(membershipCardsTable.issuedAt));

        return { member, family, subscriptions, cards };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "العضو غير موجود",
          messageEn: "member not found",
        });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/members/:id",
  requirePermission("memberships", "edit"),
  validate({ params: IdParams, body: UpdateMemberBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const patch: Record<string, unknown> = {};
        // The edit dialog sends null for every field left empty. String(null)
        // is the word "null", so clearing a field used to store that word and
        // the member page printed it. An empty field means the empty string.
        const text = (value: unknown) =>
          value === null || value === undefined ? "" : String(value);
        if (body.fullNameAr !== undefined)
          patch.fullNameAr = text(body.fullNameAr);
        if (body.fullNameEn !== undefined)
          patch.fullNameEn = text(body.fullNameEn);
        if (body.memberKind !== undefined)
          patch.memberKind = text(body.memberKind);
        if (body.phone !== undefined) patch.phone = text(body.phone);
        if (body.email !== undefined) patch.email = text(body.email);
        if (body.nationalId !== undefined)
          patch.nationalId = text(body.nationalId);
        if (body.address !== undefined) patch.address = text(body.address);
        if (body.companyName !== undefined)
          patch.companyName = text(body.companyName);
        if (body.status !== undefined) patch.status = text(body.status);
        if (body.notes !== undefined) patch.notes = text(body.notes);

        const [row] = await tenantDb
          .update(membersTable)
          .set(patch as never)
          .where(eq(membersTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "العضو غير موجود",
          messageEn: "member not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated member ${updated.memberNumber}`,
        module: "memberships",
        entityType: "member",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Family members ───────────────────────────────────────────────────────

router.post(
  "/members/:id/family",
  requirePermission("memberships", "edit"),
  validate({ params: IdParams, body: CreateFamilyMemberBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const memberId = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      if (!body.fullNameAr) {
        res.status(400).json({
          success: false,
          message: "الاسم بالعربية مطلوب",
          messageEn: "fullNameAr is required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(memberFamilyTable)
          .values({
            memberId,
            fullNameAr: String(body.fullNameAr),
            fullNameEn: String(body.fullNameEn ?? ""),
            relation: String(body.relation ?? "other"),
            birthDate: body.birthDate ? String(body.birthDate) : null,
            nationalId: String(body.nationalId ?? ""),
            isActive:
              body.isActive === undefined ? true : Boolean(body.isActive),
          })
          .returning();
        return row;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Added family member to member #${memberId}`,
        module: "memberships",
        entityType: "member_family",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/members/:id/family/:familyId",
  requirePermission("memberships", "delete"),
  validate({ params: FamilyMemberParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const familyId = Number(req.params.familyId);
      await withTenant(propertyId, async (tenantDb) => {
        await tenantDb
          .delete(memberFamilyTable)
          .where(eq(memberFamilyTable.id, familyId));
      });

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Subscriptions ────────────────────────────────────────────────────────

router.post(
  "/members/:id/subscriptions",
  requirePermission("memberships", "create"),
  validate({ params: IdParams, body: CreateSubscriptionBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const memberId = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const tierId = Number(body.tierId);
      if (!tierId) {
        res.status(400).json({
          success: false,
          message: "الشريحة مطلوبة",
          messageEn: "tierId is required",
        });
        return;
      }
      if (
        Number(given(body.paidAmount) ?? 0) > 0 &&
        !mayHere(req, "memberships", "collect")
      )
        return denyPermission(res, "memberships", "collect");

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [tier] = await tenantDb
          .select()
          .from(membershipTiersTable)
          .where(eq(membershipTiersTable.id, tierId));
        if (!tier) return null;

        const startDate = String(body.startDate || today());
        const endDate = body.endDate
          ? String(body.endDate)
          : addPeriod(startDate, tier.billingPeriod);

        const price = Number(given(body.price) ?? tier.price);
        const paidAmount = Number(given(body.paidAmount) ?? 0);
        if (paidAmount > price) return { overpaid: price };
        if (endDate < startDate) return { backwards: true as const };

        // Pressing Save twice, or selling a tier the member already holds for
        // these dates, would bill them twice. A renewal names the one it follows.
        await tenantDb
          .select({ id: membersTable.id })
          .from(membersTable)
          .where(eq(membersTable.id, memberId))
          .for("update");
        const [running] = body.renewedFromId
          ? []
          : await tenantDb
              .select({ endDate: memberSubscriptionsTable.endDate })
              .from(memberSubscriptionsTable)
              .where(
                and(
                  eq(memberSubscriptionsTable.memberId, memberId),
                  eq(memberSubscriptionsTable.tierId, tierId),
                  inArray(memberSubscriptionsTable.status, [
                    "active",
                    "frozen",
                  ]),
                  lt(memberSubscriptionsTable.startDate, endDate),
                  gt(memberSubscriptionsTable.endDate, startDate),
                ),
              )
              .limit(1);
        if (running) return { runningUntil: running.endDate };

        const [row] = await tenantDb
          .insert(memberSubscriptionsTable)
          .values({
            memberId,
            tierId,
            startDate,
            endDate,
            price: money(price),
            paidAmount: money(paidAmount),
            status: "active",
            renewedFromId: body.renewedFromId
              ? Number(body.renewedFromId)
              : null,
            notes: String(body.notes ?? ""),
          })
          .returning();

        const number = `SUB-${new Date().getFullYear()}-${String(row.id).padStart(4, "0")}`;
        const [numbered] = await tenantDb
          .update(memberSubscriptionsTable)
          .set({ subscriptionNumber: number })
          .where(eq(memberSubscriptionsTable.id, row.id))
          .returning();

        await tenantDb
          .update(membersTable)
          .set({ status: "active" })
          .where(eq(membersTable.id, memberId));

        // Money actually taken at the desk is revenue the hotel has earned. A
        // subscription started on account (paidAmount 0) posts nothing, because
        // nothing was received.
        let ledger: {
          posted: boolean;
          reason?: string;
          entryNo?: string;
        } | null = null;
        const dues = membershipDuesPosting(
          numbered,
          startDate,
          paymentMethodOf(body),
        );
        if (dues) ledger = await postToLedger(tenantDb, dues);

        return { subscription: numbered, ledger };
      });

      if (!created) {
        res.status(404).json({
          success: false,
          message: "الشريحة غير موجودة",
          messageEn: "tier not found",
        });
        return;
      }
      if ("overpaid" in created) {
        res
          .status(400)
          .json({ success: false, ...overpaidRefusal(created.overpaid!) });
        return;
      }
      if ("runningUntil" in created) {
        res.status(409).json({
          success: false,
          message: `This member already holds this membership until ${created.runningUntil}.`,
          messageAr: `العضو عنده نفس العضوية وسارية لحد ${created.runningUntil}.`,
        });
        return;
      }
      if ("backwards" in created) {
        res.status(400).json({
          success: false,
          message: "the end date is before the start date",
          messageAr: "تاريخ النهاية قبل تاريخ البداية",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Started subscription ${created.subscription.subscriptionNumber} (${paymentMethodOf(body)})`,
        module: "memberships",
        entityType: "member_subscription",
        entityId: created.subscription.id,
        ...postingRefusalFields(created.ledger),
      });

      res.status(201).json({
        success: true,
        data: created.subscription,
        ledger: created.ledger,
      });
    } catch (err) {
      next(err);
    }
  },
);

// ─── One subscription ─────────────────────────────────────────────────────

/**
 * One club subscription, on a page of its own: the member it belongs to, the
 * tier, what it cost and what was actually collected, its freeze history, and
 * the journal entry it posted. The accounting screen links here for a
 * membership entry, so the club's revenue in the books can be followed back to
 * the subscription that earned it.
 */
router.get(
  "/subscriptions/:id",
  requirePermission("memberships", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [subscription] = await tenantDb
          .select()
          .from(memberSubscriptionsTable)
          .where(eq(memberSubscriptionsTable.id, id));
        if (!subscription) return null;

        const [member] = await tenantDb
          .select({
            id: membersTable.id,
            memberNumber: membersTable.memberNumber,
            fullNameAr: membersTable.fullNameAr,
            fullNameEn: membersTable.fullNameEn,
            phone: membersTable.phone,
            status: membersTable.status,
          })
          .from(membersTable)
          .where(eq(membersTable.id, subscription.memberId));

        const [tier] = await tenantDb
          .select({
            id: membershipTiersTable.id,
            code: membershipTiersTable.code,
            nameAr: membershipTiersTable.nameAr,
            nameEn: membershipTiersTable.nameEn,
            billingPeriod: membershipTiersTable.billingPeriod,
            price: membershipTiersTable.price,
          })
          .from(membershipTiersTable)
          .where(eq(membershipTiersTable.id, subscription.tierId));

        // Club subscriptions and sports enrolments both used to post as source
        // "membership", so an old sports row can share this id and would look
        // like this subscription's money. Only the rows that name a membership
        // subscription belong on this page; a sports enrolment has its own
        // page and keeps its own entry.
        const ledger = (
          await entriesForSource(tenantDb, "membership", id)
        ).filter((entry) =>
          /(?:اشتراك عضوية|Membership subscription)/.test(
            entry.descriptionAr || entry.descriptionEn || "",
          ),
        );

        return {
          subscription,
          member: member ?? null,
          tier: tier ?? null,
          ledger,
        };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "Subscription not found",
          messageAr: "الاشتراك غير موجود",
        });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/subscriptions/:id",
  requireAnyPermission(
    ["memberships", "edit"],
    ["memberships", "collect"],
    ["memberships", "refund"],
    ["memberships", "cancel"],
  ),
  validate({ params: IdParams, body: UpdateSubscriptionBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const action = String(body.action ?? "");
      const cancels = action === "cancel" || body.status === "cancelled";
      if (cancels && !mayHere(req, "memberships", "cancel"))
        return denyPermission(res, "memberships", "cancel");
      const edits =
        (action && action !== "cancel") ||
        (body.status && body.status !== "cancelled") ||
        ["price", "endDate", "notes"].some((key) => body[key] !== undefined);
      if (edits && !mayHere(req, "memberships", "edit"))
        return denyPermission(res, "memberships", "edit");

      const saved = await withTenant(propertyId, async (tenantDb) => {
        const [current] = await tenantDb
          .select()
          .from(memberSubscriptionsTable)
          .where(eq(memberSubscriptionsTable.id, id))
          .for("update");
        if (!current) return null;

        const price = Number(given(body.price) ?? current.price);
        const paidAmount = Number(given(body.paidAmount) ?? current.paidAmount);
        // Checked only when the money changes, so an old record that breaks the
        // rule can still be frozen, resumed or cancelled.
        if (
          (given(body.price) !== undefined ||
            given(body.paidAmount) !== undefined) &&
          paidAmount > price
        ) {
          return { overpaid: price };
        }
        const button = moneyButton(paidAmount, current.paidAmount);
        if (button && !mayHere(req, "memberships", button))
          return { denied: button };

        const patch: Record<string, unknown> = {};

        if (action === "freeze") {
          const start = String(body.freezeStart ?? today());
          patch.status = "frozen";
          patch.freezeStart = start;
          patch.freezeEnd = body.freezeEnd ? String(body.freezeEnd) : null;
          patch.freezeReason = String(body.freezeReason ?? "");
          patch.frozenDaysUsed = current.frozenDaysUsed;
        } else if (action === "resume") {
          // the frozen days are added back onto the end date, which is why the
          // freeze stores its own start rather than only flipping a status
          const start = current.freezeStart ?? today();
          const end = String(body.freezeEnd ?? today());
          const days = Math.max(
            0,
            Math.round(
              (new Date(`${end}T00:00:00Z`).getTime() -
                new Date(`${start}T00:00:00Z`).getTime()) /
                86_400_000,
            ),
          );
          patch.status = "active";
          patch.freezeEnd = end;
          patch.frozenDaysUsed = current.frozenDaysUsed + days;
          patch.endDate = addDays(String(current.endDate), days);
        } else if (action === "cancel") {
          patch.status = "cancelled";
        } else if (body.status !== undefined) {
          patch.status = String(body.status);
        }

        if (given(body.paidAmount) !== undefined)
          patch.paidAmount = money(paidAmount);
        if (given(body.price) !== undefined) patch.price = money(price);
        if (body.endDate && action !== "resume")
          patch.endDate = String(body.endDate);
        if (body.notes !== undefined) patch.notes = String(body.notes ?? "");
        if (Object.keys(patch).length === 0)
          return { row: current, ledger: null, collected: 0 };

        const [row] = await tenantDb
          .update(memberSubscriptionsTable)
          .set(patch as never)
          .where(eq(memberSubscriptionsTable.id, id))
          .returning();

        if (row) {
          if (row.status === "cancelled") {
            // Cancelling a subscription ends the subscription, not the person:
            // the member stays on the register, and reads active unless they
            // still hold another live subscription of their own.
            const [other] = await tenantDb
              .select({ id: memberSubscriptionsTable.id })
              .from(memberSubscriptionsTable)
              .where(
                and(
                  eq(memberSubscriptionsTable.memberId, row.memberId),
                  inArray(memberSubscriptionsTable.status, [
                    "active",
                    "frozen",
                  ]),
                ),
              )
              .limit(1);
            if (!other) {
              await tenantDb
                .update(membersTable)
                .set({ status: "active" })
                .where(eq(membersTable.id, row.memberId));
            }
          } else {
            await tenantDb
              .update(membersTable)
              .set({ status: row.status === "frozen" ? "frozen" : "active" })
              .where(eq(membersTable.id, row.memberId));
          }
        }

        // What was collected since the last save is today's money. Lowering the
        // amount hands money back, and that is posted too.
        const collected = Number(row.paidAmount) - Number(current.paidAmount);
        const dues = membershipDuesPosting(
          { ...row, paidAmount: money(collected) },
          today(),
          paymentMethodOf(body),
        );
        const ledger = dues ? await postToLedger(tenantDb, dues) : null;

        return { row, ledger, collected };
      });

      if (!saved) {
        res.status(404).json({
          success: false,
          message: "الاشتراك غير موجود",
          messageEn: "subscription not found",
        });
        return;
      }
      if ("overpaid" in saved) {
        res
          .status(400)
          .json({ success: false, ...overpaidRefusal(saved.overpaid!) });
        return;
      }
      if ("denied" in saved)
        return denyPermission(res, "memberships", saved.denied!);
      const { row: updated, ledger, collected } = saved;

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: collected
          ? `${collected > 0 ? "Collected" : "Refunded"} ${money(Math.abs(collected))} on subscription ${updated.subscriptionNumber} (${paymentMethodOf(body)})`
          : `${action || "Updated"} subscription ${updated.subscriptionNumber}`,
        module: "memberships",
        entityType: "member_subscription",
        entityId: updated.id,
        ...postingRefusalFields(ledger),
      });

      res.json({ success: true, data: updated, ledger });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Cards ────────────────────────────────────────────────────────────────

router.post(
  "/members/:id/cards",
  requirePermission("memberships", "create"),
  validate({ params: IdParams, body: IssueMemberCardBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const memberId = Number(req.params.id);
      const body = req.body as Record<string, unknown>;

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [member] = await tenantDb
          .select()
          .from(membersTable)
          .where(eq(membersTable.id, memberId));
        if (!member) return null;

        const [activeSub] = await tenantDb
          .select()
          .from(memberSubscriptionsTable)
          .where(
            and(
              eq(memberSubscriptionsTable.memberId, memberId),
              eq(memberSubscriptionsTable.status, "active"),
            ),
          )
          .orderBy(desc(memberSubscriptionsTable.startDate));

        const issuedAt = String(body.issuedAt ?? today());
        const expiresAt = String(
          body.expiresAt ?? activeSub?.endDate ?? addDays(issuedAt, 365),
        );

        const [row] = await tenantDb
          .insert(membershipCardsTable)
          .values({
            cardNumber: String(
              body.cardNumber ??
                `C-${memberId}-${Date.now().toString().slice(-6)}`,
            ),
            memberId,
            subscriptionId: activeSub?.id ?? null,
            issuedAt,
            expiresAt,
            status: "active",
            notes: String(body.notes ?? ""),
          })
          .returning();
        return row;
      });

      if (!created) {
        res.status(404).json({
          success: false,
          message: "العضو غير موجود",
          messageEn: "member not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Issued card ${created.cardNumber}`,
        module: "memberships",
        entityType: "membership_card",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/cards/:id",
  requirePermission("memberships", "edit"),
  validate({ params: IdParams, body: UpdateMemberCardBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;

      const updated = await withTenant(propertyId, async (tenantDb) => {
        const patch: Record<string, unknown> = {};
        if (body.status !== undefined) patch.status = String(body.status);
        if (body.notes !== undefined) patch.notes = String(body.notes);
        if (body.expiresAt !== undefined)
          patch.expiresAt = String(body.expiresAt);

        const [row] = await tenantDb
          .update(membershipCardsTable)
          .set(patch as never)
          .where(eq(membershipCardsTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "البطاقة غير موجودة",
          messageEn: "card not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated card ${updated.cardNumber}`,
        module: "memberships",
        entityType: "membership_card",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
