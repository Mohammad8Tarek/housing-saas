import { badInput } from "../utils/error-response.js";
import { RoomEntry, RoomEdit } from "../validation/entry-forms.js";
import { normalizeGender } from "@workspace/report-rows";
import { Router } from "express";
import {
  pool,
  withTenant,
  roomsTable,
  assignmentsTable,
  profilesTable,
  buildingsTable,
  floorsTable,
  hostingsTable,
  reservationsTable,
} from "@workspace/db";
import { eq, and, or, desc, SQL, sql, ilike } from "drizzle-orm";
import {
  CreateRoomBody,
  UpdateRoomBody,
  GetRoomParams,
  UpdateRoomParams,
  ListRoomsQueryParams,
} from "@workspace/api-zod";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";
import { checkBedGrowth, licensingErrorBody } from "../lib/licensing.js";
import {
  getTenantId,
  su,
  assertPropertyAccess,
  propertyScopeOf,
} from "../lib/request-utils.js";
import {
  requirePermission,
  requireAnyPermission,
} from "../middlewares/permissions.js";
import { broadcastToProperty } from "../lib/websocket.js";
import { syncRoomFeaturesToInventory } from "./room-inventory.js";
import {
  findProfileAcrossAllProperties,
  findRoomAcrossAllProperties,
} from "../lib/cross-property-service.js";
import { buildRoomSearchConditions } from "../lib/search-helper.js";
import { safeSchemaName } from "../lib/pg-ident.js";
import { historyPartsAr, historyPartsEn } from "../lib/history-labels.js";
import { validate } from "../middlewares/validate.js";
import {
  IdParams,
  CommonListQuery,
  RoomFeaturesBody,
  RoomStatusBody,
  BulkIdsBody,
} from "../validation/schemas.js";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

// ─── GET /rooms/:id/bed-status ─────────────────────────────────────────────
router.get(
  "/rooms/:id/bed-status",
  requireAnyPermission(
    ["housing", "view"],
    ["accommodation", "view"],
    ["housekeeping", "view"],
    ["reservations", "view"],
    ["maintenance", "view"],
    ["reports", "view"],
  ),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      const roomId = parseInt(String(req.params.id), 10);
      if (!roomId || isNaN(roomId)) {
        res
          .status(400)
          .json({ error: "معرّف الغرفة غير صالح", errorEn: "Invalid roomId" });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [room] = await tenantDb
          .select()
          .from(roomsTable)
          .where(eq(roomsTable.id, roomId));
        if (!room) return null;

        const activeAssignments = await tenantDb
          .select({
            assignmentId: assignmentsTable.id,
            bedNumber: assignmentsTable.bedNumber,
            profileId: assignmentsTable.profileId,
            firstName: profilesTable.firstName,
            lastName: profilesTable.lastName,
            profileCode: profilesTable.profileId,
            profileStatus: profilesTable.status,
            vacationStartDate: profilesTable.vacationStartDate,
            vacationEndDate: profilesTable.vacationEndDate,
            jobTitle: profilesTable.jobTitle,
            department: profilesTable.department,
          })
          .from(assignmentsTable)
          .leftJoin(
            profilesTable,
            eq(assignmentsTable.profileId, profilesTable.id),
          )
          .where(
            and(
              eq(assignmentsTable.roomId, roomId),
              eq(assignmentsTable.status, "ACTIVE"),
            ),
          );

        const capacity = room.capacity || 1;
        const beds = [];

        for (let b = 1; b <= capacity; b++) {
          const asgn = activeAssignments.find((a) => a.bedNumber === b);
          if (!asgn) {
            beds.push({
              bedNumber: b,
              status: "AVAILABLE",
              occupant: null,
            });
          } else {
            const isOnVacation =
              asgn.profileStatus?.toUpperCase() === "VACATION";
            beds.push({
              bedNumber: b,
              status: isOnVacation ? "VACATION" : "OCCUPIED",
              occupant: {
                assignmentId: asgn.assignmentId,
                profileId: asgn.profileId,
                name: `${asgn.firstName || ""} ${asgn.lastName || ""}`.trim(),
                profileCode: asgn.profileCode,
                status: asgn.profileStatus,
                isOnVacation,
                vacationStartDate: asgn.vacationStartDate,
                vacationEndDate: asgn.vacationEndDate,
                jobTitle: asgn.jobTitle,
                department: asgn.department,
              },
            });
          }
        }

        const isEligible = ![
          "maintenance",
          "out_of_service",
          "out_of_order",
          "oos",
          "ooo",
        ].includes(room.status?.toLowerCase() || "");

        return {
          room: {
            id: room.id,
            roomNumber: room.roomNumber,
            capacity: room.capacity,
            currentOccupancy: room.currentOccupancy,
            status: room.status,
            roomType: room.roomType,
            genderPolicy: room.gender,
            isEligible,
          },
          beds,
        };
      });

      if (!result) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      res.json(result);
    } catch (e: any) {
      res.status(500).json({
        error: "تعذر تحميل حالة الأسرّة",
        errorEn: e.message,
      });
    }
  },
);

router.get(
  "/rooms/by-number",
  requireAnyPermission(
    ["housing", "view"],
    ["accommodation", "view"],
    ["housekeeping", "view"],
    ["reservations", "view"],
    ["maintenance", "view"],
    ["reports", "view"],
  ),
  validate({ query: CommonListQuery }),
  async (req, res) => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const { number } = req.query;
      if (!number || typeof number !== "string") {
        res.status(400).json({
          error: "رقم الغرفة مطلوب في الطلب",
          errorEn: "number query parameter is required",
        });
        return;
      }

      const roomDetails = await withTenant(propertyId, async (tenantDb) => {
        const rows = await tenantDb
          .select({
            id: roomsTable.id,
            roomNumber: roomsTable.roomNumber,
            roomType: roomsTable.roomType,
            building: buildingsTable.name,
            floor: floorsTable.floorNumber,
          })
          .from(roomsTable)
          .leftJoin(
            buildingsTable,
            eq(roomsTable.buildingId, buildingsTable.id),
          )
          .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id))
          .where(eq(roomsTable.roomNumber, number.trim()))
          .limit(1);
        const room = rows[0];
        if (!room) return null;

        const assignmentsList = await tenantDb
          .select({ id: assignmentsTable.id })
          .from(assignmentsTable)
          .where(
            and(
              eq(assignmentsTable.roomId, room.id),
              eq(assignmentsTable.status, "ACTIVE"),
            ),
          )
          .limit(1);

        const hostingsList = await tenantDb
          .select({ id: hostingsTable.id })
          .from(hostingsTable)
          .where(
            and(
              eq(hostingsTable.roomId, room.id),
              eq(hostingsTable.status, "ACTIVE"),
            ),
          )
          .limit(1);

        const reservationsList = await tenantDb
          .select({ id: reservationsTable.id })
          .from(reservationsTable)
          .where(
            and(
              eq(reservationsTable.roomId, room.id),
              eq(reservationsTable.status, "UPCOMING"),
            ),
          )
          .limit(1);

        // Check if there are any pending or approved hosting requests for this room
        const pendingHostingRequests = await pool.query(
          `SELECT id FROM public.hosting_requests 
         WHERE assigned_room_id = $1 
         AND status IN ('in_signing', 'approved', 'pending')
         LIMIT 1`,
          [room.id],
        );

        return {
          ...room,
          isOccupied: assignmentsList.length > 0 || hostingsList.length > 0,
          isReserved: reservationsList.length > 0,
          hasPendingRequest: pendingHostingRequests.rows.length > 0,
        };
      });

      if (!roomDetails) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      res.json(roomDetails);
    } catch (err: any) {
      res.status(500).json({
        error: "تعذر تحميل بيانات الغرفة",
        errorEn: err.message,
      });
    }
  },
);

router.get(
  "/rooms",
  requireAnyPermission(
    ["housing", "view"],
    ["accommodation", "view"],
    ["housekeeping", "view"],
    ["reservations", "view"],
    ["maintenance", "view"],
    ["reports", "view"],
  ),
  validate({ query: CommonListQuery }),
  async (req, res) => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const query = ListRoomsQueryParams.safeParse(req.query);
      const conditions: SQL[] = [];
      let page = Math.max(1, parseInt(req.query.page as string) || 1);
      let limit = Math.min(
        5000,
        Math.max(1, parseInt(req.query.limit as string) || 25),
      );
      const search = req.query.search as string;

      if (search && search.trim()) {
        const searchCond = buildRoomSearchConditions(search, roomsTable);
        if (searchCond) {
          conditions.push(searchCond);
        }
      }

      if (query.success) {
        if (query.data.buildingId)
          conditions.push(eq(roomsTable.buildingId, query.data.buildingId));
        if (query.data.floorId)
          conditions.push(eq(roomsTable.floorId, query.data.floorId));
        if (query.data.status) {
          const st = String(query.data.status).toLowerCase().trim();
          if (st === "room_vacant" || st === "available" || st === "vacant") {
            // Fully vacant only: 0 current occupancy AND available status
            conditions.push(
              and(
                or(
                  eq(roomsTable.status, "available"),
                  eq(roomsTable.status, "vacant"),
                  eq(roomsTable.status, "room_vacant"),
                ),
                eq(roomsTable.currentOccupancy, 0),
              ) as SQL,
            );
          } else if (
            st === "bed_vacant" ||
            st === "vacant_beds" ||
            st === "partially"
          ) {
            // Partially occupied: has free beds AND at least 1 occupant, not OOO/OOS
            conditions.push(
              and(
                sql`${roomsTable.capacity} > ${roomsTable.currentOccupancy}`,
                sql`${roomsTable.currentOccupancy} > 0`,
                sql`LOWER(${roomsTable.status}) NOT IN ('out_of_service', 'out_of_order', 'maintenance', 'ooo', 'oos')`,
              ) as SQL,
            );
          } else if (st === "room_and_bed_vacant" || st === "both") {
            // Room and bed vacant: any available capacity, not OOO/OOS/dirty
            conditions.push(
              and(
                sql`${roomsTable.capacity} > ${roomsTable.currentOccupancy}`,
                sql`LOWER(${roomsTable.status}) NOT IN ('out_of_service', 'out_of_order', 'maintenance', 'ooo', 'oos', 'dirty', 'occupied_dirty')`,
              ) as SQL,
            );
          } else if (st === "occupied") {
            conditions.push(
              or(
                eq(roomsTable.status, "occupied"),
                sql`${roomsTable.currentOccupancy} >= ${roomsTable.capacity}`,
              ) as SQL,
            );
          } else {
            conditions.push(eq(roomsTable.status, query.data.status));
          }
        }
      }

      const offset = (page - 1) * limit;

      const { data, total } = await withTenant(propertyId, async (tenantDb) => {
        let countQuery = tenantDb
          .select({ count: sql<number>`count(*)` })
          .from(roomsTable) as any;
        if (conditions.length > 0)
          countQuery = countQuery.where(and(...conditions));
        const countResult = await countQuery;
        const totalCount = Number(countResult[0]?.count ?? 0);

        let baseQuery = tenantDb
          .select()
          .from(roomsTable)
          .orderBy(
            sql`LENGTH(${roomsTable.roomNumber}), ${roomsTable.roomNumber}, ${roomsTable.id}`,
          )
          .limit(limit)
          .offset(offset) as any;
        if (conditions.length > 0)
          baseQuery = baseQuery.where(and(...conditions));

        const rows = await baseQuery;
        return {
          data: rows.map((room: any) => ({
            ...room,
            genderPolicy: room.gender,
          })),
          total: totalCount,
        };
      });

      res.json({
        data: data.map((r: any) => ({ ...r, propertyId })),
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
      logger.error({ err }, "[rooms/list] Error");
      res
        .status(500)
        .json({ error: "تعذر تحميل الغرف", errorEn: "Failed to fetch rooms" });
    }
  },
);

/* Room History Timeline */
router.get(
  "/rooms/:id/history",
  requirePermission("housing", "view"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      const id = parseInt(req.params.id as string);
      if (isNaN(id)) {
        res
          .status(400)
          .json({ error: "معرّف الغرفة غير صالح", errorEn: "Invalid room id" });
        return;
      }
      let propertyId = getTenantId(req);
      if (!propertyId) {
        propertyId = (await findPropertyByRoomId(id)) || 0;
      }
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;

      const [room] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select()
          .from(roomsTable)
          .where(eq(roomsTable.id, id));
      });

      if (!room) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      const [building] = await withTenant(propertyId, async (tenantDb) => {
        return room.buildingId
          ? await tenantDb
              .select()
              .from(buildingsTable)
              .where(eq(buildingsTable.id, room.buildingId))
          : [null];
      });

      const [floor] = await withTenant(propertyId, async (tenantDb) => {
        return room.floorId
          ? await tenantDb
              .select()
              .from(floorsTable)
              .where(eq(floorsTable.id, room.floorId))
          : [null];
      });

      const assignments = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select({
            id: assignmentsTable.id,
            profileId: assignmentsTable.profileId,
            checkInDate: assignmentsTable.checkInDate,
            checkOutDate: assignmentsTable.checkOutDate,
            status: assignmentsTable.status,
            notes: assignmentsTable.notes,
            empFirst: profilesTable.firstName,
            empLast: profilesTable.lastName,
            empEid: profilesTable.profileId,
            empDept: profilesTable.department,
            empJobTitle: profilesTable.jobTitle,
            empNationality: profilesTable.nationality,
          })
          .from(assignmentsTable)
          .leftJoin(
            profilesTable,
            eq(assignmentsTable.profileId, profilesTable.id),
          )
          .where(eq(assignmentsTable.roomId, id))
          .orderBy(desc(assignmentsTable.checkInDate));
      });

      const history = assignments.map((a) => ({
        id: a.id,
        profileId: a.profileId,
        profileName: `${a.empFirst ?? ""} ${a.empLast ?? ""}`.trim(),
        profileCode: a.empEid,
        department: a.empDept,
        jobTitle: a.empJobTitle,
        nationality: a.empNationality,
        checkInDate:
          (a.checkInDate as unknown) instanceof Date
            ? (a.checkInDate as unknown as Date).toISOString()
            : String(a.checkInDate),
        checkOutDate: a.checkOutDate
          ? (a.checkOutDate as unknown) instanceof Date
            ? (a.checkOutDate as unknown as Date).toISOString()
            : String(a.checkOutDate)
          : null,
        status: a.status,
        notes: a.notes,
      }));

      // Resilient fallback: Enrich any history record whose profile data is missing locally
      for (const item of history) {
        if (!item.profileName && item.profileId) {
          try {
            const found = await findProfileAcrossAllProperties(
              item.profileId,
              propertyScopeOf(req),
            );
            if (found?.profile) {
              item.profileName =
                `${found.profile.firstName ?? ""} ${found.profile.lastName ?? ""}`.trim();
              item.profileCode = found.profile.profileId;
              item.department = found.profile.department;
              item.jobTitle = found.profile.jobTitle;
              item.nationality = found.profile.nationality;
            }
          } catch (lookupErr) {
            // non-fatal
          }
        }
      }

      res.json({
        room: {
          ...room,
          propertyId,
          createdAt:
            room.createdAt instanceof Date
              ? room.createdAt.toISOString()
              : room.createdAt,
          buildingName: (building as any)?.name ?? null,
          floorName: (floor as any)?.name ?? null,
          floorNumber: (floor as any)?.floorNumber ?? null,
        },
        history,
      });
    } catch (err: any) {
      logger.error({ err }, "[rooms/history] Error");
      res.status(500).json({
        error: "تعذر تحميل سجل الغرفة",
        errorEn: "Failed to fetch room history",
      });
    }
  },
);

router.post(
  "/rooms",
  requirePermission("housing", "create"),
  validate({ body: RoomEntry }),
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

      const parsed = CreateRoomBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }

      const [floor] = await withTenant(propertyId, (tenantDb) =>
        tenantDb
          .select({ buildingId: floorsTable.buildingId })
          .from(floorsTable)
          .where(eq(floorsTable.id, parsed.data.floorId)),
      );
      if (!floor || floor.buildingId !== parsed.data.buildingId) {
        res.status(400).json({
          error: "الطابق ده مش تبع المبنى المختار.",
          errorEn: "This floor is not in the chosen building.",
          code: "FLOOR_NOT_IN_BUILDING",
        });
        return;
      }

      // ── Licensing: every bed is capped per property. This room's beds must
      // fit inside the license before anything is written.
      const requestedBeds = Math.max(
        1,
        Number((parsed.data as any).capacity ?? 1) || 1,
      );
      const licenseCheck = await checkBedGrowth(propertyId, requestedBeds);
      if (!licenseCheck.ok) {
        res
          .status(403)
          .json(licensingErrorBody(licenseCheck.state, licenseCheck.decision));
        return;
      }

      const existingRoom = await withTenant(propertyId, async (tenantDb) => {
        const conditions = [
          ilike(roomsTable.roomNumber, parsed.data.roomNumber.trim()),
        ];
        if (parsed.data.buildingId) {
          conditions.push(eq(roomsTable.buildingId, parsed.data.buildingId));
        }
        return await tenantDb
          .select({ id: roomsTable.id })
          .from(roomsTable)
          .where(and(...conditions));
      });
      if (existingRoom.length > 0) {
        res.status(409).json({
          error: `الغرفة ${parsed.data.roomNumber} موجودة بالفعل في هذا المبنى`,
          errorEn: `Room ${parsed.data.roomNumber} already exists in this building`,
          code: "ROOM_DUPLICATE",
        });
        return;
      }

      const {
        view,
        bedType,
        classification,
        separatorDoor,
        size,
        sizeSqm,
        features,
        featuresList,
        notes,
        costCenter,
        department,
      } = req.body;

      const extraData: any = {};
      // Which part of the hotel this room's revenue belongs to. The night audit
      // carries both onto the room charge and the ledger entry, so a room that
      // cannot hold them posts revenue with no cost centre.
      if (costCenter !== undefined)
        extraData.costCenter = String(costCenter ?? "").trim();
      if (department !== undefined)
        extraData.department = String(department ?? "").trim();
      if (view !== undefined) extraData.view = view;
      if (bedType !== undefined) extraData.bedType = bedType;
      if (classification !== undefined)
        extraData.classification = classification;
      if (separatorDoor !== undefined)
        extraData.separatorDoor = Boolean(separatorDoor);
      if (size !== undefined) {
        extraData.size = size;
        const num = parseInt(String(size).replace(/[^0-9]/g, ""));
        if (!isNaN(num)) extraData.sizeSqm = num;
      }
      if (sizeSqm !== undefined) extraData.sizeSqm = Number(sizeSqm);
      if (features !== undefined) extraData.features = features;
      if (featuresList !== undefined) {
        extraData.featuresList = Array.isArray(featuresList)
          ? featuresList
          : String(featuresList)
              .split(/[,;\n]+/)
              .map((s: string) => s.trim())
              .filter(Boolean);
      } else if (features !== undefined) {
        extraData.featuresList = String(features)
          .split(/[,;\n]+/)
          .map((s: string) => s.trim())
          .filter(Boolean);
      }
      if (notes !== undefined) extraData.notes = notes;

      const [room] = await withTenant(propertyId, async (tenantDb) => {
        const { propertyId: _skip, ...roomData } = parsed.data as any;
        return await tenantDb
          .insert(roomsTable)
          .values({ ...roomData, ...extraData, currentOccupancy: 0 })
          .returning();
      });

      if (
        extraData.featuresList &&
        Array.isArray(extraData.featuresList) &&
        extraData.featuresList.length > 0
      ) {
        try {
          await syncRoomFeaturesToInventory(
            propertyId,
            room.id,
            extraData.featuresList,
          );
        } catch (e) {
          logger.error({ err: e }, "[rooms/create] Failed to sync inventory");
        }
      }

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `إضافة غرفة جديدة: رقم ${room.roomNumber}`,
        actionType: "CREATE",
        module: "housing",
        entityType: "room",
        entityId: room.id,
        details: {
          roomNumber: room.roomNumber,
          roomId: room.id,
          capacity: room.capacity,
          roomType: room.roomType,
          buildingId: room.buildingId,
          floorId: room.floorId,
          gender: room.gender,
          status: room.status,
          user: s.username,
          role: s.userRole,
        },
      });
      res.status(201).json({ ...room, genderPolicy: room.gender, propertyId });
    } catch (err: any) {
      logger.error({ err }, "[rooms/create] Error");
      // Check for Postgres Foreign Key constraint violation
      if (err.code === "23503") {
        res.status(400).json({
          error: "المبنى أو الطابق غير موجود",
          errorEn: "Building or floor does not exist.",
        });
        return;
      }
      res.status(500).json({
        error: "تعذر إنشاء الغرفة",
        errorEn: "Failed to create room: " + err.message,
      });
    }
  },
);

router.get(
  "/rooms/:id",
  requireAnyPermission(
    ["housing", "view"],
    ["accommodation", "view"],
    ["housekeeping", "view"],
    ["reservations", "view"],
    ["maintenance", "view"],
    ["reports", "view"],
  ),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const params = GetRoomParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      let room: any = null;
      if (propertyId) {
        const [found] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select()
            .from(roomsTable)
            .where(eq(roomsTable.id, params.data.id));
        });
        if (found) room = found;
      }

      if (!room) {
        const cross = await findRoomAcrossAllProperties(params.data.id);
        if (cross) {
          room = cross.room;
          propertyId = cross.propertyId;
        }
      }

      if (!room || !propertyId) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;
      res.json({ ...room, genderPolicy: room.gender, propertyId });
    } catch (err: any) {
      logger.error({ err }, "[rooms/get] Error");
      res
        .status(500)
        .json({ error: "تعذر تحميل الغرفة", errorEn: "Failed to fetch room" });
    }
  },
);

router.patch(
  "/rooms/:id",
  requireAnyPermission(["housing", "edit"], ["housekeeping", "edit"]),
  validate({ params: IdParams, body: RoomEdit }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);

      const params = UpdateRoomParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: roomsTable.id })
            .from(roomsTable)
            .where(eq(roomsTable.id, params.data.id))
            .limit(1);
        });
        if (!exists) {
          propertyId = (await findPropertyByRoomId(params.data.id)) || 0;
        }
      } else {
        propertyId = (await findPropertyByRoomId(params.data.id)) || 0;
      }

      if (!propertyId) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }
      // Tenant isolation: block writes to a room resolved in a foreign property.
      if (!assertPropertyAccess(req, res, propertyId)) return;

      const bodyToParse = {
        ...req.body,
        capacity:
          req.body.capacity !== undefined && req.body.capacity !== ""
            ? Number(req.body.capacity)
            : undefined,
        gender:
          req.body.gender === "" || req.body.gender === "__none__"
            ? null
            : req.body.gender,
      };

      const parsed = UpdateRoomBody.safeParse(bodyToParse);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }

      const {
        view,
        bedType,
        classification,
        separatorDoor,
        size,
        sizeSqm,
        features,
        featuresList,
        notes,
        buildingId,
        floorId,
        costCenter,
        department,
      } = req.body;

      const [currentRoom] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select()
          .from(roomsTable)
          .where(eq(roomsTable.id, params.data.id));
      });

      if (!currentRoom) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      // ── Do not shrink or re-gender a room below the people living in it ───
      const capacityChanging =
        parsed.data.capacity !== undefined &&
        parsed.data.capacity !== currentRoom.capacity;
      const genderChanging =
        bodyToParse.gender !== undefined &&
        normalizeGender(bodyToParse.gender) !==
          normalizeGender(currentRoom.gender);
      if (capacityChanging || genderChanging) {
        const residents = await withTenant(propertyId, (tenantDb) =>
          tenantDb
            .select({
              bedNumber: assignmentsTable.bedNumber,
              gender: profilesTable.gender,
            })
            .from(assignmentsTable)
            .leftJoin(
              profilesTable,
              eq(assignmentsTable.profileId, profilesTable.id),
            )
            .where(
              and(
                eq(assignmentsTable.roomId, params.data.id),
                eq(assignmentsTable.status, "ACTIVE"),
              ),
            ),
        );
        if (capacityChanging) {
          const newCap = Number(parsed.data.capacity);
          const highestBed = Math.max(
            0,
            ...residents.map((r) => Number(r.bedNumber) || 0),
          );
          if (newCap < residents.length || newCap < highestBed) {
            res.status(409).json({
              error: `لا يمكن تقليل سعة الغرفة إلى ${newCap} وفيها ${residents.length} مقيم (أعلى سرير مشغول ${highestBed}). انقل المقيمين أولاً.`,
              errorEn: `The room cannot go down to ${newCap} beds while ${residents.length} resident(s) live in it (highest bed in use: ${highestBed}). Move them first.`,
              code: "CAPACITY_BELOW_OCCUPANCY",
            });
            return;
          }

          // ── Licensing: raising a room's capacity adds beds to the property.
          const bedsAdded = newCap - Number(currentRoom.capacity);
          if (bedsAdded > 0) {
            const licenseCheck = await checkBedGrowth(propertyId, bedsAdded);
            if (!licenseCheck.ok) {
              res
                .status(403)
                .json(
                  licensingErrorBody(licenseCheck.state, licenseCheck.decision),
                );
              return;
            }
          }
        }
        const newGender = normalizeGender(bodyToParse.gender);
        if (
          genderChanging &&
          newGender &&
          residents.some((r) => {
            const g = normalizeGender(r.gender);
            return g && g !== newGender;
          })
        ) {
          res.status(409).json({
            error:
              "لا يمكن تغيير تخصيص الغرفة (رجال/سيدات) وفيها مقيمين من النوع الآخر. انقلهم أولاً.",
            errorEn:
              "The room's gender cannot change while residents of the other gender live in it. Move them first.",
            code: "GENDER_CONFLICT_WITH_RESIDENTS",
          });
          return;
        }
      }

      const effectiveBuildingId =
        buildingId !== undefined ? Number(buildingId) : currentRoom.buildingId;
      const targetRoomNumber = (
        parsed.data.roomNumber || currentRoom.roomNumber
      )?.trim();

      // ── Prevent duplicate room number in the SAME building on update ───────
      if (targetRoomNumber && effectiveBuildingId) {
        const duplicateRooms = await withTenant(
          propertyId,
          async (tenantDb) => {
            return await tenantDb
              .select({ id: roomsTable.id })
              .from(roomsTable)
              .where(
                and(
                  eq(roomsTable.buildingId, effectiveBuildingId),
                  ilike(roomsTable.roomNumber, targetRoomNumber),
                  sql`${roomsTable.id} != ${params.data.id}`,
                ),
              );
          },
        );

        if (duplicateRooms.length > 0) {
          res.status(409).json({
            error: `الغرفة ${targetRoomNumber} موجودة بالفعل في هذا المبنى`,
            errorEn: `Room ${targetRoomNumber} already exists in this building`,
            message: `الغرفة رقم ${targetRoomNumber} مسجلة مسبقاً في هذا المبنى`,
            code: "ROOM_DUPLICATE",
          });
          return;
        }
      }

      if (parsed.data.status) {
        const s = parsed.data.status.toLowerCase().trim();
        if (
          s === "room_vacant" ||
          s === "room_and_bed_vacant" ||
          s === "vacant"
        ) {
          parsed.data.status = "available";
        } else if (
          s === "bed_vacant" ||
          s === "vacant_beds" ||
          s === "partially"
        ) {
          parsed.data.status =
            (currentRoom.currentOccupancy || 0) > 0 ? "occupied" : "available";
        }
      }

      const extraData: any = {};
      if (costCenter !== undefined)
        extraData.costCenter = String(costCenter ?? "").trim();
      if (department !== undefined)
        extraData.department = String(department ?? "").trim();
      if (buildingId !== undefined && Number(buildingId) > 0)
        extraData.buildingId = Number(buildingId);
      if (floorId !== undefined && Number(floorId) > 0)
        extraData.floorId = Number(floorId);
      if (view !== undefined) extraData.view = view;
      if (bedType !== undefined) extraData.bedType = bedType;
      if (classification !== undefined)
        extraData.classification = classification;
      if (separatorDoor !== undefined)
        extraData.separatorDoor = Boolean(separatorDoor);
      if (size !== undefined) {
        extraData.size = size;
        const num = parseInt(String(size).replace(/[^0-9]/g, ""));
        if (!isNaN(num)) extraData.sizeSqm = num;
      }
      if (sizeSqm !== undefined) extraData.sizeSqm = Number(sizeSqm);
      if (features !== undefined) extraData.features = features;
      if (featuresList !== undefined) {
        extraData.featuresList = Array.isArray(featuresList)
          ? featuresList
          : String(featuresList)
              .split(/[,;\n]+/)
              .map((s: string) => s.trim())
              .filter(Boolean);
      } else if (features !== undefined) {
        extraData.featuresList = String(features)
          .split(/[,;\n]+/)
          .map((s: string) => s.trim())
          .filter(Boolean);
      }
      if (notes !== undefined) extraData.notes = notes;

      const { existingRoom, updated } = await withTenant(
        propertyId,
        async (tenantDb) => {
          const [existing] = await tenantDb
            .select()
            .from(roomsTable)
            .where(eq(roomsTable.id, params.data.id));
          if (!existing) return { existingRoom: null, updated: null };
          const [up] = await tenantDb
            .update(roomsTable)
            .set({ ...parsed.data, ...extraData })
            .where(eq(roomsTable.id, params.data.id))
            .returning();
          return { existingRoom: existing, updated: up };
        },
      );

      if (!updated) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      if (extraData.featuresList && Array.isArray(extraData.featuresList)) {
        try {
          await syncRoomFeaturesToInventory(
            propertyId,
            updated.id,
            extraData.featuresList,
          );
        } catch (e) {
          logger.error({ err: e }, "[rooms/update] Failed to sync inventory");
        }
      }

      const s = su(req);

      // Log specific status change if status was updated
      if (parsed.data.status) {
        await logActivity({
          req,
          propertyId,
          username: s.username,
          userId: s.userId,
          userRole: s.userRole,
          action: `تغيير حالة الغرفة رقم ${updated.roomNumber} من [${existingRoom?.status ?? "-"}] إلى [${parsed.data.status}]`,
          actionType: "UPDATE_STATUS",
          module: "housekeeping",
          entityType: "room",
          entityId: updated.id,
          details: {
            roomNumber: updated.roomNumber,
            roomId: updated.id,
            previousStatus: existingRoom?.status,
            newStatus: parsed.data.status,
            buildingId: updated.buildingId,
            floorId: updated.floorId,
            capacity: updated.capacity,
            user: s.username,
            role: s.userRole,
          },
        });
      } else {
        // General update log
        await logActivity({
          req,
          propertyId,
          username: s.username,
          userId: s.userId,
          userRole: s.userRole,
          action: `تعديل بيانات الغرفة رقم ${updated.roomNumber}`,
          actionType: "UPDATE",
          module: "housing",
          entityType: "room",
          entityId: updated.id,
          details: {
            roomNumber: updated.roomNumber,
            roomId: updated.id,
            updatedFields: Object.keys(parsed.data),
            buildingId: updated.buildingId,
            floorId: updated.floorId,
            capacity: updated.capacity,
            user: s.username,
            role: s.userRole,
          },
        });
      }

      broadcastToProperty(propertyId, {
        module: "housing",
        action: "updated",
        entityId: updated.id,
      });
      broadcastToProperty(propertyId, {
        module: "housekeeping",
        action: "updated",
        entityId: updated.id,
      });

      res.json({ ...updated, genderPolicy: updated.gender, propertyId });
    } catch (err: any) {
      logger.error({ err }, "[rooms/update] Error");
      if (err.code === "23503") {
        res.status(400).json({
          error: "المبنى أو الدور المحدد غير موجود في النظام",
          code: "FK_NOT_FOUND",
        });
        return;
      }
      if (err.code === "23514") {
        res.status(400).json({
          error: "بيانات الغرفة غير صالحة وفق محددات النظام",
          code: "CONSTRAINT_VIOLATION",
        });
        return;
      }
      res
        .status(500)
        .json({ error: "تعذر تحديث الغرفة", errorEn: "Failed to update room" });
    }
  },
);

router.patch(
  "/rooms/:id/features",
  requirePermission("housing", "edit"),
  validate({ params: IdParams }),
  validate({ body: RoomFeaturesBody }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const id = parseInt(req.params.id as string);
      if (isNaN(id)) {
        res
          .status(400)
          .json({ error: "معرّف الغرفة غير صالح", errorEn: "Invalid room id" });
        return;
      }

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: roomsTable.id })
            .from(roomsTable)
            .where(eq(roomsTable.id, id))
            .limit(1);
        });
        if (!exists) {
          propertyId = (await findPropertyByRoomId(id)) || 0;
        }
      } else {
        propertyId = (await findPropertyByRoomId(id)) || 0;
      }

      if (!propertyId) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }
      // Tenant isolation: block writes to a room resolved in a foreign property.
      if (!assertPropertyAccess(req, res, propertyId)) return;
      const { features, featuresList } = req.body;
      const list = Array.isArray(featuresList)
        ? featuresList
        : String(features ?? "")
            .split(/[,;\n]+/)
            .map((s: string) => s.trim())
            .filter(Boolean);
      const rawText = features ?? list.join(", ");

      const [updated] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .update(roomsTable)
          .set({
            features: rawText,
            featuresList: list,
          })
          .where(eq(roomsTable.id, id))
          .returning();
      });

      if (!updated) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      try {
        await syncRoomFeaturesToInventory(propertyId, updated.id, list);
      } catch (e) {
        logger.error(
          { err: e },
          "[rooms/patch-features] Failed to sync inventory",
        );
      }

      res.json({ success: true, room: { ...updated, propertyId } });
    } catch (err: any) {
      res.status(500).json({
        error: "تعذر حفظ مميزات الغرفة",
        errorEn: err.message,
      });
    }
  },
);

router.patch(
  "/rooms/:id/status",
  async (req, res, next) => {
    // Custom permission check: allow if user has accommodation:edit OR housekeeping:edit
    try {
      const { loadAuthUser, hasPermission } =
        await import("../middlewares/permissions.js");
      const user = await loadAuthUser(req, res);
      if (!user) return;
      if (
        !hasPermission(user, "accommodation", "edit") &&
        !hasPermission(user, "housing", "edit") &&
        !hasPermission(user, "housekeeping", "edit") &&
        !hasPermission(user, "housekeeping", "view") &&
        !hasPermission(user, "maintenance", "view_housekeeping")
      ) {
        res.status(403).json({
          error: "لا تملك صلاحية الوصول إلى الغرف",
          errorEn:
            "Permission denied. Requires accommodation, housing, or housekeeping permission",
        });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  },
  validate({ params: IdParams }),
  validate({ body: RoomStatusBody }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const id = parseInt(req.params.id as string);
      if (isNaN(id)) {
        res
          .status(400)
          .json({ error: "معرّف الغرفة غير صالح", errorEn: "Invalid room id" });
        return;
      }

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: roomsTable.id })
            .from(roomsTable)
            .where(eq(roomsTable.id, id))
            .limit(1);
        });
        if (!exists) {
          propertyId = (await findPropertyByRoomId(id)) || 0;
        }
      } else {
        propertyId = (await findPropertyByRoomId(id)) || 0;
      }

      if (!propertyId) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }
      // Tenant isolation: the room may have been resolved in a foreign property
      // via findPropertyByRoomId — ensure the caller actually belongs to it.
      if (!assertPropertyAccess(req, res, propertyId)) return;
      const { status } = req.body;
      if (!status) {
        res
          .status(400)
          .json({ error: "الحالة مطلوبة", errorEn: "Status is required" });
        return;
      }

      const [updated] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .update(roomsTable)
          .set({ status })
          .where(eq(roomsTable.id, id))
          .returning();
      });

      if (!updated) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `تغيير حالة الغرفة رقم ${updated.roomNumber} إلى: ${status}`,
        actionType: "UPDATE_STATUS",
        module: "housekeeping",
        entityType: "room",
        entityId: updated.id,
        details: {
          roomNumber: updated.roomNumber,
          roomId: updated.id,
          newStatus: status,
          user: s.username,
          role: s.userRole,
        },
      });

      // Trigger property broadcasts for realtime UI updates
      const { broadcastToProperty } = await import("../lib/websocket.js");
      broadcastToProperty(propertyId, { module: "rooms", action: "sync" });
      broadcastToProperty(propertyId, {
        module: "housekeeping",
        action: "sync",
      });
      broadcastToProperty(propertyId, { module: "dashboard", action: "sync" });

      res.json({ success: true, room: { ...updated, propertyId } });
    } catch (err: any) {
      res.status(500).json({
        error: "تعذر تحديث حالة الغرفة",
        errorEn: err.message,
      });
    }
  },
);

async function findPropertyByRoomId(roomId: number): Promise<number | null> {
  try {
    const props = await pool.query(
      "SELECT id, schema_name FROM public.properties",
    );
    for (const p of props.rows) {
      try {
        const check = await pool.query(
          `SELECT id FROM "${safeSchemaName(p.schema_name)}".rooms WHERE id = $1 LIMIT 1`,
          [roomId],
        );
        if (check.rows.length > 0) return p.id;
      } catch {}
    }
  } catch {}
  return null;
}

router.post(
  "/rooms/bulk-delete",
  requirePermission("housing", "delete"),
  validate({ body: BulkIdsBody }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const { ids } = req.body || {};
      if (!Array.isArray(ids) || ids.length === 0) {
        res.status(400).json({
          error: "يجب تحديد غرفة واحدة على الأقل",
          errorEn: "ids must be a non-empty array of room IDs",
        });
        return;
      }

      const numIds = ids
        .map((id: any) => Number(id))
        .filter((id: number) => !isNaN(id) && id > 0);
      if (numIds.length === 0) {
        res.status(400).json({
          error: "لم يتم تحديد أي غرفة صالحة",
          errorEn: "No valid room IDs provided",
        });
        return;
      }

      if (!propertyId) {
        propertyId = (await findPropertyByRoomId(numIds[0])) || 0;
      }

      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;

      const result = await withTenant(propertyId, async (tenantDb) => {
        // Find which rooms have active occupants
        const idListSql = sql.join(
          numIds.map((id) => sql`${id}`),
          sql`, `,
        );
        const activeRows = await tenantDb.execute(sql`
          SELECT a.room_id, r.room_number, count(*)::int as count 
          FROM assignments a
          JOIN rooms r ON r.id = a.room_id
          WHERE a.room_id IN (${idListSql}) 
            AND a.status = 'ACTIVE'
          GROUP BY a.room_id, r.room_number
        `);

        const occupiedRoomIds = new Set<number>(
          (activeRows.rows || []).map((r: any) => Number(r.room_id)),
        );

        const deletableIds = numIds.filter((id) => !occupiedRoomIds.has(id));

        if (deletableIds.length > 0) {
          const deletableSql = sql.join(
            deletableIds.map((id) => sql`${id}`),
            sql`, `,
          );

          // Clean up dependent child records to prevent foreign key errors
          try {
            await tenantDb.execute(
              sql`DELETE FROM room_beds WHERE room_id IN (${deletableSql})`,
            );
          } catch {}
          try {
            await tenantDb.execute(
              sql`DELETE FROM room_keys WHERE room_id IN (${deletableSql})`,
            );
          } catch {}
          try {
            await tenantDb.execute(
              sql`DELETE FROM room_locks WHERE room_id IN (${deletableSql})`,
            );
          } catch {}
          try {
            await tenantDb.execute(
              sql`DELETE FROM reservations WHERE room_id IN (${deletableSql})`,
            );
          } catch {}
          try {
            await tenantDb.execute(
              sql`DELETE FROM assignments WHERE room_id IN (${deletableSql}) AND status != 'ACTIVE'`,
            );
          } catch {}
          try {
            await tenantDb.execute(
              sql`DELETE FROM hostings WHERE room_id IN (${deletableSql})`,
            );
          } catch {}
          try {
            await tenantDb.execute(
              sql`DELETE FROM maintenance WHERE room_id IN (${deletableSql})`,
            );
          } catch {}
          try {
            await tenantDb.execute(
              sql`DELETE FROM room_inventory WHERE room_id IN (${deletableSql})`,
            );
          } catch {}

          await tenantDb
            .delete(roomsTable)
            .where(sql`${roomsTable.id} IN (${deletableSql})`);
        }

        return {
          deletedCount: deletableIds.length,
          deletedIds: deletableIds,
          skippedCount: occupiedRoomIds.size,
          skippedRooms: (activeRows.rows || []).map((r: any) => r.room_number),
        };
      });

      const s = su(req);
      if (result.deletedCount > 0) {
        await logActivity({
          req,
          propertyId,
          username: s.username,
          userId: s.userId,
          userRole: s.userRole,
          action: `حذف جماعي لـ ${result.deletedCount} غرفة`,
          actionType: "DELETE",
          module: "housing",
          entityType: "room",
          severity: "warning",
          details: {
            deletedCount: result.deletedCount,
            skippedCount: result.skippedCount,
            deletedIds: result.deletedIds,
          },
        });

        broadcastToProperty(propertyId, {
          module: "housing",
          action: "deleted",
          data: { count: result.deletedCount },
        });
      }

      res.json(result);
    } catch (err: any) {
      res.status(500).json({
        error: "تعذر حذف الغرف",
        errorEn: err.message || "Failed to bulk delete rooms",
      });
    }
  },
);

router.delete(
  "/rooms/:id",
  requirePermission("housing", "delete"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const roomId = parseInt(String(req.params.id), 10);
      if (isNaN(roomId)) {
        res
          .status(400)
          .json({ error: "معرّف الغرفة غير صالح", errorEn: "Invalid room ID" });
        return;
      }

      if (!propertyId) {
        propertyId = (await findPropertyByRoomId(roomId)) || 0;
      }

      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [room] = await tenantDb
          .select()
          .from(roomsTable)
          .where(eq(roomsTable.id, roomId));
        if (!room) return { notFound: true };

        // Check active residents
        const activeOccupants = await tenantDb.execute(sql`
          SELECT count(*)::int as count 
          FROM assignments a
          WHERE a.room_id = ${roomId} AND a.status = 'ACTIVE'
        `);
        const count = Number((activeOccupants.rows?.[0] as any)?.count ?? 0);
        if (count > 0) {
          return { hasActiveResidents: true, count, room };
        }

        // This used to delete the room's history outright - past assignments,
        // reservations, hostings, tickets and inventory - inside try/catch
        // blocks that hid any failure. A room that people lived in is not a
        // tidying-up operation. History is counted first and the delete is
        // refused, so the room is deactivated instead.
        const historyRows = await tenantDb.execute(sql`
          SELECT 'assignment' AS kind, count(*)::int AS n
            FROM assignments WHERE room_id = ${roomId}
          UNION ALL
          SELECT 'reservation', count(*)::int FROM reservations WHERE room_id = ${roomId}
          UNION ALL
          SELECT 'hosting', count(*)::int FROM hostings WHERE room_id = ${roomId}
          UNION ALL
          SELECT 'maintenance ticket', count(*)::int FROM maintenance WHERE room_id = ${roomId}
          UNION ALL
          SELECT 'inventory line', count(*)::int FROM room_inventory WHERE room_id = ${roomId}
        `);
        const history = ((historyRows as any).rows ?? [])
          .map((r: any) => ({ kind: String(r.kind), n: Number(r.n ?? 0) }))
          .filter((r: any) => r.n > 0);
        if (history.length > 0) {
          return { hasHistory: true as const, history, room };
        }

        // Only the room's own structure goes with it: its beds and keys.
        try {
          await tenantDb.execute(
            sql`DELETE FROM room_beds WHERE room_id = ${roomId}`,
          );
        } catch {}
        try {
          await tenantDb.execute(
            sql`DELETE FROM room_keys WHERE room_id = ${roomId}`,
          );
        } catch {}
        try {
          await tenantDb.execute(
            sql`DELETE FROM room_locks WHERE room_id = ${roomId}`,
          );
        } catch {}

        await tenantDb.delete(roomsTable).where(eq(roomsTable.id, roomId));
        return { success: true, room };
      });

      if (result.notFound) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }

      if ((result as any).hasHistory) {
        res.status(409).json({
          error: `لا يمكن حذف الغرفة لأن لها سجلاً: ${historyPartsAr((result as any).history)}. أوقف الغرفة بدلاً من حذفها.`,
          message: `this room has ${historyPartsEn((result as any).history)}; deactivate it instead of deleting it`,
          code: "ROOM_HAS_HISTORY",
          history: (result as any).history,
        });
        return;
      }

      if (result.hasActiveResidents) {
        res.status(400).json({
          error: `لا يمكن حذف الغرفة لوجود ${result.count} ساكن مسكن بها حالياً. يرجى إخلاء أو نقل الساكن أولاً.`,
          code: "ROOM_HAS_ACTIVE_RESIDENTS",
        });
        return;
      }

      if (result.room) {
        const s = su(req);
        await logActivity({
          req,
          propertyId,
          username: s.username,
          userId: s.userId,
          userRole: s.userRole,
          action: `حذف الغرفة رقم ${result.room.roomNumber}`,
          actionType: "DELETE",
          module: "housing",
          entityType: "room",
          entityId: result.room.id,
          severity: "warning",
          details: {
            roomNumber: result.room.roomNumber,
            roomId: result.room.id,
            capacity: result.room.capacity,
            user: s.username,
            role: s.userRole,
          },
        });

        broadcastToProperty(propertyId, {
          module: "housing",
          action: "deleted",
          entityId: result.room.id,
        });
      }
      res.json({ success: true, id: roomId });
    } catch (err: any) {
      logger.error({ err }, "[rooms/delete] Error");
      res
        .status(500)
        .json({ error: "تعذر حذف الغرفة", errorEn: "Failed to delete room" });
    }
  },
);

export default router;
