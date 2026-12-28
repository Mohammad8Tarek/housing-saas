import { badInput } from "../utils/error-response.js";
import { BuildingEntry, BuildingEdit } from "../validation/entry-forms.js";
import { Router } from "express";
import {
  withTenant,
  buildingsTable,
  floorsTable,
  roomsTable,
} from "@workspace/db";
import { eq, and, ilike, sql, SQL, asc } from "drizzle-orm";
import {
  CreateBuildingBody,
  UpdateBuildingBody,
  UpdateBuildingParams,
  DeleteBuildingParams,
  UpdateBuildingResponse,
} from "@workspace/api-zod";
import { logActivity } from "../lib/activity-logger.js";
import { getTenantId, su } from "../lib/request-utils.js";
import {
  requirePermission,
  requireAnyPermission,
} from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import { CommonListQuery, IdParams } from "../validation/schemas.js";
import { logger } from "../lib/logger.js";
import { checkBedGrowth, licensingErrorBody } from "../lib/licensing.js";
import { z } from "zod";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

router.get(
  "/buildings",
  requireAnyPermission(
    ["housing", "view"],
    ["accommodation", "view"],
    ["housekeeping", "view"],
    ["reservations", "view"],
    ["maintenance", "view"],
    ["reports", "view"],
  ),
  validate({ query: CommonListQuery }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const conditions: SQL[] = [];
      let page = Math.max(1, parseInt(req.query.page as string) || 1);
      let limit = Math.min(
        1000,
        Math.max(1, parseInt(req.query.limit as string) || 25),
      );
      const search = req.query.search as string;

      if (search) {
        conditions.push(ilike(buildingsTable.name, `%${search}%`));
      }

      const offset = (page - 1) * limit;

      const { data, total } = await withTenant(propertyId, async (tenantDb) => {
        let countQuery = tenantDb
          .select({ count: sql<number>`count(*)` })
          .from(buildingsTable) as any;
        if (conditions.length > 0)
          countQuery = countQuery.where(and(...conditions));
        const countResult = await countQuery;
        const totalCount = Number(countResult[0]?.count ?? 0);

        let baseQuery = tenantDb
          .select({
            id: buildingsTable.id,
            name: buildingsTable.name,
            location: buildingsTable.location,
            status: buildingsTable.status,
            capacity: buildingsTable.capacity,
            createdAt: buildingsTable.createdAt,
            floorsCount: sql<number>`(
              SELECT count(*)::int 
              FROM floors f 
              WHERE f.building_id = buildings.id
            )`,
            roomsCount: sql<number>`(
              SELECT count(*)::int 
              FROM rooms r 
              WHERE r.building_id = buildings.id AND r.is_active = true
            )`,
            totalCapacity: sql<number>`COALESCE((
              SELECT sum(r.capacity)::int 
              FROM rooms r 
              WHERE r.building_id = buildings.id AND r.is_active = true
            ), 0)`,
            currentOccupancy: sql<number>`COALESCE((
              SELECT count(a.id)::int 
              FROM assignments a
              JOIN rooms r ON r.id = a.room_id
              WHERE r.building_id = buildings.id AND a.status = 'ACTIVE' AND r.is_active = true
            ), 0)`,
          })
          .from(buildingsTable) as any;

        if (conditions.length > 0) {
          baseQuery = baseQuery.where(and(...conditions));
        }

        const rows = await baseQuery
          .orderBy(asc(buildingsTable.name), asc(buildingsTable.id))
          .limit(limit)
          .offset(offset);
        return { data: rows, total: totalCount };
      });

      res.json({
        data: data.map((b: any) => ({
          ...b,
          propertyId,
          floorsCount: Number(b.floorsCount || 0),
          roomsCount: Number(b.roomsCount || 0),
          totalCapacity: Number(b.totalCapacity || 0),
          currentOccupancy: Number(b.currentOccupancy || 0),
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
          hasNextPage: page < Math.ceil(total / limit),
          hasPrevPage: page > 1,
        },
      });
    } catch (err: any) {
      logger.error({ err }, "[buildings/list] Error");
      res
        .status(500)
        .json({ error: err.message || "Failed to fetch buildings" });
    }
  },
);

const BulkFloor = z.object({
  floorNumber: z.union([z.string(), z.number()]),
  roomsCount: z.number().int().min(0).max(200),
  roomStartNumber: z.number().int(),
  roomType: z.string().min(1),
  roomCapacity: z.number().int().min(1),
  genderPolicy: z.string().nullable().optional(),
});

const BulkBuildingEntry = z.object({
  name: z.string().min(1),
  location: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  capacity: z.number().int().min(0).nullable().optional(),
  floors: z.array(BulkFloor).min(1).max(50),
});

/**
 * A building, its floors and its rooms, in one transaction.
 *
 * The screen used to post these one at a time, so a bed-cap refusal halfway
 * through left a building and a floor standing with a handful of rooms, and
 * pressing again created a second copy. Either the whole batch lands or none
 * of it does: the bed check runs before the first insert, and a failure after
 * it rolls the building back with everything else.
 */
router.post(
  "/buildings/bulk",
  requirePermission("housing", "create"),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const parsed = BulkBuildingEntry.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }
      const input = parsed.data;
      const totalRooms = input.floors.reduce((n, f) => n + f.roomsCount, 0);
      const totalBeds = input.floors.reduce(
        (n, f) => n + f.roomsCount * f.roomCapacity,
        0,
      );
      if (totalRooms === 0) {
        res.status(400).json({
          error: "أضف غرفة واحدة على الأقل",
          errorEn: "Add at least one room",
        });
        return;
      }

      // Every bed is capped per property: check the whole batch once, before
      // anything is written.
      const licenseCheck = await checkBedGrowth(propertyId, totalBeds);
      if (!licenseCheck.ok) {
        res
          .status(403)
          .json(licensingErrorBody(licenseCheck.state, licenseCheck.decision));
        return;
      }

      const created = await withTenant(propertyId, async (tenantDb) => {
        const existing = await tenantDb
          .select({ id: buildingsTable.id })
          .from(buildingsTable)
          .where(ilike(buildingsTable.name, input.name.trim()));
        if (existing.length > 0) {
          return { duplicate: true as const };
        }

        const [building] = await tenantDb
          .insert(buildingsTable)
          .values({
            name: input.name.trim(),
            location: input.location ?? "",
            status: input.status ?? "active",
            capacity: input.capacity ?? totalBeds,
          } as any)
          .returning();

        let rooms = 0;
        for (const floor of input.floors) {
          const [floorRow] = await tenantDb
            .insert(floorsTable)
            .values({
              buildingId: building.id,
              floorNumber: String(floor.floorNumber),
            } as any)
            .returning();

          const rows = Array.from({ length: floor.roomsCount }).map((_, i) => ({
            buildingId: building.id,
            floorId: floorRow.id,
            roomNumber: String(floor.roomStartNumber + i),
            roomType: floor.roomType,
            capacity: floor.roomCapacity,
            gender: floor.genderPolicy || null,
            status: "available",
          }));
          if (rows.length > 0) {
            await tenantDb.insert(roomsTable).values(rows as any);
            rooms += rows.length;
          }
        }
        return { building, rooms };
      });

      if ("duplicate" in created) {
        res.status(409).json({
          error: `Building "${input.name}" already exists in this property`,
          errorEn: `Building "${input.name}" already exists in this property`,
          code: "BUILDING_DUPLICATE",
        });
        return;
      }

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `إضافة مبنى جديد: ${created.building.name} (${created.rooms} غرفة)`,
        actionType: "CREATE",
        module: "housing",
        entityType: "building",
        entityId: created.building.id,
      });

      res.status(201).json({
        ...created.building,
        propertyId,
        roomsCreated: created.rooms,
      });
    } catch (err: any) {
      logger.error({ err }, "[buildings/bulk-create] Error");
      res.status(500).json({
        error: "تعذّر إنشاء المبنى، ولم يُحفظ أي جزء منه",
        errorEn: "The building could not be created; nothing was saved",
      });
    }
  },
);

router.post(
  "/buildings",
  requirePermission("housing", "create"),
  validate({ body: BuildingEntry }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const parsed = CreateBuildingBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }

      // ── Prevent duplicate building name in same property ────────────────
      const existingBuilding = await withTenant(
        propertyId,
        async (tenantDb) => {
          return await tenantDb
            .select({ id: buildingsTable.id })
            .from(buildingsTable)
            .where(ilike(buildingsTable.name, parsed.data.name.trim()));
        },
      );
      if (existingBuilding.length > 0) {
        res.status(409).json({
          error: `Building "${parsed.data.name}" already exists in this property`,
          code: "BUILDING_DUPLICATE",
        });
        return;
      }

      const [building] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .insert(buildingsTable)
          .values(parsed.data as any)
          .returning();
      });

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `إضافة مبنى جديد: ${building.name}`,
        actionType: "CREATE",
        module: "housing",
        entityType: "building",
        entityId: building.id,
      });
      res.status(201).json({ ...building, propertyId });
    } catch (err: any) {
      logger.error({ err }, "[buildings/create] Error");
      res
        .status(500)
        .json({ error: err.message || "Failed to create building" });
    }
  },
);

router.patch(
  "/buildings/:id",
  requirePermission("housing", "edit"),
  validate({ params: IdParams, body: BuildingEdit }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const params = UpdateBuildingParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      const parsed = UpdateBuildingBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }

      // ── Prevent duplicate building name on update ─────────────────────────
      if (parsed.data.name) {
        const existingBuilding = await withTenant(
          propertyId,
          async (tenantDb) => {
            return await tenantDb
              .select({ id: buildingsTable.id })
              .from(buildingsTable)
              .where(ilike(buildingsTable.name, parsed.data.name!.trim()));
          },
        );
        const conflict = existingBuilding.find((b) => b.id !== params.data.id);
        if (conflict) {
          res.status(409).json({
            error: `Building "${parsed.data.name}" already exists in this property`,
            code: "BUILDING_DUPLICATE",
          });
          return;
        }
      }

      const [updated] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .update(buildingsTable)
          .set(parsed.data as any)
          .where(eq(buildingsTable.id, params.data.id))
          .returning();
      });

      if (!updated) {
        res.status(404).json({ error: "Building not found" });
        return;
      }

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `تعديل مبنى: ${updated.name}`,
        actionType: "UPDATE",
        module: "housing",
        entityType: "building",
        entityId: updated.id,
      });
      res.json(UpdateBuildingResponse.parse({ ...updated, propertyId }));
    } catch (err: any) {
      logger.error({ err }, "[buildings/update] Error");
      res
        .status(500)
        .json({ error: err.message || "Failed to update building" });
    }
  },
);

router.delete(
  "/buildings/:id",
  requirePermission("housing", "delete"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const params = DeleteBuildingParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [b] = await tenantDb
          .select()
          .from(buildingsTable)
          .where(eq(buildingsTable.id, params.data.id));
        if (!b) return { notFound: true };

        // Check if any room in this building has active assignments
        const activeOccupants = await tenantDb.execute(sql`
          SELECT count(*)::int as count 
          FROM assignments a
          JOIN rooms r ON r.id = a.room_id
          WHERE r.building_id = ${params.data.id} AND a.status = 'ACTIVE'
        `);
        const count = Number((activeOccupants.rows?.[0] as any)?.count ?? 0);
        if (count > 0) {
          return { hasActiveResidents: true, count, building: b };
        }

        // Check if any room in this building has active hostings
        const activeGuests = await tenantDb.execute(sql`
          SELECT count(*)::int as count 
          FROM hostings h
          JOIN rooms r ON r.id = h.room_id
          WHERE r.building_id = ${params.data.id} AND h.status = 'ACTIVE'
        `);
        const guestCount = Number((activeGuests.rows?.[0] as any)?.count ?? 0);
        if (guestCount > 0) {
          return { hasActiveGuests: true, count: guestCount, building: b };
        }

        await tenantDb
          .delete(buildingsTable)
          .where(eq(buildingsTable.id, params.data.id));
        return { success: true, building: b };
      });

      if (result.notFound) {
        res.status(404).json({ error: "Building not found" });
        return;
      }

      if (result.hasActiveResidents) {
        res.status(400).json({
          error: `لا يمكن حذف المبنى لوجود ${result.count} ساكن مسكن به حالياً. يرجى نقل أو إخلاء السكان أولاً.`,
          code: "BUILDING_HAS_ACTIVE_RESIDENTS",
        });
        return;
      }

      if (result.hasActiveGuests) {
        res.status(400).json({
          error: `لا يمكن حذف المبنى لوجود ${result.count} استضافة أو زائر مسكن به حالياً. يرجى إنهاء الاستضافات أولاً.`,
          code: "BUILDING_HAS_ACTIVE_GUESTS",
        });
        return;
      }

      if (result.building) {
        const s = su(req);
        await logActivity({
          req,
          propertyId,
          username: s.username,
          userId: s.userId,
          userRole: s.userRole,
          action: `حذف مبنى: ${result.building.name}`,
          actionType: "DELETE",
          module: "housing",
          entityType: "building",
          entityId: result.building.id,
          severity: "warning",
        });
      }
      res.sendStatus(204);
    } catch (err: any) {
      logger.error({ err }, "[buildings/delete] Error");
      res
        .status(500)
        .json({ error: err.message || "Failed to delete building" });
    }
  },
);

export default router;
