import { Router } from "express";
import { withTenant, activityRegistrationsTable } from "@workspace/db";
import { profilesTable, activitiesTable } from "@workspace/db";
import { eq, ne, and, desc, sql } from "drizzle-orm";
import { portalSession } from "../portal-auth/shared.js";
import { validate } from "../../middlewares/validate.js";
import {
  ActivityRegistrationBody,
  ActivityCancelBody,
} from "../../validation/schemas.js";
import { logger } from "../../lib/logger.js";

const router: Router = Router();

// ─── Portal Activities ──────────────────────────
router.get("/my-activities", async (req, res): Promise<void> => {
  const sess = portalSession(req);
  if (!sess) {
    res.status(401).json({
      success: false,
      message: "غير مصرح لك بالدخول",
      messageEn: "Unauthorized",
    });
    return;
  }

  const result = await withTenant(sess.propertyId, async (tenantDb) => {
    // Fetch profile's department for targeting filter
    let employeeDept: string | null = null;
    try {
      const [prof] = await tenantDb
        .select({ department: profilesTable.department })
        .from(profilesTable)
        .where(eq(profilesTable.id, sess.profileDbId))
        .limit(1);
      employeeDept = prof?.department ?? null;
    } catch {}

    const allActivities = await tenantDb
      .select()
      .from(activitiesTable)
      .where(
        and(
          eq(activitiesTable.isPublished, true),
          ne(activitiesTable.status, "cancelled"),
        ),
      )
      .orderBy(
        desc(activitiesTable.startDate),
        desc(activitiesTable.createdAt),
      );

    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];

    const activities = allActivities.filter((act) => {
      // Expiry logic: if expiresAt is set and in the past, only skip if start and end dates are also in past
      if (act.expiresAt && new Date(act.expiresAt) < now) {
        const startStr = String(act.startDate);
        const endStr = act.endDate ? String(act.endDate) : startStr;
        if (endStr < todayStr) return false;
      }

      // Target departments filter
      if (
        act.targetDepartments &&
        Array.isArray(act.targetDepartments) &&
        act.targetDepartments.length > 0
      ) {
        if (!employeeDept || !act.targetDepartments.includes(employeeDept)) {
          return false;
        }
      }

      return true;
    });

    let registrations: { activityId: number; status: string }[] = [];
    try {
      const regRows = await tenantDb
        .select()
        .from(activityRegistrationsTable)
        .where(eq(activityRegistrationsTable.profileId, sess.profileDbId));
      registrations = regRows.map((r) => ({
        activityId: r.activityId,
        status: r.status,
      }));
    } catch {
      registrations = [];
    }

    return { activities, registrations };
  });

  const regMap = Object.fromEntries(
    result.registrations.map((r) => [r.activityId, r.status]),
  );

  res.json({
    success: true,
    activities: result.activities.map((a: any) => ({
      ...a,
      startDate: (a.startDate instanceof Date
        ? a.startDate.toISOString()
        : a.startDate) as string,
      endDate: (a.endDate instanceof Date
        ? a.endDate.toISOString()
        : a.endDate) as string,
      createdAt: (a.createdAt instanceof Date
        ? a.createdAt.toISOString()
        : a.createdAt) as string,
      registrationStatus: regMap[a.id] ?? null,
    })),
  });
});

// ─── POST /portal-data/activity-registration ──────────────────
router.post(
  "/activity-registration",
  validate({ body: ActivityRegistrationBody }),
  async (req, res): Promise<void> => {
    const sess = portalSession(req)!;
    if (!sess) {
      res.status(401).json({
        success: false,
        message: "لم يتم تسجيل الدخول",
        messageEn: "Not authenticated",
      });
      return;
    }

    const { activityId, status, badgeNumber } = req.body as {
      activityId: number;
      status: string;
      badgeNumber?: string;
    };
    if (!activityId || !status) {
      res.status(400).json({
        success: false,
        message: "النشاط والحالة مطلوبان",
        messageEn: "activityId and status required",
      });
      return;
    }

    try {
      const notFound = await withTenant(sess.propertyId, async (tenantDb) => {
        const [activity] = await tenantDb
          .select({ id: activitiesTable.id })
          .from(activitiesTable)
          .where(eq(activitiesTable.id, activityId))
          .limit(1);
        if (!activity) return true;

        const [existing] = await tenantDb
          .select()
          .from(activityRegistrationsTable)
          .where(
            sql`profile_id = ${sess.profileDbId} AND activity_id = ${activityId}`,
          )
          .limit(1);

        if (existing) {
          await tenantDb
            .update(activityRegistrationsTable)
            .set({ status, badgeNumber: badgeNumber || existing.badgeNumber })
            .where(sql`id = ${existing.id}`);
        } else {
          await tenantDb.insert(activityRegistrationsTable).values({
            profileId: sess.profileDbId,
            activityId,
            badgeNumber: badgeNumber || null,
            status,
          });
        }
        return false;
      });

      if (notFound) {
        // A resident asking for an activity that is gone is a normal outcome,
        // not a server fault - and it used to surface as a bare 500.
        res.status(404).json({
          success: false,
          message: "هذا النشاط غير متاح",
          messageEn: "This activity is not available",
          messageAr: "هذا النشاط غير متاح",
        });
        return;
      }

      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: "تعذر إتمام التسجيل",
        messageEn: "Registration failed",
      });
    }
  },
);

// ─── DELETE /portal-data/activity-registration ──────────────────
// Profile cancels their own registration
router.delete(
  "/activity-registration",
  validate({ body: ActivityCancelBody }),
  async (req, res): Promise<void> => {
    const sess = portalSession(req)!;
    if (!sess) {
      res.status(401).json({
        success: false,
        message: "لم يتم تسجيل الدخول",
        messageEn: "Not authenticated",
      });
      return;
    }

    const { activityId } = req.body as { activityId: number };
    if (!activityId) {
      res.status(400).json({
        success: false,
        message: "النشاط مطلوب",
        messageEn: "activityId required",
      });
      return;
    }

    try {
      await withTenant(sess.propertyId, async (tenantDb) => {
        await tenantDb
          .delete(activityRegistrationsTable)
          .where(
            sql`profile_id = ${sess.profileDbId} AND activity_id = ${activityId}`,
          );
      });

      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: "تعذر إلغاء التسجيل",
        messageEn: "Failed to cancel registration",
      });
    }
  },
);

// NOTE: Attendance marking is an admin action and lives on the RBAC-gated
// admin router (POST /activities/:id/attendance in routes/activities.ts). It
// was removed from this resident-facing portal router, where it had no
// authorization check and let any authenticated resident alter any
// registration's attendance by id.

export default router;
