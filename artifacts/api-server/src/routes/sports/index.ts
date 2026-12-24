/**
 * Sports activities module — classes, courts and coaching.
 *
 * Mounted at /api/sports and property-scoped like the rest of the ERP. The
 * shape the screens follow:
 *   activity -> weekly sessions -> enrolments (member or walk-in) -> attendance
 *
 * Prices come from the activity: a member pays member_price, a walk-in pays
 * non_member_price. Capacity is checked at enrolment time against the live
 * enrolment count, so a class cannot be oversold by two receptionists at once
 * more than a single request apart.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  sportActivitiesTable,
  sportSessionsTable,
  sportEnrollmentsTable,
  sportAttendanceTable,
  membersTable,
} from "@workspace/db";
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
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
import { recordMoney } from "../../lib/cash-drawer.js";
import { sportsEnrolmentPosting } from "../../lib/ledger-postings.js";
import dataRouter from "./data.js";
import { validate } from "../../middlewares/validate.js";
import { IdParams } from "../../validation/common.js";
import {
  CreateSportActivityBody,
  CreateSportEnrollmentBody,
  CreateSportSessionBody,
  SaveSportAttendanceBody,
  SportsAttendanceQuery,
  SportsListQuery,
  UpdateSportActivityBody,
  UpdateSportEnrollmentBody,
} from "../../validation/schemas.js";

const router: Router = Router();

// the activity sheet: export, template and two-step import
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

// ─── Summary ──────────────────────────────────────────────────────────────

router.get(
  "/summary",
  requirePermission("sports", "view"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [activities] = await tenantDb
          .select({
            running:
              sql<number>`count(*) filter (where ${sportActivitiesTable.status} = 'running')`.mapWith(
                Number,
              ),
            total: count(),
          })
          .from(sportActivitiesTable);

        const [sessions] = await tenantDb
          .select({ total: count() })
          .from(sportSessionsTable)
          .where(eq(sportSessionsTable.isActive, true));

        const [enrollments] = await tenantDb
          .select({
            active:
              sql<number>`count(*) filter (where ${sportEnrollmentsTable.status} = 'enrolled')`.mapWith(
                Number,
              ),
            collected:
              sql<number>`coalesce(sum(${sportEnrollmentsTable.paidAmount}), 0)`.mapWith(
                Number,
              ),
            booked:
              sql<number>`coalesce(sum(${sportEnrollmentsTable.price}), 0)`.mapWith(
                Number,
              ),
          })
          .from(sportEnrollmentsTable);

        const [attendance] = await tenantDb
          .select({
            todayMarked:
              sql<number>`count(*) filter (where ${sportAttendanceTable.sessionDate} = current_date)`.mapWith(
                Number,
              ),
            todayPresent:
              sql<number>`count(*) filter (where ${sportAttendanceTable.sessionDate} = current_date and ${sportAttendanceTable.status} in ('present','late'))`.mapWith(
                Number,
              ),
          })
          .from(sportAttendanceTable);

        return { activities, sessions, enrollments, attendance };
      });

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Activities ───────────────────────────────────────────────────────────

router.get(
  "/activities",
  requirePermission("sports", "view"),
  validate({ query: SportsListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      // the list screen pages with `page`; without it every activity comes back
      const search = String(req.query.search ?? "").trim();
      const page = req.query.page
        ? Math.max(1, Number(req.query.page) || 1)
        : null;
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 25));

      const { rows, total } = await withTenant(propertyId, async (tenantDb) => {
        let where: SQL | undefined;
        if (search) {
          const like = `%${search}%`;
          where = or(
            ilike(sportActivitiesTable.nameAr, like),
            ilike(sportActivitiesTable.nameEn, like),
            ilike(sportActivitiesTable.code, like),
            ilike(sportActivitiesTable.coachName, like),
          ) as SQL;
        }
        const base = tenantDb
          .select()
          .from(sportActivitiesTable)
          .where(where)
          .orderBy(sportActivitiesTable.nameEn, sportActivitiesTable.id);
        const activities = page
          ? await base.limit(limit).offset((page - 1) * limit)
          : await base;
        const [counted] = page
          ? await tenantDb
              .select({ total: count() })
              .from(sportActivitiesTable)
              .where(where)
          : [{ total: activities.length }];
        if (activities.length === 0)
          return { rows: [], total: Number(counted?.total ?? 0) };
        const ids = activities.map((a) => a.id);

        const counts = await tenantDb
          .select({
            activityId: sportEnrollmentsTable.activityId,
            enrolled:
              sql<number>`count(*) filter (where ${sportEnrollmentsTable.status} = 'enrolled')`.mapWith(
                Number,
              ),
          })
          .from(sportEnrollmentsTable)
          .where(inArray(sportEnrollmentsTable.activityId, ids))
          .groupBy(sportEnrollmentsTable.activityId);

        const sessionCounts = await tenantDb
          .select({
            activityId: sportSessionsTable.activityId,
            sessions: count(),
          })
          .from(sportSessionsTable)
          .where(inArray(sportSessionsTable.activityId, ids))
          .groupBy(sportSessionsTable.activityId);

        const enrolledBy = new Map(
          counts.map((c) => [c.activityId, c.enrolled]),
        );
        const sessionsBy = new Map(
          sessionCounts.map((c) => [c.activityId, Number(c.sessions)]),
        );

        return {
          rows: activities.map((a) => ({
            ...a,
            enrolled: enrolledBy.get(a.id) ?? 0,
            sessions: sessionsBy.get(a.id) ?? 0,
          })),
          total: Number(counted?.total ?? 0),
        };
      });

      res.json({
        success: true,
        data: rows,
        pagination: { total, page: page ?? 1, limit: page ? limit : total },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/activities",
  requirePermission("sports", "create"),
  validate({ body: CreateSportActivityBody }),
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
          .insert(sportActivitiesTable)
          .values({
            code: String(body.code),
            nameAr: String(body.nameAr),
            nameEn: String(body.nameEn),
            descriptionAr: String(body.descriptionAr ?? ""),
            descriptionEn: String(body.descriptionEn ?? ""),
            category: String(body.category ?? "fitness"),
            coachName: String(body.coachName ?? ""),
            venue: String(body.venue ?? ""),
            capacity: Number(body.capacity ?? 0),
            durationMinutes: Number(body.durationMinutes ?? 60),
            memberPrice: String(body.memberPrice ?? "0"),
            nonMemberPrice: String(body.nonMemberPrice ?? "0"),
            includedInTiers: Boolean(body.includedInTiers ?? false),
            status: String(body.status ?? "planned"),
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
        action: `Created activity ${created.code}`,
        module: "sports",
        entityType: "sport_activity",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/activities/:id",
  requirePermission("sports", "edit"),
  validate({ params: IdParams, body: UpdateSportActivityBody }),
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
        if (body.category !== undefined) patch.category = String(body.category);
        if (body.coachName !== undefined)
          patch.coachName = String(body.coachName);
        if (body.venue !== undefined) patch.venue = String(body.venue);
        if (body.capacity !== undefined) patch.capacity = Number(body.capacity);
        if (body.durationMinutes !== undefined)
          patch.durationMinutes = Number(body.durationMinutes);
        if (body.memberPrice !== undefined)
          patch.memberPrice = String(body.memberPrice);
        if (body.nonMemberPrice !== undefined)
          patch.nonMemberPrice = String(body.nonMemberPrice);
        if (body.includedInTiers !== undefined)
          patch.includedInTiers = Boolean(body.includedInTiers);
        if (body.status !== undefined) patch.status = String(body.status);
        if (body.isActive !== undefined)
          patch.isActive = Boolean(body.isActive);

        const [row] = await tenantDb
          .update(sportActivitiesTable)
          .set(patch as never)
          .where(eq(sportActivitiesTable.id, id))
          .returning();
        return row;
      });

      if (!updated) {
        res.status(404).json({
          success: false,
          message: "النشاط غير موجود",
          messageEn: "activity not found",
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Updated activity ${updated.code}`,
        module: "sports",
        entityType: "sport_activity",
        entityId: updated.id,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/activities/:id",
  requirePermission("sports", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [activity] = await tenantDb
          .select()
          .from(sportActivitiesTable)
          .where(eq(sportActivitiesTable.id, id));
        if (!activity) return null;

        const sessions = await tenantDb
          .select()
          .from(sportSessionsTable)
          .where(eq(sportSessionsTable.activityId, id))
          .orderBy(sportSessionsTable.dayOfWeek, sportSessionsTable.startTime);

        const enrollments = await tenantDb
          .select({
            id: sportEnrollmentsTable.id,
            memberId: sportEnrollmentsTable.memberId,
            memberNumber: membersTable.memberNumber,
            memberNameAr: membersTable.fullNameAr,
            memberNameEn: membersTable.fullNameEn,
            guestName: sportEnrollmentsTable.guestName,
            guestPhone: sportEnrollmentsTable.guestPhone,
            participantKind: sportEnrollmentsTable.participantKind,
            status: sportEnrollmentsTable.status,
            price: sportEnrollmentsTable.price,
            paidAmount: sportEnrollmentsTable.paidAmount,
            enrolledAt: sportEnrollmentsTable.enrolledAt,
            notes: sportEnrollmentsTable.notes,
          })
          .from(sportEnrollmentsTable)
          .leftJoin(
            membersTable,
            eq(membersTable.id, sportEnrollmentsTable.memberId),
          )
          .where(eq(sportEnrollmentsTable.activityId, id))
          .orderBy(desc(sportEnrollmentsTable.createdAt));

        return { activity, sessions, enrollments };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "النشاط غير موجود",
          messageEn: "activity not found",
        });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Sessions ─────────────────────────────────────────────────────────────

router.post(
  "/activities/:id/sessions",
  requirePermission("sports", "edit"),
  validate({ params: IdParams, body: CreateSportSessionBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const activityId = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      if (!body.startTime || !body.endTime) {
        res.status(400).json({
          success: false,
          message: "وقت البداية والنهاية مطلوبان",
          messageEn: "startTime and endTime are required",
        });
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const [row] = await tenantDb
          .insert(sportSessionsTable)
          .values({
            activityId,
            dayOfWeek: Number(body.dayOfWeek ?? 0),
            startTime: String(body.startTime),
            endTime: String(body.endTime),
            venue: String(body.venue ?? ""),
            coachName: String(body.coachName ?? ""),
            capacity: Number(body.capacity ?? 0),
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
        action: `Added a session to activity #${activityId}`,
        module: "sports",
        entityType: "sport_session",
        entityId: created.id,
      });

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/sessions/:id",
  requirePermission("sports", "delete"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      // Attendance marks hang off the session with ON DELETE CASCADE, so a
      // plain delete erased who turned up. History is not a side effect of
      // tidying a timetable.
      const result = await withTenant(propertyId, async (tenantDb) => {
        const [marked] = await tenantDb
          .select({ total: sql<number>`count(*)::int` })
          .from(sportAttendanceTable)
          .where(eq(sportAttendanceTable.sessionId, id));
        const n = Number(marked?.total ?? 0);
        if (n > 0) return { blocked: true as const, n };
        await tenantDb
          .delete(sportSessionsTable)
          .where(eq(sportSessionsTable.id, id));
        return { blocked: false as const };
      });

      if (result.blocked) {
        res.status(409).json({
          success: false,
          message: `this session has ${result.n} attendance record${result.n === 1 ? "" : "s"}; keep the session instead of deleting it`,
        });
        return;
      }

      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Enrolments ───────────────────────────────────────────────────────────

router.post(
  "/activities/:id/enrollments",
  requirePermission("sports", "create"),
  validate({ params: IdParams, body: CreateSportEnrollmentBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const activityId = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const participantKind = String(body.participantKind ?? "member");
      const memberId = body.memberId ? Number(body.memberId) : null;

      if (participantKind === "member" && !memberId) {
        res.status(400).json({
          success: false,
          message: "العضو مطلوب عند اختيار عضو",
          messageEn: "memberId is required for a member",
        });
        return;
      }
      if (participantKind === "guest" && !body.guestName) {
        res.status(400).json({
          success: false,
          message: "اسم الضيف مطلوب عند اختيار ضيف",
          messageEn: "guestName is required for a guest",
        });
        return;
      }

      if (
        Number(given(body.paidAmount) ?? 0) > 0 &&
        !mayHere(req, "sports", "collect")
      )
        return denyPermission(res, "sports", "collect");

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [activity] = await tenantDb
          .select()
          .from(sportActivitiesTable)
          .where(eq(sportActivitiesTable.id, activityId))
          // the last place cannot be sold twice at the same moment
          .for("update");
        if (!activity)
          return {
            error: "النشاط غير موجود",
            errorEn: "activity not found" as const,
          };

        const [live] = await tenantDb
          .select({ enrolled: count() })
          .from(sportEnrollmentsTable)
          .where(
            and(
              eq(sportEnrollmentsTable.activityId, activityId),
              eq(sportEnrollmentsTable.status, "enrolled"),
            ),
          );

        if (
          activity.capacity > 0 &&
          Number(live?.enrolled ?? 0) >= activity.capacity
        ) {
          return {
            error: "النشاط مكتمل العدد",
            errorEn: "activity is full" as const,
          };
        }

        const price = Number(
          given(body.price) ??
            (participantKind === "member"
              ? activity.memberPrice
              : activity.nonMemberPrice),
        );
        const paidAmount = Number(given(body.paidAmount) ?? 0);
        if (paidAmount > price) return { overpaid: price };

        const [row] = await tenantDb
          .insert(sportEnrollmentsTable)
          .values({
            activityId,
            memberId: participantKind === "member" ? memberId : null,
            guestName: String(body.guestName ?? ""),
            guestPhone: String(body.guestPhone ?? ""),
            participantKind,
            status: "enrolled",
            price: money(price),
            paidAmount: money(paidAmount),
            enrolledAt: String(body.enrolledAt || today()),
            notes: String(body.notes ?? ""),
          })
          .returning();

        // An enrolment paid at the desk is sports revenue the hotel has earned;
        // one enrolled on account posts nothing until the money arrives.
        let ledger: { posted: boolean; reason?: string } | null = null;
        const enrolment = sportsEnrolmentPosting(
          row,
          today(),
          paymentMethodOf(body),
        );
        if (enrolment) ledger = await postToLedger(tenantDb, enrolment);
        await recordMoney(tenantDb, actorOf(req), {
          method: paymentMethodOf(body),
          amount: paidAmount,
          source: "sports",
          sourceId: row.id,
          note: row.guestName,
        });

        return { row, ledger };
      });

      if ("overpaid" in result) {
        res
          .status(400)
          .json({ success: false, ...overpaidRefusal(result.overpaid!) });
        return;
      }
      if ("error" in result) {
        res.status(result.error === "activity is full" ? 409 : 404).json({
          success: false,
          message: result.error,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Enrolled a ${participantKind} in activity #${activityId} (${paymentMethodOf(body)})`,
        module: "sports",
        entityType: "sport_enrollment",
        entityId: result.row.id,
        ...postingRefusalFields(result.ledger),
      });

      res
        .status(201)
        .json({ success: true, data: result.row, ledger: result.ledger });
    } catch (err) {
      next(err);
    }
  },
);

// ─── One enrolment ────────────────────────────────────────────────────────

/**
 * One sports enrolment, on a page of its own: who enrolled, in which activity,
 * what it cost and what was collected, and the journal entry it posted. The
 * accounting screen links a sports entry here, so activity revenue in the
 * books can be followed back to the enrolment that earned it.
 */
router.get(
  "/enrollments/:id",
  requirePermission("sports", "view"),
  validate({ params: IdParams }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const id = Number(req.params.id);

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [enrollment] = await tenantDb
          .select()
          .from(sportEnrollmentsTable)
          .where(eq(sportEnrollmentsTable.id, id));
        if (!enrollment) return null;

        const [activity] = await tenantDb
          .select({
            id: sportActivitiesTable.id,
            code: sportActivitiesTable.code,
            nameAr: sportActivitiesTable.nameAr,
            nameEn: sportActivitiesTable.nameEn,
            venue: sportActivitiesTable.venue,
            coachName: sportActivitiesTable.coachName,
            category: sportActivitiesTable.category,
            status: sportActivitiesTable.status,
            memberPrice: sportActivitiesTable.memberPrice,
            nonMemberPrice: sportActivitiesTable.nonMemberPrice,
          })
          .from(sportActivitiesTable)
          .where(eq(sportActivitiesTable.id, enrollment.activityId));

        const member = enrollment.memberId
          ? ((
              await tenantDb
                .select({
                  id: membersTable.id,
                  memberNumber: membersTable.memberNumber,
                  fullNameAr: membersTable.fullNameAr,
                  fullNameEn: membersTable.fullNameEn,
                  phone: membersTable.phone,
                })
                .from(membersTable)
                .where(eq(membersTable.id, enrollment.memberId))
            )[0] ?? null)
          : null;

        const ledger = await entriesForSource(tenantDb, "sports", id);

        return { enrollment, activity: activity ?? null, member, ledger };
      });

      if (!data) {
        res
          .status(404)
          .json({ success: false, message: "Enrolment not found" });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/enrollments/:id",
  requireAnyPermission(
    ["sports", "edit"],
    ["sports", "collect"],
    ["sports", "refund"],
  ),
  validate({ params: IdParams, body: UpdateSportEnrollmentBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;

      if (
        ["status", "price", "notes"].some((key) => body[key] !== undefined) &&
        !mayHere(req, "sports", "edit")
      )
        return denyPermission(res, "sports", "edit");

      const saved = await withTenant(propertyId, async (tenantDb) => {
        const [current] = await tenantDb
          .select()
          .from(sportEnrollmentsTable)
          .where(eq(sportEnrollmentsTable.id, id))
          .for("update");
        if (!current) return null;

        const price = Number(given(body.price) ?? current.price);
        const paidAmount = Number(given(body.paidAmount) ?? current.paidAmount);
        const patch: Record<string, unknown> = {};
        if (body.status) patch.status = String(body.status);
        if (given(body.paidAmount) !== undefined)
          patch.paidAmount = money(paidAmount);
        if (given(body.price) !== undefined) patch.price = money(price);
        if (body.notes !== undefined) patch.notes = String(body.notes ?? "");
        if ((patch.paidAmount || patch.price) && paidAmount > price)
          return { overpaid: price };
        const button = moneyButton(paidAmount, current.paidAmount);
        if (button && !mayHere(req, "sports", button))
          return { denied: button };
        if (Object.keys(patch).length === 0)
          return { row: current, ledger: null, collected: 0 };

        const [row] = await tenantDb
          .update(sportEnrollmentsTable)
          .set(patch as never)
          .where(eq(sportEnrollmentsTable.id, id))
          .returning();

        const collected = Number(row.paidAmount) - Number(current.paidAmount);
        const request = sportsEnrolmentPosting(
          { id, paidAmount: money(collected) },
          today(),
          paymentMethodOf(body),
        );
        const ledger = request ? await postToLedger(tenantDb, request) : null;
        await recordMoney(tenantDb, actorOf(req), {
          method: paymentMethodOf(body),
          amount: collected,
          source: "sports",
          sourceId: id,
          note: row.guestName,
        });
        return { row, ledger, collected };
      });

      if (!saved) {
        res.status(404).json({
          success: false,
          message: "التسجيل غير موجود",
          messageEn: "enrolment not found",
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
        return denyPermission(res, "sports", saved.denied!);
      const { row: updated, ledger, collected } = saved;

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: collected
          ? `${collected > 0 ? "Collected" : "Refunded"} ${money(Math.abs(collected))} on enrolment #${id} (${paymentMethodOf(body)})`
          : `Updated enrolment #${id}`,
        module: "sports",
        entityType: "sport_enrollment",
        entityId: id,
        ...postingRefusalFields(ledger),
      });

      res.json({ success: true, data: updated, ledger });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Attendance ───────────────────────────────────────────────────────────

router.get(
  "/sessions/:id/attendance",
  requirePermission("sports", "view"),
  validate({ params: IdParams, query: SportsAttendanceQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const sessionId = Number(req.params.id);
      const sessionDate = String(req.query.date ?? today());

      const data = await withTenant(propertyId, async (tenantDb) => {
        const [session] = await tenantDb
          .select()
          .from(sportSessionsTable)
          .where(eq(sportSessionsTable.id, sessionId));
        if (!session) return null;

        const roster = await tenantDb
          .select({
            enrollmentId: sportEnrollmentsTable.id,
            memberNumber: membersTable.memberNumber,
            memberNameAr: membersTable.fullNameAr,
            memberNameEn: membersTable.fullNameEn,
            guestName: sportEnrollmentsTable.guestName,
            participantKind: sportEnrollmentsTable.participantKind,
            enrollmentStatus: sportEnrollmentsTable.status,
          })
          .from(sportEnrollmentsTable)
          .leftJoin(
            membersTable,
            eq(membersTable.id, sportEnrollmentsTable.memberId),
          )
          .where(
            and(
              eq(sportEnrollmentsTable.activityId, session.activityId),
              eq(sportEnrollmentsTable.status, "enrolled"),
            ),
          );

        const marks = await tenantDb
          .select()
          .from(sportAttendanceTable)
          .where(
            and(
              eq(sportAttendanceTable.sessionId, sessionId),
              eq(sportAttendanceTable.sessionDate, sessionDate),
            ),
          );

        return { session, sessionDate, roster, marks };
      });

      if (!data) {
        res.status(404).json({
          success: false,
          message: "الجلسة غير موجودة",
          messageEn: "session not found",
        });
        return;
      }

      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/sessions/:id/attendance",
  requirePermission("sports", "assign"),
  validate({ params: IdParams, body: SaveSportAttendanceBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const sessionId = Number(req.params.id);
      const body = req.body as {
        date?: string;
        rows?: { enrollmentId: number; status: string }[];
      };
      const sessionDate = String(body.date ?? today());
      const rows = Array.isArray(body.rows) ? body.rows : [];

      if (rows.length === 0) {
        res.status(400).json({
          success: false,
          message: "السطور مطلوبة",
          messageEn: "rows are required",
        });
        return;
      }

      const marked = await withTenant(propertyId, async (tenantDb) => {
        const actor = actorOf(req).name;
        let saved = 0;
        for (const row of rows) {
          await tenantDb
            .insert(sportAttendanceTable)
            .values({
              sessionId,
              enrollmentId: Number(row.enrollmentId),
              sessionDate,
              status: String(row.status ?? "present"),
              markedBy: actor,
            })
            .onConflictDoUpdate({
              target: [
                sportAttendanceTable.sessionId,
                sportAttendanceTable.enrollmentId,
                sportAttendanceTable.sessionDate,
              ],
              set: { status: String(row.status ?? "present"), markedBy: actor },
            });
          saved++;
        }
        return saved;
      });

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Marked attendance for session #${sessionId} on ${sessionDate} (${marked} rows)`,
        module: "sports",
        entityType: "sport_attendance",
        entityId: sessionId,
      });

      res.json({ success: true, data: { saved: marked } });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Member lookup for the enrol dialog ───────────────────────────────────

router.get(
  "/members-lookup",
  requireAnyPermission(["sports", "view"], ["memberships", "view"]),
  validate({ query: SportsListQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const search = String(req.query.search ?? "").trim();

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            id: membersTable.id,
            memberNumber: membersTable.memberNumber,
            fullNameAr: membersTable.fullNameAr,
            fullNameEn: membersTable.fullNameEn,
            phone: membersTable.phone,
            status: membersTable.status,
          })
          .from(membersTable)
          .where(
            search
              ? sql`(${membersTable.fullNameEn} ILIKE ${"%" + search + "%"} OR ${membersTable.fullNameAr} ILIKE ${"%" + search + "%"} OR ${membersTable.phone} ILIKE ${"%" + search + "%"} OR ${membersTable.memberNumber} ILIKE ${"%" + search + "%"})`
              : undefined,
          )
          .orderBy(membersTable.fullNameEn)
          .limit(50),
      );

      res.json({ success: true, data: rows });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
