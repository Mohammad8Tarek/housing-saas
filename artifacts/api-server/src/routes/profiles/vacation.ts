import { Router } from "express";
import {
  withTenant,
  profilesTable,
  profileVacationsTable,
  assignmentsTable,
  roomsTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { logActivity } from "../../lib/activity-logger.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { getTenantId, su } from "../../lib/request-utils.js";
import { resolveProfileTenant } from "./shared.js";
import {
  assertPropertyAccess,
  propertyScopeOf,
} from "../../lib/request-utils.js";
import { validate } from "../../middlewares/validate.js";
import {
  IdParams,
  VacationStartBody,
  VacationReturnBody,
} from "../../validation/schemas.js";

const router: Router = Router();

router.post(
  "/profiles/:id/vacation",
  requirePermission("profiles", "edit"),
  validate({ params: IdParams }),
  validate({ body: VacationStartBody }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid id", errorAr: "معرّف غير صالح" });
      return;
    }

    const { startDate, endDate, notes } = req.body;
    if (!startDate || !endDate) {
      res.status(400).json({ error: "تاريخ البدء وتاريخ الانتهاء مطلوبان" });
      return;
    }

    const resolved = await resolveProfileTenant(
      id,
      propertyId,
      propertyScopeOf(req),
    );
    if (!resolved) {
      res.status(404).json({ error: "الساكن غير موجود" });
      return;
    }
    propertyId = resolved.propertyId;
    if (!assertPropertyAccess(req, res, propertyId)) return;

    const result = await withTenant(propertyId, async (tenantDb) => {
      const [emp] = await tenantDb
        .select()
        .from(profilesTable)
        .where(eq(profilesTable.id, id));
      if (!emp) return null;

      // 1. Update profile
      const [updated] = await tenantDb
        .update(profilesTable)
        .set({
          status: "VACATION",
          vacationStartDate: startDate,
          vacationEndDate: endDate,
          vacationNotes: notes || "",
        })
        .where(eq(profilesTable.id, id))
        .returning();

      // 2. Insert vacation log
      await tenantDb.insert(profileVacationsTable).values({
        profileId: id,
        startDate,
        endDate,
        notes: notes || "",
        status: "ACTIVE",
      });

      // 3. Find active room assignment. Only flip the room to
      // occupied_vacation when EVERY active occupant is on vacation — a room
      // with roommates still present stays `occupied` (matches manage.ts and
      // the HR-sync lifecycle).
      const [activeAssign] = await tenantDb
        .select({ id: assignmentsTable.id, roomId: assignmentsTable.roomId })
        .from(assignmentsTable)
        .where(
          and(
            eq(assignmentsTable.profileId, id),
            eq(assignmentsTable.status, "ACTIVE"),
          ),
        );

      if (activeAssign?.roomId) {
        const roomAssignments = await tenantDb
          .select({
            profileId: assignmentsTable.profileId,
            status: profilesTable.status,
          })
          .from(assignmentsTable)
          .leftJoin(
            profilesTable,
            eq(assignmentsTable.profileId, profilesTable.id),
          )
          .where(
            and(
              eq(assignmentsTable.roomId, activeAssign.roomId),
              eq(assignmentsTable.status, "ACTIVE"),
            ),
          );

        // This profile was already set to VACATION above; count it as such.
        const allOnVacation = roomAssignments.every((ra) =>
          ra.profileId === id
            ? true
            : String(ra.status || "").toUpperCase() === "VACATION",
        );

        if (allOnVacation) {
          await tenantDb
            .update(roomsTable)
            .set({ status: "occupied_vacation" })
            .where(eq(roomsTable.id, activeAssign.roomId));
        }
      }

      return updated;
    });

    if (!result) {
      res.status(404).json({ error: "الساكن غير موجود" });
      return;
    }

    const s = su(req);
    await logActivity({
      req,
      propertyId,
      username: s.username,
      userId: s.userId,
      userRole: s.userRole,
      action: `تسجيل إجازة للساكن: ${result.firstName} ${result.lastName} (من ${startDate} إلى ${endDate})`,
      actionType: "UPDATE",
      module: "profiles",
      entityType: "profile",
      entityId: result.id,
    });

    res.json({ success: true, profile: result });
  },
);

router.post(
  "/profiles/:id/return-vacation",
  requirePermission("profiles", "edit"),
  validate({ params: IdParams }),
  validate({ body: VacationReturnBody }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    const id = Number(req.params.id);
    if (!id) {
      res.status(400).json({ error: "Invalid id", errorAr: "معرّف غير صالح" });
      return;
    }

    const resolved = await resolveProfileTenant(
      id,
      propertyId,
      propertyScopeOf(req),
    );
    if (!resolved) {
      res.status(404).json({ error: "الساكن غير موجود" });
      return;
    }
    propertyId = resolved.propertyId;
    if (!assertPropertyAccess(req, res, propertyId)) return;

    const returnDate =
      req.body.returnDate || new Date().toISOString().split("T")[0];

    const result = await withTenant(propertyId, async (tenantDb) => {
      const [emp] = await tenantDb
        .select()
        .from(profilesTable)
        .where(eq(profilesTable.id, id));
      if (!emp) return null;

      // 1. Update profile back to ACTIVE
      const [updated] = await tenantDb
        .update(profilesTable)
        .set({
          status: "ACTIVE",
          vacationStartDate: null,
          vacationEndDate: null,
          vacationNotes: "",
        })
        .where(eq(profilesTable.id, id))
        .returning();

      // 2. Complete active vacation in history
      await tenantDb
        .update(profileVacationsTable)
        .set({
          actualReturnDate: returnDate,
          status: "COMPLETED",
        })
        .where(
          and(
            eq(profileVacationsTable.profileId, id),
            eq(profileVacationsTable.status, "ACTIVE"),
          ),
        );

      // 3. Restore the room to `occupied` only if it was parked as
      // `occupied_vacation` — never stomp dirty / out-of-service states.
      const [activeAssign] = await tenantDb
        .select({ id: assignmentsTable.id, roomId: assignmentsTable.roomId })
        .from(assignmentsTable)
        .where(
          and(
            eq(assignmentsTable.profileId, id),
            eq(assignmentsTable.status, "ACTIVE"),
          ),
        );

      if (activeAssign?.roomId) {
        const [room] = await tenantDb
          .select({ id: roomsTable.id, status: roomsTable.status })
          .from(roomsTable)
          .where(eq(roomsTable.id, activeAssign.roomId));
        if (room?.status === "occupied_vacation") {
          await tenantDb
            .update(roomsTable)
            .set({ status: "occupied" })
            .where(eq(roomsTable.id, activeAssign.roomId));
        }
      }

      return updated;
    });

    if (!result) {
      res.status(404).json({ error: "الساكن غير موجود" });
      return;
    }

    const s = su(req);
    await logActivity({
      req,
      propertyId,
      username: s.username,
      userId: s.userId,
      userRole: s.userRole,
      action: `تسجيل عودة الساكن من الإجازة: ${result.firstName} ${result.lastName}`,
      actionType: "UPDATE",
      module: "profiles",
      entityType: "profile",
      entityId: result.id,
    });

    res.json({ success: true, profile: result });
  },
);

export default router;
