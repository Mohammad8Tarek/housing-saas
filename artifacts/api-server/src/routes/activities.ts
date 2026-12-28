import { badInput } from "../utils/error-response.js";
import { isValidDate } from "../lib/rates.js";
import {
  DATES_REVERSED,
  endsBeforeItStarts,
} from "../validation/entry-forms.js";
import { Router } from "express";
import {
  withTenant,
  activitiesTable,
  activityRegistrationsTable,
  profilesTable,
  portalNotificationsTable,
} from "@workspace/db";
import { eq, and, desc, inArray, count } from "drizzle-orm";
import { z } from "zod";
import { broadcastToProperty } from "../lib/websocket.js";
import { requirePermission } from "../middlewares/permissions.js";
import { sanitizeFields } from "../lib/sanitize.js";
import { withTableFallback } from "../lib/with-table-fallback.js";
import { getTenantId } from "../lib/request-utils.js";
import { validate } from "../middlewares/validate.js";
import { IdParams } from "../validation/schemas.js";
import { historyPartsAr, historyPartsEn } from "../lib/history-labels.js";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

const activityDay = z.string().refine((v) => isValidDate(v.slice(0, 10)), {
  message: "The date is not valid",
  messageAr: "التاريخ غير صالح",
  params: { ar: "التاريخ غير صحيح" },
});

const CreateActivitySchema = z.object({
  titleAr: z.string().min(1),
  titleEn: z.string().min(1),
  descriptionAr: z.string().optional(),
  descriptionEn: z.string().optional(),
  category: z.string().optional().default("general"),
  locationAr: z.string().optional(),
  locationEn: z.string().optional(),
  startDate: activityDay,
  endDate: z.union([z.literal(""), activityDay]).optional(),
  startTime: z.string().optional(),
  maxParticipants: z.number().int().min(0).max(100_000).optional(),
  status: z.string().optional().default("planned"),
  expiresAt: z.string().optional(),
  coverImage: z.string().optional(),
  isPublished: z.boolean().optional().default(true),
  targetDepartments: z.array(z.string()).optional().default([]),
});

router.get(
  "/activities",
  requirePermission("activities", "view"),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });

      try {
        const rows = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select()
            .from(activitiesTable)
            .orderBy(desc(activitiesTable.startDate));
        });

        return res.json(
          rows.map((r) => ({
            ...r,
            startDate: String(r.startDate),
            endDate: r.endDate ? String(r.endDate) : null,
            createdAt: String(r.createdAt),
          })),
        );
      } catch (dbErr: any) {
        const errMsg = (
          dbErr?.message ||
          dbErr?.cause?.message ||
          String(dbErr) ||
          ""
        ).toLowerCase();
        if (
          errMsg.includes("does not exist") ||
          errMsg.includes("relation") ||
          errMsg.includes("no table") ||
          errMsg.includes("42p01")
        ) {
          return res.json([]);
        }
        throw dbErr;
      }
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  "/activities",
  requirePermission("activities", "create"),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });

      const parsed = CreateActivitySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(badInput(parsed.error));

      if (endsBeforeItStarts(parsed.data.startDate, parsed.data.endDate)) {
        return res.status(400).json(DATES_REVERSED);
      }
      const sanitized = sanitizeFields(parsed.data, [
        "titleAr",
        "titleEn",
        "descriptionAr",
        "descriptionEn",
        "locationAr",
        "locationEn",
      ]);

      const insertData = { ...sanitized };
      insertData.isPublished = parsed.data.isPublished ?? true;
      if (parsed.data.targetDepartments) {
        insertData.targetDepartments = parsed.data.targetDepartments;
      }
      if (insertData.expiresAt) {
        insertData.expiresAt = new Date(insertData.expiresAt) as any;
      } else {
        delete insertData.expiresAt;
      }

      const result = await withTableFallback(
        async () =>
          withTenant(propertyId, async (tenantDb) => {
            const inserted = await tenantDb
              .insert(activitiesTable)
              .values(insertData as any)
              .returning();

            // إرسال إشعار تلقائي للجميع
            await tenantDb.insert(portalNotificationsTable).values({
              propertyId,
              title: "New Activity",
              titleAr: "فعالية جديدة",
              message: insertData.titleEn
                ? `A new activity has been announced: ${insertData.titleEn}`
                : "A new activity has been announced.",
              messageAr: insertData.titleAr
                ? `تم الإعلان عن فعالية جديدة: ${insertData.titleAr}`
                : "تم الإعلان عن فعالية جديدة.",
              type: "activity",
              priority: "high",
              targetAll: true,
              relatedActivityId: (inserted as any)?.[0]?.id ?? null,
            });

            return inserted;
          }),
        null,
      );

      if (!result) {
        return res.status(503).json({
          success: false,
          message:
            "هذه الميزة غير متاحة بعد / This feature is not available yet",
        });
      }

      const [record] = result;
      broadcastToProperty(propertyId, {
        type: "data_updated",
        module: "activities",
        action: "created",
      });
      broadcastToProperty(propertyId, {
        type: "data_updated",
        module: "notifications",
        action: "created",
      });

      return res.status(201).json({
        ...record,
        startDate: String(record.startDate),
        endDate: record.endDate ? String(record.endDate) : null,
        createdAt: String(record.createdAt),
      });
    } catch (err) {
      return next(err);
    }
  },
);

// PUT /api/activities/:id - Admin: update activity
const UpdateActivitySchema = z.object({
  titleAr: z.string().min(1).optional(),
  titleEn: z.string().min(1).optional(),
  descriptionAr: z.string().optional(),
  descriptionEn: z.string().optional(),
  category: z.string().optional(),
  locationAr: z.string().optional(),
  locationEn: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  startTime: z.string().optional(),
  maxParticipants: z.number().optional(),
  status: z.string().optional(),
  expiresAt: z.string().optional().nullable(),
  coverImage: z.string().optional(),
  isPublished: z.boolean().optional(),
  targetDepartments: z.array(z.string()).optional(),
});

router.put(
  "/activities/:id",
  requirePermission("activities", "edit"),
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      const id = Number(req.params.id);
      if (!propertyId || !id)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق والمعرّف مطلوبان",
          messageEn: "propertyId and id required",
        });

      const parsed = UpdateActivitySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json(badInput(parsed.error));

      if (endsBeforeItStarts(parsed.data.startDate, parsed.data.endDate)) {
        return res.status(400).json(DATES_REVERSED);
      }
      const sanitized = sanitizeFields(parsed.data, [
        "titleAr",
        "titleEn",
        "descriptionAr",
        "descriptionEn",
        "locationAr",
        "locationEn",
      ]);

      const updateData: any = { ...sanitized };
      if (typeof parsed.data.isPublished === "boolean") {
        updateData.isPublished = parsed.data.isPublished;
      }
      if (parsed.data.targetDepartments) {
        updateData.targetDepartments = parsed.data.targetDepartments;
      }
      if (updateData.expiresAt === null) {
        updateData.expiresAt = null;
      } else if (updateData.expiresAt) {
        updateData.expiresAt = new Date(updateData.expiresAt);
      } else {
        delete updateData.expiresAt;
      }

      const [updated] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .update(activitiesTable)
          .set(updateData)
          .where(eq(activitiesTable.id, id))
          .returning();
      });

      if (!updated)
        return res
          .status(404)
          .json({
            success: false,
            message: "Activity not found",
            messageAr: "النشاط غير موجود",
          });

      broadcastToProperty(propertyId, {
        type: "data_updated",
        module: "activities",
        action: "updated",
      });

      return res.json({
        ...updated,
        startDate: String(updated.startDate),
        endDate: updated.endDate ? String(updated.endDate) : null,
        createdAt: String(updated.createdAt),
      });
    } catch (err) {
      return next(err);
    }
  },
);

// GET /api/activities/:id/registrations - Admin: list registrations for an activity
router.get(
  "/activities/:id/registrations",
  requirePermission("activities", "view"),
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      const activityId = Number(req.params.id);
      if (!propertyId || !activityId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق والمعرّف مطلوبان",
          messageEn: "propertyId and id required",
        });

      const result = await withTenant(propertyId, async (tenantDb) => {
        const registrations = await tenantDb
          .select()
          .from(activityRegistrationsTable)
          .where(eq(activityRegistrationsTable.activityId, activityId))
          .orderBy(desc(activityRegistrationsTable.createdAt));

        const profileIds = [...new Set(registrations.map((r) => r.profileId))];
        const profiles =
          profileIds.length > 0
            ? await tenantDb
                .select({
                  id: profilesTable.id,
                  firstName: profilesTable.firstName,
                  lastName: profilesTable.lastName,
                  profileId: profilesTable.profileId,
                  nationalId: profilesTable.nationalId,
                })
                .from(profilesTable)
                .where(inArray(profilesTable.id, profileIds))
            : [];
        const empMap = Object.fromEntries(profiles.map((e) => [e.id, e]));

        return registrations.map((r) => ({
          ...r,
          createdAt:
            r.createdAt instanceof Date
              ? r.createdAt.toISOString()
              : r.createdAt,
          attendedAt:
            r.attendedAt instanceof Date
              ? r.attendedAt.toISOString()
              : r.attendedAt,
          profileName: empMap[r.profileId]
            ? `${empMap[r.profileId].firstName || ""} ${empMap[r.profileId].lastName || ""}`.trim()
            : `Profile #${r.profileId}`,
          profileCode: empMap[r.profileId]?.profileId || null,
          nationalId: empMap[r.profileId]?.nationalId || null,
        }));
      });

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  },
);

router.delete(
  "/activities/:id",
  requirePermission("activities", "delete"),
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });

      const activityId = Number(req.params.id);
      const outcome = await withTenant(propertyId, async (tenantDb) => {
        const [activity] = await tenantDb
          .select({ id: activitiesTable.id })
          .from(activitiesTable)
          .where(eq(activitiesTable.id, activityId));
        if (!activity) return { missing: true as const };

        // Registrations have no foreign key at all, so a delete left them
        // pointing at an activity id that no longer existed - silent rot, and
        // the residents' sign-ups went with it.
        const [registrations] = await tenantDb
          .select({ total: count() })
          .from(activityRegistrationsTable)
          .where(eq(activityRegistrationsTable.activityId, activityId));

        const history = [
          { kind: "registration", n: Number(registrations?.total ?? 0) },
        ].filter((h) => h.n > 0);
        if (history.length > 0) return { missing: false as const, history };

        await tenantDb
          .delete(activitiesTable)
          .where(eq(activitiesTable.id, activityId));
        // The announcement must not outlive the activity it points at: a
        // resident cannot act on something that no longer exists.
        await tenantDb
          .update(portalNotificationsTable)
          .set({ expiresAt: new Date() })
          .where(eq(portalNotificationsTable.relatedActivityId, activityId));
        return { missing: false as const, history: [] };
      });

      if (outcome.missing) {
        return res.status(404).json({
          success: false,
          message: "النشاط غير موجود",
          messageEn: "activity not found",
        });
      }

      if (outcome.history.length > 0) {
        return res.status(409).json({
          success: false,
          message: `this activity has ${historyPartsEn(outcome.history)}; close it instead of deleting it`,
          messageAr: `لا يمكن حذف النشاط لأن له سجلاً: ${historyPartsAr(outcome.history)}. أوقف النشاط بدلاً من حذفه.`,
          used: outcome.history.map(
            (h) => `${h.n} ${h.kind}${h.n === 1 ? "" : "s"}`,
          ),
        });
      }

      broadcastToProperty(propertyId, {
        type: "data_updated",
        module: "activities",
        action: "deleted",
      });

      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  },
);

// POST /activities/:id/attendance — admin marks a registration's attendance.
// RBAC-gated (activities.edit) + tenant-scoped; the registration must belong
// to the activity in the path. Replaces the former unauthenticated portal
// endpoint that let any resident alter any registration by id.
const AttendanceBody = z.object({
  registrationId: z.coerce.number().int().positive(),
  attended: z.boolean(),
});

router.post(
  "/activities/:id/attendance",
  requirePermission("activities", "edit"),
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });

      const parsed = AttendanceBody.safeParse(req.body);
      if (!parsed.success)
        return res
          .status(400)
          .json({
            success: false,
            message: "Invalid input",
            messageAr: "بيانات غير صالحة",
          });

      const activityId = Number(req.params.id);
      const { registrationId, attended } = parsed.data;

      const [updated] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .update(activityRegistrationsTable)
          .set({ attended, attendedAt: attended ? new Date() : null })
          .where(
            and(
              eq(activityRegistrationsTable.id, registrationId),
              eq(activityRegistrationsTable.activityId, activityId),
            ),
          )
          .returning();
      });

      if (!updated)
        return res
          .status(404)
          .json({
            success: false,
            message: "Registration not found",
            messageAr: "التسجيل غير موجود",
          });

      broadcastToProperty(propertyId, {
        type: "data_updated",
        module: "activities",
        action: "updated",
      });

      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  },
);

export default router;
