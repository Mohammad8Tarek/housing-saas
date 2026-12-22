import { recordTicketEvents } from "../../lib/maintenance-tickets.js";
import { Router } from "express";
import { withTenant } from "@workspace/db";
import {
  assignmentsTable,
  maintenanceTable,
  workersTable,
  profilesTable,
} from "@workspace/db";
import { eq, and, desc, or, sql, inArray } from "drizzle-orm";
import { portalSession } from "../portal-auth/shared.js";
import { broadcastToProperty } from "../../lib/websocket.js";
import { logActivity } from "../../lib/activity-logger.js";
import { CreateMaintenanceSchema, RateMaintenanceSchema } from "./shared.js";
import { validate } from "../../middlewares/validate.js";
import { CommonListQuery } from "../../validation/schemas.js";
import { zodErrorFields } from "../../utils/error-response.js";

const router: Router = Router();

router.get(
  "/my-maintenance",
  validate({ query: CommonListQuery }),
  async (req, res): Promise<void> => {
    const sess = portalSession(req)!;
    const targetId = req.query.id ? parseInt(String(req.query.id)) : null;

    const requests = await withTenant(sess.propertyId, async (tenantDb) => {
      const [assignment] = await tenantDb
        .select()
        .from(assignmentsTable)
        .where(
          and(
            eq(assignmentsTable.profileId, sess.profileDbId),
            eq(assignmentsTable.status, "ACTIVE"),
          ),
        )
        .limit(1);

      const userFilters = [
        eq(maintenanceTable.reportedBy, sess.fullName),
        eq(maintenanceTable.reportedBy, String(sess.profileDbId)),
        eq(maintenanceTable.assignedTo, sess.profileDbId),
        eq(maintenanceTable.ratedByProfileId, sess.profileDbId),
      ];
      if (sess.profileId) {
        userFilters.push(eq(maintenanceTable.reportedBy, sess.profileId));
      }
      if (assignment?.roomId) {
        // Tickets of the resident's room, but only from their own stay: earlier
        // occupants' tickets (and photos) are not theirs to see.
        const roomFilter = assignment.checkInDate
          ? and(
              eq(maintenanceTable.roomId, assignment.roomId),
              sql`${maintenanceTable.reportedAt} >= ${String(assignment.checkInDate).slice(0, 10)}::date`,
            )!
          : eq(maintenanceTable.roomId, assignment.roomId);
        userFilters.push(roomFilter);
      }

      const conditions = [or(...userFilters)];
      if (targetId && !isNaN(targetId)) {
        conditions.push(eq(maintenanceTable.id, targetId));
      }

      const rows = await tenantDb
        .select()
        .from(maintenanceTable)
        .where(and(...conditions))
        .orderBy(desc(maintenanceTable.id));

      // Resolve technician names for the resident timeline (worker or assigned staff profile)
      const workerIds = Array.from(
        new Set(rows.map((r) => r.workerId).filter((v): v is number => !!v)),
      );
      const assigneeIds = Array.from(
        new Set(rows.map((r) => r.assignedTo).filter((v): v is number => !!v)),
      );
      const [workers, assignees] = await Promise.all([
        workerIds.length
          ? tenantDb
              .select({ id: workersTable.id, name: workersTable.name })
              .from(workersTable)
              .where(inArray(workersTable.id, workerIds))
          : Promise.resolve([] as { id: number; name: string }[]),
        assigneeIds.length
          ? tenantDb
              .select({
                id: profilesTable.id,
                firstName: profilesTable.firstName,
                lastName: profilesTable.lastName,
              })
              .from(profilesTable)
              .where(inArray(profilesTable.id, assigneeIds))
          : Promise.resolve(
              [] as { id: number; firstName: string; lastName: string }[],
            ),
      ]);
      const workerName = new Map(workers.map((w) => [w.id, w.name]));
      const assigneeName = new Map(
        assignees.map((a) => [a.id, `${a.firstName} ${a.lastName}`.trim()]),
      );
      return rows.map((r) => ({
        ...r,
        technicianName:
          (r.workerId && workerName.get(r.workerId)) ||
          (r.assignedTo && assigneeName.get(r.assignedTo)) ||
          null,
      }));
    });

    const iso = (v: Date | string | null | undefined) =>
      v instanceof Date ? v.toISOString() : (v ?? null);

    res.json({
      success: true,
      requests: requests.map((r) => ({
        id: r.id,
        category: r.category,
        problemType: r.problemType,
        description: r.description,
        status: r.status,
        priority: r.priority,
        reportedAt: iso(r.reportedAt),
        startedAt: iso(r.startedAt),
        technicianName: r.technicianName,
        dueDate: r.dueDate ?? null,
        resolvedAt:
          r.resolvedAt instanceof Date
            ? r.resolvedAt.toISOString()
            : (r.resolvedAt ?? null),
        notes: r.notes ?? null,
        assignedTo: r.assignedTo ?? null,
        photoUrl: r.photoUrl ?? null,
        photoUrls:
          (r.photoUrls as string[] | null) ?? (r.photoUrl ? [r.photoUrl] : []),
        rating: r.rating ?? null,
        ratingComment: r.ratingComment ?? null,
        ratedAt:
          r.ratedAt instanceof Date
            ? r.ratedAt.toISOString()
            : (r.ratedAt ?? null),
      })),
    });
  },
);

router.post("/my-maintenance", async (req, res): Promise<void> => {
  const sess = portalSession(req)!;
  const parsed = CreateMaintenanceSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      ...(zodErrorFields(parsed.error, req, "message")[0]?.message ??
        "Invalid input"),
    });
    return;
  }

  const result = await withTenant(sess.propertyId, async (tenantDb) => {
    const [assignment] = await tenantDb
      .select()
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.profileId, sess.profileDbId),
          eq(assignmentsTable.status, "ACTIVE"),
        ),
      )
      .limit(1);

    if (!assignment)
      return {
        error: "لازم تكون مسكّن في غرفة لتقديم طلب",
        errorEn: "You must be assigned to a room to submit a request",
      };

    const [request] = await tenantDb
      .insert(maintenanceTable)
      .values({
        roomId: assignment.roomId,
        category: parsed.data.category,
        problemType: parsed.data.problemType,
        description: parsed.data.description,
        priority: parsed.data.priority,
        status: "open",
        reportedBy: sess.fullName,
        // Keep photoUrl (the legacy single-photo column the admin reads) as the
        // first image, and store the full set in photoUrls.
        photoUrl: parsed.data.photoUrls?.[0] ?? parsed.data.photoUrl ?? null,
        photoUrls:
          parsed.data.photoUrls && parsed.data.photoUrls.length
            ? parsed.data.photoUrls
            : parsed.data.photoUrl
              ? [parsed.data.photoUrl]
              : null,
        source: "portal",
      } as any)
      .returning();

    await recordTicketEvents(
      tenantDb,
      request.id,
      { name: sess.fullName, profileId: sess.profileDbId },
      [{ type: "created", toValue: "open" }],
    );

    return { request };
  });

  if (result.error) {
    res.status(400).json({ success: false, message: result.error });
    return;
  }

  const request = result.request as any;

  broadcastToProperty(sess.propertyId, {
    module: "maintenance",
    action: "created",
    entityId: request.id,
    data: { source: "profile_portal", reportedBy: sess.fullName },
  });
  broadcastToProperty(sess.propertyId, { module: "dashboard", action: "sync" });

  // Log to activity log so admin can see it
  await logActivity({
    req,
    propertyId: sess.propertyId,
    username: sess.fullName,
    userRole: "profile",
    action: `طلب جديد من البوابة (${request.category}) - ${request.problemType}`,
    actionType: "CREATE",
    module: "profile_portal",
    entityType: "maintenance",
    entityId: request.id,
    details: `البلاغ: ${request.description} | الأولوية: ${request.priority}`,
  });

  res.status(201).json({
    success: true,
    message: "Maintenance request submitted successfully",
    request: {
      id: request.id,
      problemType: request.problemType,
      description: request.description,
      status: request.status,
      priority: request.priority,
      reportedAt:
        request.reportedAt instanceof Date
          ? request.reportedAt.toISOString()
          : request.reportedAt,
    },
  });
});

router.post("/rate-maintenance", async (req, res): Promise<void> => {
  const sess = portalSession(req)!;
  const parsed = RateMaintenanceSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      ...(zodErrorFields(parsed.error, req, "message")[0]?.message ??
        "Invalid rating input"),
    });
    return;
  }

  const { maintenanceId, rating, ratingComment } = parsed.data;

  const result = await withTenant(sess.propertyId, async (tenantDb) => {
    // Check if the ticket exists
    const [ticket] = await tenantDb
      .select()
      .from(maintenanceTable)
      .where(eq(maintenanceTable.id, maintenanceId))
      .limit(1);

    if (!ticket) {
      return {
        error: "التذكرة غير موجودة",
        errorEn: "Ticket not found",
        status: 404,
      };
    }

    // Verify ticket status is resolved, closed, completed, or done
    const allowedStatuses = ["resolved", "closed", "completed", "done"];
    if (!allowedStatuses.includes((ticket.status || "").toLowerCase())) {
      return {
        error: "لا يمكن تقييم تذكرة لم تُغلق بعد",
        errorEn: "Cannot rate a ticket that is not yet completed or closed",
        status: 400,
      };
    }

    // Who may rate: the resident who reported it (exact match, not a
    // substring: profile "1" must not match "12"), or the room's current
    // resident for a ticket raised during their stay, or whoever rated it.
    const reporter = String(ticket.reportedBy ?? "").trim();
    const reportedBySelf =
      !!reporter &&
      [sess.fullName, sess.profileId, String(sess.profileDbId)]
        .filter(Boolean)
        .map((v) => String(v).trim())
        .includes(reporter);

    const [assignment] = await tenantDb
      .select({ checkInDate: assignmentsTable.checkInDate })
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.profileId, sess.profileDbId),
          eq(assignmentsTable.roomId, ticket.roomId),
          eq(assignmentsTable.status, "ACTIVE"),
        ),
      )
      .limit(1);
    const reportedAt = ticket.reportedAt ? new Date(ticket.reportedAt) : null;
    const duringCurrentStay =
      !!assignment &&
      (!assignment.checkInDate ||
        !reportedAt ||
        reportedAt.toISOString().slice(0, 10) >=
          String(assignment.checkInDate).slice(0, 10));

    const isAuthorized =
      reportedBySelf ||
      duringCurrentStay ||
      ticket.ratedByProfileId === sess.profileDbId;

    if (!isAuthorized) {
      return {
        error: "لا تملك صلاحية تقييم هذا الطلب",
        errorEn: "You are not authorized to rate this request",
        status: 403,
      };
    }

    const [updated] = await tenantDb
      .update(maintenanceTable)
      .set({
        rating,
        ratingComment: ratingComment || null,
        ratedAt: new Date(),
        ratedByProfileId: sess.profileDbId,
      })
      .where(eq(maintenanceTable.id, maintenanceId))
      .returning();

    return { updated };
  });

  if ("error" in result && result.error) {
    res.status(result.status || 400).json({
      success: false,
      message: result.error,
    });
    return;
  }

  // WebSocket sync for dashboard & maintenance views
  broadcastToProperty(sess.propertyId, {
    module: "maintenance",
    action: "rate",
    data: { maintenanceId, rating, ratingComment },
  });
  broadcastToProperty(sess.propertyId, { module: "dashboard", action: "sync" });

  // Log activity
  await logActivity({
    req,
    propertyId: sess.propertyId,
    username: sess.fullName,
    userRole: "profile",
    action: `تقييم طلب صيانة #${maintenanceId} (${rating} نجوم)`,
    actionType: "UPDATE",
    module: "profile_portal",
    entityType: "maintenance",
    entityId: maintenanceId,
    details: `التقييم: ${rating} نجوم | التعليق: ${ratingComment || "لا يوجد تعليق"}`,
  });

  res.json({
    success: true,
    message: "Rating submitted successfully",
    rating: {
      maintenanceId,
      rating,
      ratingComment,
      ratedAt: result.updated?.ratedAt,
    },
  });
});

export default router;
