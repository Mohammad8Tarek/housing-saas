import { badInput } from "../utils/error-response.js";
import {
  DATES_REVERSED,
  endsBeforeItStarts,
  HostingEntry,
  HostingEdit,
} from "../validation/entry-forms.js";
import { Router } from "express";
import {
  withTenant,
  hostingsTable,
  hostingCompanionsTable,
  profilesTable,
  roomsTable,
  buildingsTable,
  floorsTable,
} from "@workspace/db";
import {
  eq,
  and,
  inArray,
  sql,
  or,
  ne,
  ilike,
  desc,
  count,
  getTableColumns,
} from "drizzle-orm";
import {
  CreateHostingBody,
  UpdateHostingBody,
  UpdateHostingParams,
  DeleteHostingParams,
  ApproveHostingParams,
  CheckinHostingParams,
  CheckinHostingBody,
  CheckoutHostingParams,
} from "@workspace/api-zod";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";
import {
  requirePermission,
  requireAnyPermission,
} from "../middlewares/permissions.js";
import { getTenantId, su, assertPropertyAccess } from "../lib/request-utils.js";
import { findHostingAcrossAllProperties } from "../lib/cross-property-service.js";
import { roomStatusAfterCheckIn } from "../lib/room-status.js";
import { validate } from "../middlewares/validate.js";
import {
  CommonListQuery,
  IdParams,
  IdCompanionIdParams,
  CompanionBody,
} from "../validation/schemas.js";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

/**
 * The hosting statuses in Arabic, for refusals that have to name the status a
 * person is looking at. The code stays English in errorEn.
 */
const HOSTING_STATUS_AR: Record<string, string> = {
  PENDING: "بانتظار الموافقة",
  APPROVED: "تمت الموافقة",
  ACTIVE: "نشطة",
  COMPLETED: "منتهية",
};
const MAX_DOCUMENT_IMAGE_LENGTH = 7 * 1024 * 1024;
const DOCUMENT_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const DOCUMENT_WEB_URL_RE = /^https?:\/\/[^\s]+$/i;
const DOCUMENT_TYPES = new Set(["ID", "PASSPORT", "OTHER"]);

function fmtHosting(r: Record<string, any>) {
  const dateFields = [
    "expectedFrom",
    "expectedTo",
    "actualCheckIn",
    "actualCheckOut",
    "createdAt",
    "updatedAt",
  ];
  const out: Record<string, any> = { ...r };
  for (const f of dateFields) {
    if (out[f] instanceof Date && typeof out[f].toISOString === "function")
      out[f] = out[f].toISOString();
    else if (out[f] == null) out[f] = null;
  }
  return out;
}

function fmtCompanion(c: Record<string, any>) {
  const out: Record<string, any> = { ...c };
  const dateFields = ["createdAt", "updatedAt"];
  for (const f of dateFields) {
    if (out[f] instanceof Date && typeof out[f].toISOString === "function")
      out[f] = out[f].toISOString();
    else if (out[f] == null) out[f] = null;
  }
  out.documentImage = safeDocumentImage(out.documentImage);
  return out;
}

function safeDocumentImage(value: unknown) {
  if (value == null || value === "") return null;
  const image = String(value);
  if (image.length > MAX_DOCUMENT_IMAGE_LENGTH) return null;
  if (DOCUMENT_DATA_IMAGE_RE.test(image) || DOCUMENT_WEB_URL_RE.test(image))
    return image;
  return null;
}

function normalizeDocumentImage(value: unknown) {
  if (value == null || value === "") return null;
  const image = String(value);
  if (image.length > MAX_DOCUMENT_IMAGE_LENGTH) {
    throw new Error("Document image exceeds the 5 MB upload limit");
  }
  if (!DOCUMENT_DATA_IMAGE_RE.test(image) && !DOCUMENT_WEB_URL_RE.test(image)) {
    throw new Error("Document image must be a PNG, JPG, WEBP, or GIF image");
  }
  return image;
}

function normalizeDocumentFileName(value: unknown) {
  if (value == null || value === "") return null;
  return (
    String(value)
      .replace(/[^\w.\- ()]/g, "")
      .slice(0, 160)
      .trim() || null
  );
}

function normalizeCompanionInput(c: Record<string, any>) {
  const name = String(c.name ?? "").trim();
  if (!name) throw new Error("Companion name is required");
  const documentType = c.documentType
    ? String(c.documentType).toUpperCase()
    : null;
  const isChild = Number(c.isChild) === 1 ? 1 : 0;
  return {
    name,
    idNumber: c.idNumber ? String(c.idNumber).trim().slice(0, 80) : null,
    documentType:
      documentType && DOCUMENT_TYPES.has(documentType) ? documentType : null,
    documentImage: normalizeDocumentImage(c.documentImage),
    documentFileName: normalizeDocumentFileName(c.documentFileName),
    relation: c.relation ? String(c.relation).trim().slice(0, 80) : null,
    isChild,
    age:
      isChild && c.age != null && c.age !== ""
        ? Math.max(0, Math.min(17, Number(c.age) || 0))
        : null,
  };
}

function fmtRelated(r: Record<string, any> | null | undefined) {
  if (!r) return null;
  const out: Record<string, any> = { ...r };
  for (const [key, value] of Object.entries(out)) {
    if (value instanceof Date && typeof value.toISOString === "function") {
      out[key] = value.toISOString();
    }
  }
  return out;
}

// Companion ID images are stored inline as data URLs (hundreds of KB each).
// The hostings list sends a link to GET /hostings/:id/companions/:cid/document
// instead, computed in SQL so the image never leaves Postgres for a list. The
// checks mirror safeDocumentImage(): invalid or oversized images stay null.
function listCompanionColumns(propertyId: number) {
  const { documentImage, ...cols } = getTableColumns(hostingCompanionsTable);
  return {
    ...cols,
    documentImage: sql<string | null>`CASE
      WHEN ${documentImage} LIKE 'data:%' THEN
        CASE WHEN length(${documentImage}) <= ${MAX_DOCUMENT_IMAGE_LENGTH}
              AND ${documentImage} ~* '^data:image/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$'
          THEN '/api/hostings/' || ${hostingCompanionsTable.hostingId} || '/companions/'
            || ${hostingCompanionsTable.id} || '/document?propertyId=' || ${propertyId}::text
            || '&v=' || left(md5(${documentImage}), 12)
        END
      ELSE ${documentImage}
    END`,
  };
}

function fmtListCompanion(c: Record<string, any>) {
  const linked =
    typeof c.documentImage === "string" &&
    c.documentImage.startsWith("/api/hostings/");
  const out = fmtCompanion(c);
  if (linked) out.documentImage = c.documentImage;
  return out;
}

async function fetchCompanions(tenantDb: any, hostingId: number) {
  const rows = await tenantDb
    .select()
    .from(hostingCompanionsTable)
    .where(eq(hostingCompanionsTable.hostingId, hostingId));
  return rows.map(fmtCompanion);
}

router.get(
  "/hostings",
  requirePermission("guest_hosting", "view"),
  validate({ query: CommonListQuery }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف الفندق مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.max(
        1,
        Math.min(5000, parseInt(req.query.limit as string) || 50),
      );
      const offset = (page - 1) * limit;

      const whereClauses: any[] = [];
      const countClauses: any[] = [];

      if (req.query.status) {
        whereClauses.push(eq(hostingsTable.status, req.query.status as any));
        countClauses.push(eq(hostingsTable.status, req.query.status as any));
      } else if (req.query.excludeStatus) {
        whereClauses.push(
          ne(hostingsTable.status, req.query.excludeStatus as any),
        );
        countClauses.push(
          ne(hostingsTable.status, req.query.excludeStatus as any),
        );
      }

      const search = (req.query.search as string)?.trim();
      if (search) {
        const searchCondition = or(
          ilike(profilesTable.firstName, `%${search}%`),
          ilike(profilesTable.lastName, `%${search}%`),
          ilike(profilesTable.profileId, `%${search}%`),
          ilike(roomsTable.roomNumber, `%${search}%`),
        );
        whereClauses.push(searchCondition);
        countClauses.push(searchCondition);
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        // Query paginated records with relations
        const rows = await tenantDb
          .select({
            hosting: hostingsTable,
            profile: profilesTable,
            room: roomsTable,
            building: buildingsTable,
            floor: floorsTable,
          })
          .from(hostingsTable)
          .leftJoin(
            profilesTable,
            eq(hostingsTable.profileId, profilesTable.id),
          )
          .leftJoin(roomsTable, eq(hostingsTable.roomId, roomsTable.id))
          .leftJoin(
            buildingsTable,
            eq(roomsTable.buildingId, buildingsTable.id),
          )
          .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id))
          .where(whereClauses.length > 0 ? and(...whereClauses) : undefined)
          .orderBy(desc(hostingsTable.id))
          .limit(limit)
          .offset(offset);

        // Count query
        const countQuery = tenantDb
          .select({ total: count() })
          .from(hostingsTable)
          .leftJoin(
            profilesTable,
            eq(hostingsTable.profileId, profilesTable.id),
          )
          .leftJoin(roomsTable, eq(hostingsTable.roomId, roomsTable.id));

        const [{ total }] = await (countClauses.length > 0
          ? countQuery.where(and(...countClauses))
          : countQuery);

        const hostingIds = rows.map((r) => r.hosting.id);
        const companions =
          hostingIds.length > 0
            ? await tenantDb
                .select(listCompanionColumns(propertyId))
                .from(hostingCompanionsTable)
                .where(inArray(hostingCompanionsTable.hostingId, hostingIds))
            : [];

        const companionMap = new Map<number, any[]>();
        for (const c of companions) {
          const arr = companionMap.get(c.hostingId) ?? [];
          arr.push(fmtListCompanion(c));
          companionMap.set(c.hostingId, arr);
        }

        const data = rows.map((r) => {
          const h = fmtHosting(r.hosting);
          return {
            ...h,
            profile: r.profile ? fmtRelated(r.profile) : null,
            room: r.room
              ? {
                  ...fmtRelated(r.room),
                  buildingName: r.building?.name ?? null,
                  floorNumber: r.floor?.floorNumber ?? null,
                }
              : null,
            companions: companionMap.get(r.hosting.id) ?? [],
            propertyId,
          };
        });

        return { data, total };
      });

      res.json({
        data: result.data,
        pagination: {
          total: Number(result.total),
          page,
          limit,
          totalPages: Math.ceil(Number(result.total) / limit),
        },
      });
    } catch (error: any) {
      logger.error({ err: error }, "[List Hostings API] Error");
      res
        .status(500)
        .json({
          error: "Failed to fetch hostings",
          errorAr: "تعذّر تحميل الاستضافات",
        });
    }
  },
);

router.post(
  "/hostings",
  requirePermission("guest_hosting", "create"),
  validate({ body: HostingEntry }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف الفندق مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    const parsed = CreateHostingBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }

    const data = parsed.data as any;
    let companions: ReturnType<typeof normalizeCompanionInput>[] | undefined;
    try {
      companions = Array.isArray((req.body as any).companions)
        ? ((req.body as any).companions as Record<string, any>[]).map(
            normalizeCompanionInput,
          )
        : undefined;
    } catch (error: any) {
      res
        .status(400)
        .json({ error: error.message || "Invalid companion data" });
      return;
    }

    const fromDate = new Date(data.expectedFrom);
    const toDate = new Date(data.expectedTo);
    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
      res.status(400).json({
        error: "صيغة التاريخ غير صحيحة",
        errorEn: "Invalid date format for expectedFrom or expectedTo",
      });
      return;
    }
    if (toDate.getTime() < fromDate.getTime()) {
      res.status(400).json({
        error:
          "تاريخ نهاية الاستضافة يجب أن يكون بعد تاريخ البداية / Expected end date must be on or after start date",
      });
      return;
    }

    const result = await withTenant(propertyId, async (tenantDb) => {
      // Check for overlapping active hostings for this profile
      const overlapping = await tenantDb
        .select({ id: hostingsTable.id })
        .from(hostingsTable)
        .where(
          and(
            eq(hostingsTable.profileId, data.profileId),
            or(
              eq(hostingsTable.status, "PENDING"),
              eq(hostingsTable.status, "APPROVED"),
              eq(hostingsTable.status, "CHECKED_IN"),
            ),
            sql`${hostingsTable.expectedFrom} <= ${data.expectedTo} AND ${hostingsTable.expectedTo} >= ${data.expectedFrom}`,
          ),
        )
        .limit(1);

      if (overlapping.length > 0) {
        return {
          conflict: true,
          customError: `يوجد طلب استضافة نشط لهذا الساكن في نفس الفترة (طلب #${overlapping[0].id})`,
        } as const;
      }

      if (data.roomId) {
        const [room] = await tenantDb
          .select({
            currentOccupancy: roomsTable.currentOccupancy,
            capacity: roomsTable.capacity,
            roomNumber: roomsTable.roomNumber,
          })
          .from(roomsTable)
          .where(eq(roomsTable.id, data.roomId))
          .limit(1);
        if (room) {
          const guestsCount = Math.max(
            1,
            data.guestsCount || (companions ? companions.length : 1),
          );
          if (guestsCount > room.capacity) {
            return {
              conflict: true,
              customError: `عدد الضيوف والمرافقين (${guestsCount}) يتجاوز سعة الغرفة #${room.roomNumber} (${room.capacity} أفراد)`,
            } as const;
          }
          if (room.currentOccupancy >= room.capacity) {
            return {
              conflict: true,
              customError: `الغرفة #${room.roomNumber} ممتلئة بالكامل.`,
            } as const;
          }
        }
      }

      const [hosting] = await tenantDb
        .insert(hostingsTable)
        .values({
          ...data,
          notes: data.notes ?? "",
          status: "PENDING",
        })
        .returning();

      if (companions && companions.length > 0) {
        await tenantDb.insert(hostingCompanionsTable).values(
          companions.map((c) => ({
            hostingId: hosting.id,
            ...c,
          })),
        );
      }
      const companionsList = await tenantDb
        .select()
        .from(hostingCompanionsTable)
        .where(eq(hostingCompanionsTable.hostingId, hosting.id));
      return { data: { hosting, companionsList } } as const;
    });

    if ("conflict" in result) {
      res.status(409).json({ error: result.customError });
      return;
    }

    const resData = result.data;

    const s = su(req);
    await logActivity({
      req,
      propertyId,
      username: s.username,
      userId: s.userId,
      userRole: s.userRole,
      action: `طلب استضافة جديد للساكن #${resData.hosting.profileId}`,
      actionType: "CREATE",
      module: "accommodation",
      entityType: "hosting",
      entityId: resData.hosting.id,
      details: `Guests: ${resData.hosting.guestsCount}`,
    });
    res.status(201).json({
      ...fmtHosting(resData.hosting),
      propertyId,
      companions: resData.companionsList.map(fmtCompanion),
    });
  },
);

// GET /hostings/:id — Fetch single hosting with profile, room, building, floor
router.get(
  "/hostings/:id",
  requirePermission("guest_hosting", "view"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    const hostingId = parseInt(req.params.id as string);
    if (isNaN(hostingId)) {
      res.status(400).json({
        error: "معرّف الاستضافة غير صالح",
        errorEn: "Invalid hosting ID",
      });
      return;
    }

    if (propertyId) {
      const [exists] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select({ id: hostingsTable.id })
          .from(hostingsTable)
          .where(eq(hostingsTable.id, hostingId))
          .limit(1);
      });
      if (!exists) {
        const cross = await findHostingAcrossAllProperties(hostingId);
        if (cross) {
          propertyId = cross.propertyId;
          if (!assertPropertyAccess(req, res, propertyId)) return;
        }
      }
    } else {
      const cross = await findHostingAcrossAllProperties(hostingId);
      if (cross) {
        propertyId = cross.propertyId;
        if (!assertPropertyAccess(req, res, propertyId)) return;
      }
    }

    if (!propertyId) {
      res
        .status(404)
        .json({ error: "الاستضافة غير موجودة", errorEn: "Hosting not found" });
      return;
    }

    try {
      const { hostings, companions } = await withTenant(
        propertyId,
        async (tenantDb) => {
          const rows = await tenantDb
            .select({
              hosting: hostingsTable,
              profile: profilesTable,
              room: roomsTable,
              building: buildingsTable,
              floor: floorsTable,
            })
            .from(hostingsTable)
            .leftJoin(
              profilesTable,
              eq(hostingsTable.profileId, profilesTable.id),
            )
            .leftJoin(roomsTable, eq(hostingsTable.roomId, roomsTable.id))
            .leftJoin(
              buildingsTable,
              eq(roomsTable.buildingId, buildingsTable.id),
            )
            .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id))
            .where(eq(hostingsTable.id, hostingId))
            .limit(1);

          if (rows.length === 0) return { hostings: [], companions: [] };

          const companionsList = await tenantDb
            .select()
            .from(hostingCompanionsTable)
            .where(eq(hostingCompanionsTable.hostingId, hostingId));

          return { hostings: rows, companions: companionsList };
        },
      );

      if (hostings.length === 0) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }

      const { hosting, profile, room, building, floor } = hostings[0];
      const base = fmtHosting({
        ...hosting,
        propertyId,
        companions: companions.map(fmtCompanion),
      });

      res.json({
        success: true,
        data: {
          ...base,
          companions: companions.map(fmtCompanion),
          profile: profile ? fmtRelated(profile) : null,
          room: room
            ? {
                ...fmtRelated(room),
                buildingName: building?.name ?? null,
                buildingLocation: building?.location ?? null,
                floorNumber: floor?.floorNumber ?? null,
                floorDescription: floor?.description ?? null,
              }
            : null,
        },
      });
    } catch (error: any) {
      logger.error({ err: error }, "[Hostings API] Error fetching hosting");
      res
        .status(500)
        .json({
          error: "Failed to fetch hosting",
          errorAr: "تعذّر تحميل الاستضافة",
        });
    }
  },
);

router.patch(
  "/hostings/:id",
  requirePermission("guest_hosting", "edit"),
  validate({ params: IdParams, body: HostingEdit }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    try {
      const params = UpdateHostingParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      const parsed = UpdateHostingBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: hostingsTable.id })
            .from(hostingsTable)
            .where(eq(hostingsTable.id, params.data.id))
            .limit(1);
        });
        if (!exists) {
          const cross = await findHostingAcrossAllProperties(params.data.id);
          if (cross) {
            propertyId = cross.propertyId;
            if (!assertPropertyAccess(req, res, propertyId)) return;
          }
        }
      } else {
        const cross = await findHostingAcrossAllProperties(params.data.id);
        if (cross) {
          propertyId = cross.propertyId;
          if (!assertPropertyAccess(req, res, propertyId)) return;
        }
      }

      if (!propertyId) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [stored] = await tenantDb
          .select({
            expectedFrom: hostingsTable.expectedFrom,
            expectedTo: hostingsTable.expectedTo,
          })
          .from(hostingsTable)
          .where(eq(hostingsTable.id, params.data.id));
        if (
          stored &&
          endsBeforeItStarts(
            parsed.data.expectedFrom ?? stored.expectedFrom,
            parsed.data.expectedTo ?? stored.expectedTo,
          )
        ) {
          return { conflict: true, reversed: true } as const;
        }
        if (parsed.data.roomId) {
          const [room] = await tenantDb
            .select({
              currentOccupancy: roomsTable.currentOccupancy,
              capacity: roomsTable.capacity,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, parsed.data.roomId))
            .limit(1);
          if (room && room.currentOccupancy >= room.capacity) {
            return {
              conflict: true,
              customError: "Cannot update hosting: Room is fully occupied.",
            } as const;
          }
        }

        const [updated] = await tenantDb
          .update(hostingsTable)
          .set(parsed.data as any)
          .where(eq(hostingsTable.id, params.data.id))
          .returning();
        return { updated } as const;
      });

      if ("reversed" in result) {
        res.status(400).json(DATES_REVERSED);
        return;
      }
      if ("conflict" in result) {
        res.status(409).json({ error: result.customError });
        return;
      }

      const updated = result.updated;
      if (!updated) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }

      const updatedCompanions = await withTenant(propertyId, (tenantDb) =>
        fetchCompanions(tenantDb, updated.id),
      );

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `تعديل طلب استضافة #${updated.id}`,
        actionType: "UPDATE",
        module: "accommodation",
        entityType: "hosting",
        entityId: updated.id,
      });

      const response = {
        ...fmtHosting(updated),
        companions: updatedCompanions,
        propertyId,
      };
      res.json(response);
    } catch (error: any) {
      logger.error({ err: error }, "[Update Hosting API] Error");
      res
        .status(500)
        .json({
          error: "Failed to update hosting",
          errorAr: "تعذّر تحديث الاستضافة",
        });
    }
  },
);

router.delete(
  "/hostings/:id",
  requirePermission("guest_hosting", "delete"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    const params = DeleteHostingParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json(badInput(params.error));
      return;
    }

    if (propertyId) {
      const [exists] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select({ id: hostingsTable.id })
          .from(hostingsTable)
          .where(eq(hostingsTable.id, params.data.id))
          .limit(1);
      });
      if (!exists) {
        const cross = await findHostingAcrossAllProperties(params.data.id);
        if (cross) {
          propertyId = cross.propertyId;
          if (!assertPropertyAccess(req, res, propertyId)) return;
        }
      }
    } else {
      const cross = await findHostingAcrossAllProperties(params.data.id);
      if (cross) {
        propertyId = cross.propertyId;
        if (!assertPropertyAccess(req, res, propertyId)) return;
      }
    }

    if (!propertyId) {
      res
        .status(404)
        .json({ error: "الاستضافة غير موجودة", errorEn: "Hosting not found" });
      return;
    }

    // A stay carries the names and ID numbers of the people who stayed in it.
    // Deleting the stay used to take them with it through ON DELETE CASCADE.
    const companionCount = await withTenant(propertyId, async (tenantDb) => {
      const [row] = await tenantDb
        .select({ total: count() })
        .from(hostingCompanionsTable)
        .where(eq(hostingCompanionsTable.hostingId, params.data.id));
      return Number(row?.total ?? 0);
    });

    if (companionCount > 0) {
      res.status(409).json({
        error: `this guest stay has ${companionCount} companion${companionCount === 1 ? "" : "s"} on record; cancel the stay instead of deleting it`,
        errorAr: `هذه الاستضافة عليها ${companionCount} ${companionCount === 1 ? "مرافق مسجل" : "مرافقين مسجلين"}؛ ألغِ الاستضافة بدل حذفها`,
        used: [`${companionCount} companion${companionCount === 1 ? "" : "s"}`],
      });
      return;
    }

    const existingH = await withTenant(propertyId, async (tenantDb) => {
      const [h] = await tenantDb
        .select()
        .from(hostingsTable)
        .where(eq(hostingsTable.id, params.data.id));
      if (h)
        await tenantDb
          .delete(hostingsTable)
          .where(eq(hostingsTable.id, params.data.id));
      return h;
    });

    if (existingH) {
      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `حذف طلب استضافة #${existingH.id}`,
        actionType: "DELETE",
        module: "accommodation",
        entityType: "hosting",
        entityId: existingH.id,
        severity: "warning",
      });
    }
    res.sendStatus(204);
  },
);

router.post(
  "/hostings/:id/approve",
  requirePermission("guest_hosting", "approve"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    try {
      const params = ApproveHostingParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: hostingsTable.id })
            .from(hostingsTable)
            .where(eq(hostingsTable.id, params.data.id))
            .limit(1);
        });
        if (!exists) {
          const cross = await findHostingAcrossAllProperties(params.data.id);
          if (cross) {
            propertyId = cross.propertyId;
            if (!assertPropertyAccess(req, res, propertyId)) return;
          }
        }
      } else {
        const cross = await findHostingAcrossAllProperties(params.data.id);
        if (cross) {
          propertyId = cross.propertyId;
          if (!assertPropertyAccess(req, res, propertyId)) return;
        }
      }

      if (!propertyId) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const current = await tenantDb
          .select({ status: hostingsTable.status })
          .from(hostingsTable)
          .where(eq(hostingsTable.id, params.data.id))
          .limit(1);

        if (!current.length) return { notFound: true } as const;
        if (current[0].status !== "PENDING") {
          return { conflict: true, status: current[0].status } as const;
        }

        const rows = await tenantDb
          .update(hostingsTable)
          .set({ status: "APPROVED" })
          .where(eq(hostingsTable.id, params.data.id))
          .returning();
        return { data: rows[0] } as const;
      });

      if ("notFound" in result) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }
      if ("conflict" in result) {
        res.status(409).json({
          error: `لا يمكن الموافقة، حالة الاستضافة ${HOSTING_STATUS_AR[result.status ?? ""] ?? "غير معروفة"} والمطلوب استضافة بانتظار الموافقة`,
          errorEn: `Cannot approve: hosting is "${result.status}", expected "PENDING"`,
        });
        return;
      }

      const updated = result.data;

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `الموافقة على طلب الاستضافة #${updated.id}`,
        actionType: "UPDATE",
        module: "guest_hosting",
        entityType: "hosting",
        entityId: updated.id,
      });

      const approveCompanions = await withTenant(propertyId, (tenantDb) =>
        fetchCompanions(tenantDb, updated.id),
      );
      const response = {
        ...fmtHosting(updated),
        companions: approveCompanions,
        propertyId,
      };
      res.json(response);
    } catch (error: any) {
      logger.error({ err: error }, "[Approve Hosting API] Error");
      res
        .status(500)
        .json({
          error: "Failed to approve hosting",
          errorAr: "تعذّر اعتماد الاستضافة",
        });
    }
  },
);

router.post(
  "/hostings/:id/checkin",
  requireAnyPermission(["guest_hosting", "checkin"], ["guest_hosting", "edit"]),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    try {
      const params = CheckinHostingParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      const parsed = CheckinHostingBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(badInput(parsed.error));
        return;
      }

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: hostingsTable.id })
            .from(hostingsTable)
            .where(eq(hostingsTable.id, params.data.id))
            .limit(1);
        });
        if (!exists) {
          const cross = await findHostingAcrossAllProperties(params.data.id);
          if (cross) {
            propertyId = cross.propertyId;
            if (!assertPropertyAccess(req, res, propertyId)) return;
          }
        }
      } else {
        const cross = await findHostingAcrossAllProperties(params.data.id);
        if (cross) {
          propertyId = cross.propertyId;
          if (!assertPropertyAccess(req, res, propertyId)) return;
        }
      }

      if (!propertyId) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const current = await tenantDb
          .select({
            status: hostingsTable.status,
            roomId: hostingsTable.roomId,
          })
          .from(hostingsTable)
          .where(eq(hostingsTable.id, params.data.id))
          .limit(1);

        if (!current.length) return { notFound: true } as const;
        if (current[0].status !== "APPROVED") {
          return { conflict: true, status: current[0].status } as const;
        }

        const roomIdToUse = parsed.data.roomId ?? current[0].roomId;
        if (roomIdToUse) {
          // Lock the room: two check-ins cannot take its last bed at once.
          const [room] = await tenantDb
            .select({
              currentOccupancy: roomsTable.currentOccupancy,
              capacity: roomsTable.capacity,
              status: roomsTable.status,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomIdToUse))
            .limit(1)
            .for("update");

          if (
            room &&
            [
              "maintenance",
              "out_of_service",
              "out_of_order",
              "oos",
              "ooo",
            ].includes(String(room.status ?? "").toLowerCase())
          ) {
            return {
              conflict: true,
              customError: `لا يمكن التسكين في هذه الغرفة لأنها غير صالحة للسكن حالياً (${room.status}) / This room cannot be used right now.`,
            } as const;
          }
          if (room && room.currentOccupancy >= room.capacity) {
            return {
              conflict: true,
              customError: "Cannot check in: Room is fully occupied.",
            } as const;
          }
        }

        const rows = await tenantDb
          .update(hostingsTable)
          .set({
            actualCheckIn: parsed.data.actualCheckIn,
            ...(parsed.data.roomId !== undefined
              ? { roomId: parsed.data.roomId }
              : {}),
            status: "ACTIVE",
          })
          .where(eq(hostingsTable.id, params.data.id))
          .returning();

        // Update room occupancy
        if (roomIdToUse) {
          const [room] = await tenantDb
            .select({
              currentOccupancy: roomsTable.currentOccupancy,
              capacity: roomsTable.capacity,
              status: roomsTable.status,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomIdToUse))
            .limit(1);
          if (room) {
            const newOcc = room.currentOccupancy + 1;
            // A room with someone in it is occupied (still flagged if it
            // was waiting for cleaning).
            await tenantDb
              .update(roomsTable)
              .set({
                currentOccupancy: newOcc,
                status: roomStatusAfterCheckIn((room as any).status),
              })
              .where(eq(roomsTable.id, roomIdToUse));
          }
        }

        return { data: rows[0] } as const;
      });

      if ("notFound" in result) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }
      if ("conflict" in result) {
        if ("customError" in result) {
          res.status(409).json({ error: result.customError });
        } else {
          res.status(409).json({
            error: `لا يمكن التسكين، حالة الاستضافة ${HOSTING_STATUS_AR[result.status ?? ""] ?? "غير معروفة"} والمطلوب استضافة تمت الموافقة عليها`,
            errorEn: `Cannot check in: hosting is "${result.status}", expected "APPROVED"`,
          });
        }
        return;
      }

      const updated = result.data;

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `وصول الضيوف للساكن #${updated.profileId}`,
        actionType: "CHECKIN",
        module: "accommodation",
        entityType: "hosting",
        entityId: updated.id,
      });

      const checkinCompanions = await withTenant(propertyId, (tenantDb) =>
        fetchCompanions(tenantDb, updated.id),
      );
      const response = {
        ...fmtHosting(updated),
        companions: checkinCompanions,
        propertyId,
      };
      res.json(response);
    } catch (error: any) {
      logger.error({ err: error }, "[Checkin Hosting API] Error");
      res
        .status(500)
        .json({
          error: "Failed to checkin hosting",
          errorAr: "تعذّر تسجيل دخول الاستضافة",
        });
    }
  },
);

router.post(
  "/hostings/:id/checkout",
  requireAnyPermission(
    ["guest_hosting", "checkout"],
    ["guest_hosting", "edit"],
    ["accommodation", "checkout"],
    ["accommodation", "edit"],
  ),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    try {
      const params = CheckoutHostingParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json(badInput(params.error));
        return;
      }

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: hostingsTable.id })
            .from(hostingsTable)
            .where(eq(hostingsTable.id, params.data.id))
            .limit(1);
        });
        if (!exists) {
          const cross = await findHostingAcrossAllProperties(params.data.id);
          if (cross) {
            propertyId = cross.propertyId;
            if (!assertPropertyAccess(req, res, propertyId)) return;
          }
        }
      } else {
        const cross = await findHostingAcrossAllProperties(params.data.id);
        if (cross) {
          propertyId = cross.propertyId;
          if (!assertPropertyAccess(req, res, propertyId)) return;
        }
      }

      if (!propertyId) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const current = await tenantDb
          .select({ status: hostingsTable.status })
          .from(hostingsTable)
          .where(eq(hostingsTable.id, params.data.id))
          .limit(1);

        if (!current.length) return { notFound: true } as const;
        if (current[0].status !== "ACTIVE") {
          return { conflict: true, status: current[0].status } as const;
        }

        const rows = await tenantDb
          .update(hostingsTable)
          .set({
            actualCheckOut: new Date().toISOString().split("T")[0],
            status: "COMPLETED",
          })
          .where(eq(hostingsTable.id, params.data.id))
          .returning();

        // Decrement room occupancy
        if (rows[0]?.roomId) {
          const [room] = await tenantDb
            .select({ currentOccupancy: roomsTable.currentOccupancy })
            .from(roomsTable)
            .where(eq(roomsTable.id, rows[0].roomId))
            .limit(1);
          if (room) {
            const newOcc = Math.max(0, room.currentOccupancy - 1);
            await tenantDb
              .update(roomsTable)
              .set({
                currentOccupancy: newOcc,
                status: newOcc === 0 ? "available" : "occupied",
              })
              .where(eq(roomsTable.id, rows[0].roomId));
          }
        }

        return { data: rows[0] } as const;
      });

      if ("notFound" in result) {
        res.status(404).json({
          error: "الاستضافة غير موجودة",
          errorEn: "Hosting not found",
        });
        return;
      }
      if ("conflict" in result) {
        res.status(409).json({
          error: `لا يمكن تسجيل الخروج، حالة الاستضافة ${HOSTING_STATUS_AR[result.status ?? ""] ?? "غير معروفة"} والمطلوب استضافة نشطة`,
          errorEn: `Cannot check out: hosting is "${result.status}", expected "ACTIVE"`,
        });
        return;
      }

      const updated = result.data;

      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `تسجيل مغادرة ضيوف للساكن #${updated.profileId}`,
        actionType: "CHECKOUT",
        module: "accommodation",
        entityType: "hosting",
        entityId: updated.id,
      });

      const checkoutCompanions = await withTenant(propertyId, (tenantDb) =>
        fetchCompanions(tenantDb, updated.id),
      );
      const response = {
        ...fmtHosting(updated),
        companions: checkoutCompanions,
        propertyId,
      };
      res.json(response);
    } catch (error: any) {
      logger.error({ err: error }, "[Checkout API] Error");
      res
        .status(500)
        .json({
          error: "Failed to checkout hosting",
          errorAr: "تعذّر تسجيل خروج الاستضافة",
        });
    }
  },
);

/* Companions CRUD */
router.get(
  "/hostings/:id/companions/:companionId/document",
  requirePermission("guest_hosting", "view"),
  validate({ params: IdCompanionIdParams, query: CommonListQuery }),
  async (req, res, next): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }
      const hostingId = Number(req.params.id);
      const companionId = Number(req.params.companionId);
      const rows = await withTenant(propertyId, (tenantDb) =>
        tenantDb
          .select({ documentImage: hostingCompanionsTable.documentImage })
          .from(hostingCompanionsTable)
          .where(
            and(
              eq(hostingCompanionsTable.id, companionId),
              eq(hostingCompanionsTable.hostingId, hostingId),
            ),
          )
          .limit(1),
      );
      const image = safeDocumentImage(rows[0]?.documentImage);
      if (!image) {
        res.status(404).json({
          error: "المستند غير موجود",
          errorEn: "Document not found",
          errorAr: "لا يوجد مستند لهذا المرافق",
        });
        return;
      }
      if (DOCUMENT_WEB_URL_RE.test(image)) {
        res.redirect(302, image);
        return;
      }
      const m = /^data:(image\/[a-z]+);base64,(.*)$/is.exec(image)!;
      res.setHeader(
        "Content-Type",
        m[1].toLowerCase().replace("image/jpg", "image/jpeg"),
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      );
      // List links carry a content hash (?v=…), so the URL changes with the image.
      res.setHeader(
        "Cache-Control",
        req.query.v
          ? "private, max-age=31536000, immutable"
          : "private, no-cache",
      );
      res.send(Buffer.from(m[2], "base64"));
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/hostings/:id/companions",
  requirePermission("guest_hosting", "view"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف الفندق مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    const id = parseInt(req.params.id as string);
    if (isNaN(id)) {
      res.status(400).json({ error: "معرّف غير صالح", errorEn: "Invalid id" });
      return;
    }

    const companions = await withTenant(propertyId, async (tenantDb) => {
      return await tenantDb
        .select()
        .from(hostingCompanionsTable)
        .where(eq(hostingCompanionsTable.hostingId, id));
    });

    res.json(companions.map(fmtCompanion));
  },
);

router.post(
  "/hostings/:id/companions",
  requirePermission("guest_hosting", "create"),
  validate({ params: IdParams }),
  validate({ body: CompanionBody }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف الفندق مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    const id = parseInt(req.params.id as string);
    if (isNaN(id)) {
      res.status(400).json({ error: "معرّف غير صالح", errorEn: "Invalid id" });
      return;
    }
    let body: ReturnType<typeof normalizeCompanionInput>;
    try {
      body = normalizeCompanionInput(req.body as Record<string, any>);
    } catch (error: any) {
      res
        .status(400)
        .json({ error: error.message || "Invalid companion data" });
      return;
    }

    const [companion] = await withTenant(propertyId, async (tenantDb) => {
      return await tenantDb
        .insert(hostingCompanionsTable)
        .values({
          hostingId: id,
          ...body,
        })
        .returning();
    });

    res.status(201).json(fmtCompanion(companion));
  },
);

router.delete(
  "/hostings/:id/companions/:companionId",
  requirePermission("guest_hosting", "delete"),
  validate({ params: IdCompanionIdParams }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف الفندق مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    const hostingId = parseInt(req.params.id as string);
    if (isNaN(hostingId)) {
      res.status(400).json({ error: "معرّف غير صالح", errorEn: "Invalid id" });
      return;
    }
    const companionId = parseInt(req.params.companionId as string);
    if (isNaN(companionId)) {
      res.status(400).json({
        error: "معرّف المرافق غير صالح",
        errorEn: "Invalid companion id",
      });
      return;
    }

    await withTenant(propertyId, async (tenantDb) => {
      await tenantDb
        .delete(hostingCompanionsTable)
        .where(
          and(
            eq(hostingCompanionsTable.id, companionId),
            eq(hostingCompanionsTable.hostingId, hostingId),
          ),
        );
    });

    res.sendStatus(204);
  },
);

export default router;
