import {
  DUPLICATE_STAY_ERROR,
  decidePolicy,
  evaluatePlacementPolicy,
  exceptionColumns,
  isDuplicateActiveStay,
} from "../lib/placement-policy.js";
import { Router } from "express";
import {
  withTenant,
  reservationsTable,
  roomsTable,
  assignmentsTable,
  profilesTable,
  buildingsTable,
} from "@workspace/db";
import { eq, and, sql, SQL, desc, ilike, ne, or, inArray } from "drizzle-orm";
import {
  CreateReservationBody,
  UpdateReservationBody,
  GetReservationParams,
  UpdateReservationParams,
  DeleteReservationParams,
  CheckinReservationParams,
  CheckinReservationBody,
  ListReservationsQueryParams,
} from "@workspace/api-zod";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";
import {
  getTenantId,
  su,
  userCanAccessProperty,
} from "../lib/request-utils.js";
import { roomStatusAfterCheckIn } from "../lib/room-status.js";
import {
  requirePermission,
  requireAnyPermission,
  hasPermission,
} from "../middlewares/permissions.js";
import { broadcastToProperty } from "../lib/websocket.js";
import {
  sendCheckInWhatsAppNotification,
  sendReservationConfirmationWhatsApp,
} from "../lib/whatsapp-engine.js";
import { findReservationAcrossAllProperties } from "../lib/cross-property-service.js";
import { buildReservationSearchConditions } from "../lib/search-helper.js";
import { validate } from "../middlewares/validate.js";
import {
  CommonListQuery,
  IdParams,
  ReservationCheckoutBody,
  SendWhatsAppBody,
} from "../validation/schemas.js";
import { zodErrorFields } from "../utils/error-response.js";

const router: Router = Router();

/**
 * The four reservation statuses in Arabic, for refusals that have to name the
 * status a person is looking at. The code stays English in errorEn.
 */
const RESERVATION_STATUS_AR: Record<string, string> = {
  UPCOMING: "قادم",
  CHECKED_IN: "مسكّن",
  COMPLETED: "منتهي",
  CANCELLED: "ملغي",
};

/**
 * Block a non-system-admin from acting on a reservation that lives in a hotel
 * they are not a member of. These handlers resolve the owning property from the
 * reservation id (findReservationAcrossAllProperties) when it is not in the
 * caller's own property, which would otherwise allow cross-hotel reads/writes.
 * Returns false (and sends 403) when denied.
 */
function assertResvPropertyAccess(
  req: any,
  res: any,
  propertyId: number,
): boolean {
  const authUser = req.authUser;
  if (!userCanAccessProperty(authUser, propertyId)) {
    res.status(403).json({
      error: "لا تملك صلاحية الوصول إلى حجز هذا العقار",
      errorEn: "Access denied to this reservation's hotel",
    });
    return false;
  }
  return true;
}

function toCamel(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    const camel = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    const dateFields = [
      "checkInDate",
      "checkOutDate",
      "actualCheckInDate",
      "actualCheckOutDate",
      "createdAt",
      "updatedAt",
    ];
    if (v instanceof Date) out[camel] = v.toISOString();
    else if (dateFields.includes(camel) && v == null) out[camel] = null;
    else out[camel] = v;
  }
  return out;
}

function fmtReservation(r: Record<string, any>) {
  if (!r) return r;
  return toCamel(r);
}

function cleanText(value: unknown, max = 250): string {
  return String(value ?? "")
    .trim()
    .slice(0, max);
}

router.get(
  "/reservations",
  requirePermission("reservations", "view"),
  validate({ query: CommonListQuery }),
  async (req, res) => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف العقار مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    const query = ListReservationsQueryParams.safeParse(req.query);
    const conditions: SQL[] = [];

    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(
      5000,
      Math.max(1, parseInt(req.query.limit as string) || 25),
    );
    const offset = (page - 1) * limit;
    const search = (req.query.search as string) || "";
    const excludeStatus = (req.query.excludeStatus as string) || "";

    if (query.success && query.data.status && query.data.status !== "all") {
      conditions.push(eq(reservationsTable.status, query.data.status));
    } else if (excludeStatus) {
      conditions.push(ne(reservationsTable.status, excludeStatus));
    }

    if (search.trim()) {
      const searchCond = buildReservationSearchConditions(search, {
        reservationsTable,
        roomsTable,
        buildingsTable,
      });
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const { data, total } = await withTenant(propertyId, async (tenantDb) => {
      let countQuery = tenantDb
        .select({ count: sql<number>`count(*)` })
        .from(reservationsTable)
        .leftJoin(roomsTable, eq(reservationsTable.roomId, roomsTable.id))
        .leftJoin(
          buildingsTable,
          eq(roomsTable.buildingId, buildingsTable.id),
        ) as any;
      if (conditions.length > 0)
        countQuery = countQuery.where(and(...conditions));
      const countResult = await countQuery;
      const totalCount = Number(countResult[0]?.count ?? 0);

      let baseQuery = tenantDb
        .select({
          id: reservationsTable.id,
          roomId: reservationsTable.roomId,
          roomType: reservationsTable.roomType,
          roomNumber: roomsTable.roomNumber,
          buildingId: roomsTable.buildingId,
          buildingName: buildingsTable.name,
          firstName: reservationsTable.firstName,
          lastName: reservationsTable.lastName,
          checkInDate: reservationsTable.checkInDate,
          checkOutDate: reservationsTable.checkOutDate,
          notes: reservationsTable.notes,
          guestIdCardNumber: reservationsTable.guestIdCardNumber,
          guestPhone: reservationsTable.guestPhone,
          jobTitle: reservationsTable.jobTitle,
          department: reservationsTable.department,
          nationality: reservationsTable.nationality,
          gender: reservationsTable.gender,
          profileCode: reservationsTable.profileCode,
          level: reservationsTable.level,
          bedNumber: reservationsTable.bedNumber,
          status: reservationsTable.status,
          employmentType: sql<string>`COALESCE(NULLIF(${reservationsTable.employmentType}, ''), ${profilesTable.employmentType}, 'INTERNAL')`,
          companyName: sql<string>`COALESCE(NULLIF(${reservationsTable.companyName}, ''), ${profilesTable.companyName}, '')`,
          createdAt: reservationsTable.createdAt,
        })
        .from(reservationsTable)
        .leftJoin(roomsTable, eq(reservationsTable.roomId, roomsTable.id))
        .leftJoin(buildingsTable, eq(roomsTable.buildingId, buildingsTable.id))
        .leftJoin(
          profilesTable,
          or(
            and(
              ne(reservationsTable.profileCode, ""),
              eq(reservationsTable.profileCode, profilesTable.profileId),
            ),
            and(
              ne(reservationsTable.guestIdCardNumber, ""),
              eq(reservationsTable.guestIdCardNumber, profilesTable.nationalId),
            ),
          ),
        )
        .orderBy(desc(reservationsTable.createdAt), desc(reservationsTable.id))
        .limit(limit)
        .offset(offset) as any;
      if (conditions.length > 0)
        baseQuery = baseQuery.where(and(...conditions));

      const rows = await baseQuery;
      return { data: rows, total: totalCount };
    });

    res.json({
      data: data.map((r: any) => fmtReservation({ ...r, propertyId })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page < Math.ceil(total / limit),
        hasPrevPage: page > 1,
      },
    });
  },
);

router.post(
  "/reservations",
  requirePermission("reservations", "create"),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف العقار مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    const parsed = CreateReservationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ...zodErrorFields(parsed.error, req) });
      return;
    }

    const body = req.body as any;

    try {
      const result = await withTenant(propertyId, async (tenantDb) => {
        const nat = cleanText(body.nationality, 120);
        const gen = cleanText(body.gender, 20);
        const code = cleanText(body.profileCode, 80);
        const lvl = cleanText(body.level, 80);
        const fn = cleanText(body.firstName, 120);
        const ln = cleanText(body.lastName, 120);
        const phone = cleanText(body.guestPhone, 80);
        const idNum = cleanText(body.guestIdCardNumber, 120);
        const dept = cleanText(body.department, 120);
        const jt = cleanText(body.jobTitle, 120);
        const rt = cleanText(body.roomType, 80);
        const notes = cleanText(body.notes, 2000);
        const empType =
          cleanText(body.employmentType, 50) ||
          (cleanText(body.department, 120) === "طرف ثالث"
            ? "THIRD_PARTY"
            : "INTERNAL");
        const compName = cleanText(body.companyName, 200) || "";

        const rId = body.roomId ? parseInt(body.roomId) : null;
        const bedNum = body.bedNumber ? String(body.bedNumber) : null;

        // ── 0. منع تكرار الحجز (Duplicate Reservation Protection) ─────────────
        const checkIn = body.checkInDate
          ? String(body.checkInDate).slice(0, 10)
          : null;
        if (checkIn) {
          const duplicateConditions: SQL[] = [];
          if (code) {
            duplicateConditions.push(eq(reservationsTable.profileCode, code));
          }
          if (idNum) {
            duplicateConditions.push(
              eq(reservationsTable.guestIdCardNumber, idNum),
            );
          }
          if (fn && ln) {
            duplicateConditions.push(
              and(
                ilike(reservationsTable.firstName, fn),
                ilike(reservationsTable.lastName, ln),
              )!,
            );
          }

          if (duplicateConditions.length > 0) {
            const existingRes = await tenantDb
              .select({
                id: reservationsTable.id,
                status: reservationsTable.status,
                checkInDate: reservationsTable.checkInDate,
              })
              .from(reservationsTable)
              .where(
                and(
                  or(...duplicateConditions),
                  eq(reservationsTable.checkInDate, checkIn),
                  inArray(reservationsTable.status, [
                    "UPCOMING",
                    "CONFIRMED",
                    "PENDING",
                  ]),
                ),
              )
              .limit(1);

            if (existingRes.length > 0) {
              return {
                error: `يوجد حجز نشط مسبقاً لهذا النزيل بنفس تاريخ الوصول (${checkIn}). لا يمكن إنشاء حجز مكرر.`,
                code: "RESERVATION_DUPLICATE",
                status: 409,
              };
            }
          }
        }

        if (rId && bedNum && bedNum !== "ALL" && checkIn) {
          const [existingBedRes] = await tenantDb
            .select({
              id: reservationsTable.id,
              firstName: reservationsTable.firstName,
              lastName: reservationsTable.lastName,
            })
            .from(reservationsTable)
            .where(
              and(
                eq(reservationsTable.roomId, rId),
                eq(reservationsTable.bedNumber, bedNum),
                eq(reservationsTable.checkInDate, checkIn),
                inArray(reservationsTable.status, [
                  "UPCOMING",
                  "CONFIRMED",
                  "PENDING",
                ]),
              ),
            )
            .limit(1);

          if (existingBedRes) {
            return {
              error: `السرير رقم ${bedNum} في هذه الغرفة محجوز بالفعل لنفس تاريخ الوصول للنزيل (${existingBedRes.firstName} ${existingBedRes.lastName}).`,
              code: "BED_ALREADY_RESERVED",
              status: 409,
            };
          }

          // فحص التسكين النشط على نفس السرير
          const [existingActiveBed] = await tenantDb
            .select({
              id: assignmentsTable.id,
              firstName: profilesTable.firstName,
              lastName: profilesTable.lastName,
            })
            .from(assignmentsTable)
            .leftJoin(
              profilesTable,
              eq(assignmentsTable.profileId, profilesTable.id),
            )
            .where(
              and(
                eq(assignmentsTable.roomId, rId),
                eq(assignmentsTable.bedNumber, parseInt(bedNum)),
                eq(assignmentsTable.status, "ACTIVE"),
              ),
            )
            .limit(1);

          if (existingActiveBed) {
            return {
              error: `السرير رقم ${bedNum} مشغول حالياً بالموظف (${existingActiveBed.firstName || ""} ${existingActiveBed.lastName || ""}) ومقيم بالسكن. لا يمكن اختياره.`,
              code: "BED_ALREADY_OCCUPIED",
              status: 409,
            };
          }
        }

        // ── فحص التسكين في غرفة بها شخص بمفرده أو حجز غرفة كاملة ───────────
        if (rId) {
          const [roomData] = await tenantDb
            .select({
              capacity: roomsTable.capacity,
              currentOccupancy: roomsTable.currentOccupancy,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, rId))
            .limit(1);

          if (roomData && roomData.capacity > 1) {
            const activeInRoom = await tenantDb
              .select({ id: assignmentsTable.id })
              .from(assignmentsTable)
              .where(
                and(
                  eq(assignmentsTable.roomId, rId),
                  eq(assignmentsTable.status, "ACTIVE"),
                ),
              );
            const effOcc = Math.max(
              roomData.currentOccupancy ?? 0,
              activeInRoom.length,
            );
            const authUser = (req as any).authUser || (req as any).user;
            const sInfo = su(req);
            const userRole = (
              authUser?.roles?.[0] ||
              sInfo.userRole ||
              ""
            ).toLowerCase();
            const userPerms: string[] = Array.isArray(authUser?.permissions)
              ? authUser.permissions
              : [];
            const hasOverridePerm =
              [
                "super_admin",
                "system_admin",
                "admin",
                "housing_manager",
                "manager",
              ].includes(userRole) ||
              userPerms.includes("reservations.override_single_occupancy") ||
              userPerms.includes("accommodation.override_single_occupancy") ||
              (authUser &&
                (hasPermission(
                  authUser,
                  "reservations",
                  "override_single_occupancy",
                ) ||
                  hasPermission(
                    authUser,
                    "accommodation",
                    "override_single_occupancy",
                  )));

            if (effOcc === 1 && !hasOverridePerm) {
              return {
                error:
                  "هذه الغرفة يشغلها شخص بمفرده وبها أسِرّة شاغرة. حجز سرير إضافي بها يتطلب صلاحية إدارية استثنائية (override_single_occupancy).",
                code: "PERMISSION_DENIED_SINGLE_OCCUPANCY",
                status: 403,
              };
            }

            if (bedNum === "ALL" && !hasOverridePerm) {
              return {
                error:
                  "حجز غرفة متعددة الأسِرّة بالكامل لشخص واحد يتطلب صلاحية إدارية استثنائية (override_single_occupancy).",
                code: "PERMISSION_DENIED_ENTIRE_ROOM",
                status: 403,
              };
            }
          }
        }

        // ── A room cannot be sold twice for the same night ──────────────────
        // The availability read already says which rooms are free; this is the
        // same rule enforced at the moment of booking, so a screen and the API
        // cannot disagree about whether a room is taken. A night is taken when
        // a stay covers it: a guest leaving on the 20th frees the 20th.
        if (rId && checkIn) {
          const wantedFrom = checkIn;
          const wantedTo = body.checkOutDate
            ? String(body.checkOutDate).slice(0, 10)
            : checkIn;
          if (wantedTo > wantedFrom) {
            const clash = (await tenantDb.execute(sql`
              SELECT 'reservation' AS kind,
                     first_name || ' ' || last_name AS guest,
                     check_in_date AS from_date, check_out_date AS to_date
                FROM reservations
               WHERE room_id = ${rId}
                 AND status NOT IN ('CANCELLED','CANCELED','NO_SHOW','CHECKED_OUT')
                 AND check_in_date < ${wantedTo}
                 AND COALESCE(NULLIF(check_out_date, ''), check_in_date) > ${wantedFrom}
              UNION ALL
              SELECT 'folio' AS kind, guest_name AS guest,
                     check_in_date AS from_date, check_out_date AS to_date
                FROM folios
               WHERE room_id = ${rId} AND status = 'open'
                 AND check_in_date < ${wantedTo}
                 AND COALESCE(NULLIF(check_out_date, ''), check_in_date) > ${wantedFrom}
              LIMIT 1`)) as any;
            const clashRows: any[] = Array.isArray(clash)
              ? clash
              : (clash?.rows ?? []);
            const held = clashRows[0];
            if (held) {
              const [roomRow] = await tenantDb
                .select({ roomNumber: roomsTable.roomNumber })
                .from(roomsTable)
                .where(eq(roomsTable.id, rId))
                .limit(1);
              const roomLabel = roomRow?.roomNumber ?? String(rId);
              return {
                error: `الغرفة ${roomLabel} محجوزة بالفعل من ${String(held.from_date).slice(0, 10)} إلى ${String(held.to_date).slice(0, 10)} للنزيل ${held.guest}. اختر غرفة أخرى أو مدى آخر.`,
                errorEn: `Room ${roomLabel} is already held from ${String(held.from_date).slice(0, 10)} to ${String(held.to_date).slice(0, 10)} by ${held.guest}. Choose another room or another range.`,
                code: "ROOM_DOUBLE_BOOKED",
                status: 409,
              };
            }
          }
        }

        let finalNotes = notes;
        if (bedNum === "ALL") {
          finalNotes = `[حجز الغرفة بالكامل] ${finalNotes}`.trim();
        } else if (bedNum) {
          finalNotes = `[سرير رقم: ${bedNum}] ${finalNotes}`.trim();
        }

        const insertRes = (await tenantDb.execute(sql`
        INSERT INTO reservations
          (room_id, first_name, last_name, room_type, check_in_date, check_out_date,
           notes, guest_id_card_number, guest_phone, job_title, department,
           status, nationality, gender, profile_code, level, employment_type, company_name)
        VALUES
          (${rId}, ${fn}, ${ln}, ${rt}, ${body.checkInDate ?? null}, ${body.checkOutDate ?? null},
           ${finalNotes}, ${idNum}, ${phone}, ${jt}, ${dept},
           'UPCOMING', ${nat}, ${gen}, ${code}, ${lvl}, ${empType}, ${compName})
        RETURNING *
      `)) as any;
        const rows = Array.isArray(insertRes)
          ? insertRes
          : (insertRes?.rows ?? []);
        return rows[0] ? toCamel(rows[0]) : null;
      });

      if (!result) {
        res
          .status(500)
          .json({ error: "تعذر حفظ الحجز", errorEn: "Insert failed" });
        return;
      }

      // Audit: who created it. Best effort and outside the insert so a tenant
      // schema that has not run the audit migration yet cannot break booking.
      if (!("error" in result && result.error) && (result as any).id) {
        try {
          await withTenant(propertyId, async (tenantDb) => {
            await tenantDb.execute(
              sql`UPDATE reservations SET created_by = ${su(req).username ?? null}
                   WHERE id = ${Number((result as any).id)}`,
            );
          });
        } catch {
          /* audit columns not migrated yet */
        }
      }

      if ("error" in result && result.error) {
        res
          .status(result.status || 400)
          .json({ error: result.error, code: result.code });
        return;
      }

      const guestFullName =
        `${result.firstName ?? ""} ${result.lastName ?? ""}`.trim() || "Guest";
      const s = su(req);
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `حجز جديد للضيف: ${guestFullName}`,
        actionType: "CREATE",
        module: "reservations",
        entityType: "reservation",
        entityId: result.id,
        details: `Check-in: ${result.checkInDate}, Check-out: ${result.checkOutDate}`,
      });
      broadcastToProperty(propertyId, {
        module: "reservations",
        action: "created",
        entityId: result.id,
      });
      broadcastToProperty(propertyId, { module: "dashboard", action: "sync" });

      // ── إرسال تأكيد الحجز عبر الواتساب تلقائياً ──────────────
      sendReservationConfirmationWhatsApp({
        propertyId,
        reservationId: result.id,
        phoneOverride: body.guestPhone,
      }).catch((err) => {
        logger.warn(
          { err },
          "[POST /reservations] WhatsApp confirmation dispatch warning",
        );
      });

      res.status(201).json({ ...result, propertyId });
    } catch (err: any) {
      logger.error({ err }, "[POST /reservations] error");
      res.status(500).json({
        error: "تعذر إنشاء الحجز",
        errorEn: "Failed to create reservation",
      });
    }
  },
);

router.get(
  "/reservations/:id",
  requirePermission("reservations", "view"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const params = GetReservationParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ ...zodErrorFields(params.error, req) });
        return;
      }

      let reservation: any = null;
      if (propertyId) {
        const [found] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select()
            .from(reservationsTable)
            .where(eq(reservationsTable.id, params.data.id));
        });
        if (found) reservation = found;
      }

      if (!reservation) {
        const cross = await findReservationAcrossAllProperties(params.data.id);
        if (cross) {
          reservation = cross.reservation;
          propertyId = cross.propertyId;
        }
      }

      if (!reservation) {
        res
          .status(404)
          .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
        return;
      }

      if (!assertResvPropertyAccess(req, res, propertyId)) return;

      res.json({
        ...fmtReservation(reservation),
        propertyId,
      });
    } catch (err: any) {
      logger.error({ err }, "[GET /reservations/:id] error");
      res.status(500).json({
        error: "تعذر تحميل الحجز",
        errorEn: "Failed to fetch reservation",
      });
    }
  },
);

router.patch(
  "/reservations/:id",
  requirePermission("reservations", "edit"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const params = UpdateReservationParams.safeParse(req.params);
      const parsed = UpdateReservationBody.safeParse(req.body);
      if (!params.success || !parsed.success) {
        res
          .status(400)
          .json({ error: "طلب غير صالح", errorEn: "Invalid request" });
        return;
      }

      let existingReservation: any = null;
      if (propertyId) {
        const [found] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: reservationsTable.id })
            .from(reservationsTable)
            .where(eq(reservationsTable.id, params.data.id));
        });
        if (found) existingReservation = found;
      }

      if (!existingReservation) {
        const cross = await findReservationAcrossAllProperties(params.data.id);
        if (cross) {
          existingReservation = cross.reservation;
          propertyId = cross.propertyId;
        }
      }

      if (!existingReservation || !propertyId) {
        res
          .status(404)
          .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
        return;
      }

      if (!assertResvPropertyAccess(req, res, propertyId)) return;

      const body = req.body as any;
      const updateData: Record<string, any> = { ...parsed.data };
      if (body.firstName !== undefined)
        updateData.firstName = cleanText(body.firstName, 120);
      if (body.lastName !== undefined)
        updateData.lastName = cleanText(body.lastName, 120);
      if (body.guestIdCardNumber !== undefined)
        updateData.guestIdCardNumber = cleanText(body.guestIdCardNumber, 120);
      if (body.guestPhone !== undefined)
        updateData.guestPhone = cleanText(body.guestPhone, 80);
      if (body.department !== undefined)
        updateData.department = cleanText(body.department, 120);
      if (body.jobTitle !== undefined)
        updateData.jobTitle = cleanText(body.jobTitle, 120);
      if (body.nationality !== undefined)
        updateData.nationality = cleanText(body.nationality, 120);
      if (body.gender !== undefined)
        updateData.gender = cleanText(body.gender, 20);
      if (body.level !== undefined)
        updateData.level = cleanText(body.level, 80);
      if (body.employmentType !== undefined)
        updateData.employmentType = cleanText(body.employmentType, 50);
      if (body.companyName !== undefined)
        updateData.companyName = cleanText(body.companyName, 200);
      if (body.roomId !== undefined)
        updateData.roomId = body.roomId ? Number(body.roomId) : null;
      if (body.bedNumber !== undefined)
        updateData.bedNumber = String(body.bedNumber ?? "");
      if (body.roomType !== undefined)
        updateData.roomType = body.roomType ? String(body.roomType) : null;
      if (body.status !== undefined) updateData.status = String(body.status);

      const [updated] = await withTenant(propertyId, async (tenantDb) => {
        const [res] = await tenantDb
          .update(reservationsTable)
          .set(updateData)
          .where(eq(reservationsTable.id, params.data.id))
          .returning();

        if (
          res &&
          (body.employmentType !== undefined || body.companyName !== undefined)
        ) {
          const pUpdate: Record<string, any> = {};
          if (body.employmentType !== undefined)
            pUpdate.employmentType = cleanText(body.employmentType, 50);
          if (body.companyName !== undefined)
            pUpdate.companyName = cleanText(body.companyName, 200);

          if (res.profileCode) {
            await tenantDb
              .update(profilesTable)
              .set(pUpdate)
              .where(eq(profilesTable.profileId, res.profileCode));
          } else if (res.guestIdCardNumber) {
            await tenantDb
              .update(profilesTable)
              .set(pUpdate)
              .where(eq(profilesTable.nationalId, res.guestIdCardNumber));
          }
        }
        return [res];
      });

      if (!updated) {
        res
          .status(404)
          .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
        return;
      }
      broadcastToProperty(propertyId, {
        module: "reservations",
        action: "updated",
        entityId: updated.id,
      });
      broadcastToProperty(propertyId, { module: "dashboard", action: "sync" });
      res.json({
        ...fmtReservation(updated),
        propertyId,
      });
    } catch (err: any) {
      logger.error({ err }, "[PATCH /reservations/:id] error");
      res.status(500).json({
        error: "تعذر تحديث الحجز",
        errorEn: "Failed to update reservation",
      });
    }
  },
);

router.delete(
  "/reservations/:id",
  requirePermission("reservations", "delete"),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    try {
      let propertyId = getTenantId(req);
      const params = DeleteReservationParams.safeParse(req.params);
      if (!params.success) {
        res.status(400).json({ ...zodErrorFields(params.error, req) });
        return;
      }

      let existing: any = null;
      if (propertyId) {
        const [r] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select()
            .from(reservationsTable)
            .where(eq(reservationsTable.id, params.data.id));
        });
        if (r) existing = r;
      }

      if (!existing) {
        const cross = await findReservationAcrossAllProperties(params.data.id);
        if (cross) {
          existing = cross.reservation;
          propertyId = cross.propertyId;
        }
      }

      if (!existing || !propertyId) {
        res
          .status(404)
          .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
        return;
      }

      if (!assertResvPropertyAccess(req, res, propertyId)) return;

      await withTenant(propertyId, async (tenantDb) => {
        await tenantDb
          .delete(reservationsTable)
          .where(eq(reservationsTable.id, params.data.id));
      });

      if (existing) {
        const s = su(req);
        await logActivity({
          req,
          propertyId,
          username: s.username,
          userId: s.userId,
          userRole: s.userRole,
          action: `حذف حجز الضيف: ${(existing as any).guestName ?? existing.firstName}`,
          actionType: "DELETE",
          module: "reservations",
          entityType: "reservation",
          entityId: existing.id,
          severity: "warning",
        });
        broadcastToProperty(propertyId, {
          module: "reservations",
          action: "deleted",
          entityId: existing.id,
        });
        broadcastToProperty(propertyId, {
          module: "dashboard",
          action: "sync",
        });
      }
      res.sendStatus(204);
    } catch (err: any) {
      logger.error({ err }, "[DELETE /reservations/:id] error");
      res.status(500).json({
        error: "تعذر حذف الحجز",
        errorEn: "Failed to delete reservation",
      });
    }
  },
);

/** Thrown inside the check-in transaction to refuse it and roll it back. */
class CheckinRefused extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super("check-in refused");
  }
}

router.post(
  "/reservations/:id/checkin",
  requireAnyPermission(["reservations", "checkin"], ["reservations", "edit"]),
  validate({ params: IdParams }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    const params = CheckinReservationParams.safeParse(req.params);
    const parsed = CheckinReservationBody.safeParse(req.body);
    if (!params.success || !parsed.success) {
      res
        .status(400)
        .json({ error: "طلب غير صالح", errorEn: "Invalid request" });
      return;
    }

    try {
      const resId = params.data.id;
      const roomId = parsed.data.roomId;
      const cin = parsed.data.actualCheckInDate ?? new Date().toISOString();

      if (propertyId) {
        const [exists] = await withTenant(propertyId, async (tenantDb) => {
          return await tenantDb
            .select({ id: reservationsTable.id })
            .from(reservationsTable)
            .where(eq(reservationsTable.id, resId))
            .limit(1);
        });
        if (!exists) {
          const cross = await findReservationAcrossAllProperties(resId);
          if (cross) propertyId = cross.propertyId;
        }
      } else {
        const cross = await findReservationAcrossAllProperties(resId);
        if (cross) propertyId = cross.propertyId;
      }

      if (!propertyId) {
        res
          .status(404)
          .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
        return;
      }

      if (!assertResvPropertyAccess(req, res, propertyId)) return;

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [current] = await tenantDb
          .select()
          .from(reservationsTable)
          .where(eq(reservationsTable.id, resId))
          .limit(1);

        if (!current) return { notFound: true } as const;
        if (current.status !== "UPCOMING") {
          return { conflict: true, status: current.status } as const;
        }

        // Lock the room: two check-ins cannot take its last bed at once.
        const [room] = await tenantDb
          .select({
            id: roomsTable.id,
            roomNumber: roomsTable.roomNumber,
            currentOccupancy: roomsTable.currentOccupancy,
            capacity: roomsTable.capacity,
            status: roomsTable.status,
          })
          .from(roomsTable)
          .where(eq(roomsTable.id, roomId))
          .limit(1)
          .for("update");

        if (!room) return { roomNotFound: true } as const;
        if (room.currentOccupancy >= room.capacity) {
          return { roomFull: true, capacity: room.capacity } as const;
        }

        // Same room checks as a normal check-in (POST /assignments).
        if (
          [
            "maintenance",
            "out_of_service",
            "out_of_order",
            "oos",
            "ooo",
          ].includes(String(room.status ?? "").toLowerCase())
        ) {
          throw new CheckinRefused(400, {
            error: `لا يمكن التسكين في هذه الغرفة لأنها غير صالحة للسكن حالياً (الحالة: ${room.status}).`,
            errorEn: `This room cannot be used right now (status: ${room.status}).`,
            code: "ROOM_NOT_ELIGIBLE",
          });
        }
        const roomActive = await tenantDb
          .select({
            bedNumber: assignmentsTable.bedNumber,
            isEntireRoom: assignmentsTable.isEntireRoom,
          })
          .from(assignmentsTable)
          .where(
            and(
              eq(assignmentsTable.roomId, roomId),
              eq(assignmentsTable.status, "ACTIVE"),
            ),
          );
        if (roomActive.some((a) => a.isEntireRoom)) {
          throw new CheckinRefused(409, {
            error:
              "هذه الغرفة مخصصة بالكامل لموظف آخر ولا يمكن تسكين أي شخص إضافي عليها.",
            errorEn: "This room is booked entirely by another resident.",
            code: "ROOM_ENTIRE_OCCUPIED",
          });
        }

        // 1. Find or create profile
        let profile: any = null;
        const pCode = (current as any).profileCode;
        if (pCode) {
          const [p] = await tenantDb
            .select()
            .from(profilesTable)
            .where(eq(profilesTable.profileId, pCode))
            .limit(1);
          if (p) profile = p;
        }
        if (!profile && current.guestIdCardNumber) {
          const [p] = await tenantDb
            .select()
            .from(profilesTable)
            .where(eq(profilesTable.nationalId, current.guestIdCardNumber))
            .limit(1);
          if (p) profile = p;
        }
        if (!profile && current.firstName && current.lastName) {
          const [p] = await tenantDb
            .select()
            .from(profilesTable)
            .where(
              and(
                ilike(profilesTable.firstName, current.firstName.trim()),
                ilike(profilesTable.lastName, current.lastName.trim()),
              ),
            )
            .limit(1);
          if (p) profile = p;
        }

        // 2. Prevent checking in if the person is ALREADY actively residing in another room!
        if (profile) {
          const [activeAssignment] = await tenantDb
            .select({
              id: assignmentsTable.id,
              roomId: assignmentsTable.roomId,
              roomNumber: roomsTable.roomNumber,
            })
            .from(assignmentsTable)
            .leftJoin(roomsTable, eq(assignmentsTable.roomId, roomsTable.id))
            .where(
              and(
                eq(assignmentsTable.profileId, profile.id),
                eq(assignmentsTable.status, "ACTIVE"),
              ),
            )
            .limit(1);

          if (activeAssignment) {
            return {
              alreadyAssigned: true,
              profileName: `${profile.firstName} ${profile.lastName}`,
              roomNumber:
                activeAssignment.roomNumber ?? activeAssignment.roomId,
            } as const;
          }
        }

        // 3. Create profile if it didn't exist
        if (!profile) {
          const isTP =
            (current as any).employmentType === "THIRD_PARTY" ||
            current.department === "طرف ثالث";
          const newProfileId =
            pCode ||
            `${isTP ? "TP" : "EMP"}-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;
          const [created] = await tenantDb
            .insert(profilesTable)
            .values({
              profileId: newProfileId,
              firstName: current.firstName.trim(),
              lastName: current.lastName.trim(),
              nationalId: current.guestIdCardNumber || "",
              phone: current.guestPhone || "",
              department: current.department || (isTP ? "طرف ثالث" : ""),
              jobTitle: current.jobTitle || "",
              nationality: (current as any).nationality || "",
              gender: (current as any).gender || "M",
              hireDate:
                current.checkInDate || new Date().toISOString().split("T")[0],
              status: "ACTIVE",
              employmentType: isTP
                ? "THIRD_PARTY"
                : (current as any).employmentType || "INTERNAL",
              companyName: (current as any).companyName || "",
            } as any)
            .returning();
          profile = created;
        } else {
          await tenantDb
            .update(profilesTable)
            .set({
              status: "ACTIVE",
              ...((current as any).employmentType
                ? { employmentType: (current as any).employmentType }
                : {}),
              ...((current as any).companyName
                ? { companyName: (current as any).companyName }
                : {}),
              ...(!profile.phone && current.guestPhone
                ? { phone: current.guestPhone.trim() }
                : {}),
            })
            .where(eq(profilesTable.id, profile.id));
          if (!profile.phone && current.guestPhone) {
            profile.phone = current.guestPhone.trim();
          }
        }

        const isEntireRoom = Boolean(
          current.notes?.includes("[حجز الغرفة بالكامل]") ||
          current.notes?.includes("[تسكين الغرفة بالكامل]") ||
          (current as any).isEntireRoom,
        );
        const bedMatch = current.notes?.match(/\[سرير رقم:?\s*(\d+)\]/);
        if (isEntireRoom && roomActive.length > 0) {
          throw new CheckinRefused(409, {
            error: `لا يمكن تخصيص الغرفة بالكامل لوجود مقيمين حاليين بها (${roomActive.length}).`,
            errorEn: `The room cannot be booked entirely while ${roomActive.length} resident(s) live in it.`,
            code: "ROOM_NOT_EMPTY_FOR_ENTIRE",
          });
        }
        const takenBeds = new Set(
          roomActive.map((a) => Number(a.bedNumber)).filter(Boolean),
        );
        let bed: number | null = bedMatch ? parseInt(bedMatch[1]) : null;
        if (isEntireRoom) {
          bed = bed ?? 1;
        } else if (bed != null) {
          if (bed < 1 || bed > room.capacity) {
            throw new CheckinRefused(400, {
              error: `رقم السرير ${bed} غير موجود في الغرفة (عدد الأسرة ${room.capacity}).`,
              errorEn: `Bed ${bed} does not exist in this room (${room.capacity} beds).`,
              code: "INVALID_BED",
            });
          }
          if (takenBeds.has(bed)) {
            throw new CheckinRefused(409, {
              error: `السرير رقم ${bed} مشغول حالياً. اختار سرير تاني.`,
              errorEn: `Bed ${bed} is already taken. Pick another bed.`,
              code: "BED_TAKEN",
            });
          }
        } else {
          // No bed chosen: the first free one (never a bed someone holds).
          for (let b = 1; b <= room.capacity; b++) {
            if (!takenBeds.has(b)) {
              bed = b;
              break;
            }
          }
          if (bed == null) {
            return { roomFull: true, capacity: room.capacity } as const;
          }
        }

        // Housing policy (same rules as the screens). A refusal rolls back
        // the whole check-in, including a profile created above.
        const policy = decidePolicy(
          req,
          await evaluatePlacementPolicy(tenantDb, {
            profileId: profile.id,
            roomId,
            isEntireRoom,
          }),
          req.body,
        );
        if (!policy.ok) {
          throw new CheckinRefused(policy.status, policy.body);
        }
        const policyCols = exceptionColumns(policy.exception);

        const newOccupancy = isEntireRoom
          ? room.capacity
          : Math.min(room.capacity, room.currentOccupancy + 1);

        // 4. Update room occupancy (a room with a resident is occupied;
        //    one still waiting for cleaning stays flagged)
        await tenantDb
          .update(roomsTable)
          .set({
            currentOccupancy: newOccupancy,
            status: roomStatusAfterCheckIn(room.status),
          })
          .where(eq(roomsTable.id, roomId));

        // 5. Create ACTIVE assignment in assignmentsTable (So he appears in In-House!)
        const [assignment] = await tenantDb
          .insert(assignmentsTable)
          .values({
            profileId: profile.id,
            roomId: roomId,
            bedNumber: bed,
            isEntireRoom: isEntireRoom,
            checkInDate: String(cin),
            expectedCheckOutDate: current.checkOutDate || null,
            status: "ACTIVE",
            hasPolicyException: policyCols.hasPolicyException,
            policyExceptionReason: policyCols.policyExceptionReason,
            policyApprovedBy: policyCols.policyApprovedBy,
            notes: [
              policyCols.notePrefix || null,
              `حجز رقم #${current.id}${current.notes ? ` - ${current.notes}` : ""}`,
            ]
              .filter(Boolean)
              .join(" "),
          })
          .returning();

        // 6. Update reservation status to CHECKED_IN
        const [updated] = await tenantDb
          .update(reservationsTable)
          .set({ status: "CHECKED_IN", roomId, checkInDate: String(cin) })
          .where(eq(reservationsTable.id, resId))
          .returning();

        return {
          data: updated,
          assignment,
          profile,
          room,
          policyException: policy.exception,
          policyWarnings: policy.warnings,
        } as const;
      }).catch((err) => {
        if (err instanceof CheckinRefused) return { refused: err } as const;
        if (isDuplicateActiveStay(err)) {
          return {
            refused: new CheckinRefused(409, DUPLICATE_STAY_ERROR),
          } as const;
        }
        throw err;
      });

      if ("refused" in result) {
        res.status(result.refused.status).json(result.refused.body);
        return;
      }

      if ("notFound" in result) {
        res
          .status(404)
          .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
        return;
      }
      if ("conflict" in result) {
        res.status(409).json({
          error: `لا يمكن تسجيل الدخول، حالة الحجز ${RESERVATION_STATUS_AR[result.status ?? ""] ?? "غير معروفة"} والمطلوب حجز لم يصل بعد`,
          errorEn: `Cannot check in: reservation is "${result.status}", expected "UPCOMING"`,
        });
        return;
      }
      if ("roomNotFound" in result) {
        res
          .status(404)
          .json({ error: "الغرفة غير موجودة", errorEn: "Room not found" });
        return;
      }
      if ("roomFull" in result) {
        res.status(409).json({
          error: `الغرفة ممتلئة بالكامل، لا يوجد سرير شاغر فيها`,
          errorEn: `Room is full (capacity ${result.capacity})`,
        });
        return;
      }
      if ("alreadyAssigned" in result) {
        res.status(409).json({
          error: `الموظف (${result.profileName}) مسكّن بالفعل في الغرفة #${result.roomNumber}. لا يمكن تسكينه مرتين دون تسجيل خروجه أولاً أو عمل روم موف.`,
          code: "PROFILE_ALREADY_ASSIGNED",
        });
        return;
      }

      const updated = result.data;
      const s = su(req);
      const guestName =
        `${updated.firstName ?? ""} ${updated.lastName ?? ""}`.trim() ||
        "Guest";
      const roomNum = result.room?.roomNumber ?? "";
      await logActivity({
        req,
        propertyId,
        username: s.username,
        userId: s.userId,
        userRole: s.userRole,
        action: `تسجيل وصول وتسكين الضيف: ${guestName} في الغرفة رقم ${roomNum}`,
        actionType: "CHECKIN",
        module: "reservations",
        entityType: "reservation",
        entityId: updated.id,
        details: {
          roomNumber: roomNum,
          roomId,
          guestName,
          checkInDate: updated.checkInDate,
          checkOutDate: updated.checkOutDate,
          performedBy: s.username,
          performedByRole: s.userRole,
          policyException: result.policyException ?? undefined,
          policyWarnings: result.policyWarnings?.length
            ? result.policyWarnings.map((v) => v.code)
            : undefined,
        },
      });

      broadcastToProperty(propertyId, {
        module: "reservations",
        action: "checkin",
        entityId: updated.id,
      });
      broadcastToProperty(propertyId, {
        module: "assignments",
        action: "created",
        entityId: result.assignment.id,
      });
      broadcastToProperty(propertyId, {
        module: "accommodation",
        action: "created",
        entityId: result.assignment.id,
      });
      broadcastToProperty(propertyId, {
        module: "rooms",
        action: "updated",
        entityId: roomId,
      });
      broadcastToProperty(propertyId, {
        module: "housing",
        action: "updated",
        entityId: roomId,
      });
      broadcastToProperty(propertyId, {
        module: "profiles",
        action: "updated",
        entityId: result.profile.id,
      });
      broadcastToProperty(propertyId, { module: "dashboard", action: "sync" });

      // ── WhatsApp Welcome & Check-in Notification ─────────────────────────
      sendCheckInWhatsAppNotification({
        propertyId,
        profileId: result.profile.id,
        roomId: roomId,
        bedId: result.assignment?.bedNumber || null,
        startDate: updated.checkInDate,
      }).catch((err) => {
        logger.error(
          { err },
          "[WhatsApp Hook] Error sending check-in notification from reservation",
        );
      });

      res.status(201).json({
        ...updated,
        propertyId,
        assignment: result.assignment,
        profile: result.profile,
        room: result.room,
      });
    } catch (err: any) {
      logger.error({ err }, "[POST /reservations/:id/checkin] error");
      res
        .status(500)
        .json({ error: "تعذر تسجيل الدخول", errorEn: "Check-in failed" });
    }
  },
);

router.patch(
  "/reservations/:id/checkout",
  requireAnyPermission(
    ["reservations", "checkout"],
    ["reservations", "edit"],
    ["accommodation", "checkout"],
    ["accommodation", "edit"],
  ),
  validate({ params: IdParams }),
  validate({ body: ReservationCheckoutBody }),
  async (req, res): Promise<void> => {
    let propertyId = getTenantId(req);
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) {
      res.status(400).json({ error: "معرّف غير صالح", errorEn: "Invalid id" });
      return;
    }

    if (propertyId) {
      const [exists] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select({ id: reservationsTable.id })
          .from(reservationsTable)
          .where(eq(reservationsTable.id, id))
          .limit(1);
      });
      if (!exists) {
        const cross = await findReservationAcrossAllProperties(id);
        if (cross) propertyId = cross.propertyId;
      }
    } else {
      const cross = await findReservationAcrossAllProperties(id);
      if (cross) propertyId = cross.propertyId;
    }

    if (!propertyId) {
      res
        .status(404)
        .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
      return;
    }

    if (!assertResvPropertyAccess(req, res, propertyId)) return;

    const result = await withTenant(propertyId, async (tenantDb) => {
      const [reservation] = await tenantDb
        .select()
        .from(reservationsTable)
        .where(eq(reservationsTable.id, id));
      if (!reservation)
        return {
          error: "الحجز غير موجود",
          errorEn: "Reservation not found",
          status: 404,
        } as const;
      if (reservation.status !== "CHECKED_IN")
        return {
          error: "الحجز لم يتم تسكينه بعد",
          errorEn: "Reservation is not checked in",
          status: 409,
          currentStatus: reservation.status,
        } as const;

      const checkOutDate =
        (req.body as any).checkOutDate || new Date().toISOString();

      // Decrement room occupancy
      let roomNumber: string | undefined;
      if (reservation.roomId) {
        const [room] = await tenantDb
          .select({
            currentOccupancy: roomsTable.currentOccupancy,
            roomNumber: roomsTable.roomNumber,
          })
          .from(roomsTable)
          .where(eq(roomsTable.id, reservation.roomId))
          .limit(1);
        if (room) {
          roomNumber = room.roomNumber;
          const newOcc = Math.max(0, room.currentOccupancy - 1);
          await tenantDb
            .update(roomsTable)
            .set({
              currentOccupancy: newOcc,
              status: newOcc === 0 ? "available" : "occupied",
            })
            .where(eq(roomsTable.id, reservation.roomId));
        }
      }

      const [updated] = await tenantDb
        .update(reservationsTable)
        .set({
          status: "COMPLETED",
          checkOutDate,
        })
        .where(eq(reservationsTable.id, id))
        .returning();

      return { updated, checkOutDate, roomNumber };
    });

    if (result.error) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    const s = su(req);
    const guestName =
      `${result.updated.firstName ?? ""} ${result.updated.lastName ?? ""}`.trim() ||
      "Guest";
    const roomNum = result.roomNumber;
    await logActivity({
      req,
      propertyId,
      username: s.username,
      userId: s.userId,
      userRole: s.userRole,
      action: `تسجيل مغادرة الضيف: ${guestName}${roomNum ? ` من الغرفة رقم ${roomNum}` : ""}`,
      actionType: "CHECKOUT",
      module: "reservations",
      entityType: "reservation",
      entityId: result.updated.id,
      details: {
        roomNumber: roomNum,
        roomId: result.updated.roomId,
        guestName,
        checkOutDate: result.checkOutDate,
        performedBy: s.username,
        performedByRole: s.userRole,
      },
    });

    broadcastToProperty(propertyId, {
      module: "reservations",
      action: "checkout",
      entityId: result.updated.id,
    });
    if (result.updated.roomId)
      broadcastToProperty(propertyId, {
        module: "housing",
        action: "updated",
        entityId: result.updated.roomId,
      });
    broadcastToProperty(propertyId, { module: "dashboard", action: "sync" });

    res.json({ ...fmtReservation(result.updated), propertyId });
  },
);

const handleCancelReservation = async (req: any, res: any): Promise<void> => {
  let propertyId = getTenantId(req);
  try {
    const id = parseInt(req.params.id as string);
    if (isNaN(id)) {
      res.status(400).json({ error: "معرّف غير صالح", errorEn: "Invalid id" });
      return;
    }

    if (propertyId) {
      const [exists] = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select({ id: reservationsTable.id })
          .from(reservationsTable)
          .where(eq(reservationsTable.id, id))
          .limit(1);
      });
      if (!exists) {
        const cross = await findReservationAcrossAllProperties(id);
        if (cross) propertyId = cross.propertyId;
      }
    } else {
      const cross = await findReservationAcrossAllProperties(id);
      if (cross) propertyId = cross.propertyId;
    }

    if (!propertyId) {
      res
        .status(404)
        .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
      return;
    }

    if (!assertResvPropertyAccess(req, res, propertyId)) return;

    const [updated] = await withTenant(propertyId, async (tenantDb) => {
      return await tenantDb
        .update(reservationsTable)
        .set({ status: "CANCELLED" })
        .where(eq(reservationsTable.id, id))
        .returning();
    });

    if (!updated) {
      res
        .status(404)
        .json({ error: "الحجز غير موجود", errorEn: "Reservation not found" });
      return;
    }

    try {
      await withTenant(propertyId, async (tenantDb) => {
        await tenantDb.execute(
          sql`UPDATE reservations
                 SET cancelled_at = NOW(), cancelled_by = ${su(req).username ?? null}
               WHERE id = ${id}`,
        );
      });
    } catch {
      /* audit columns not migrated yet */
    }

    const s = su(req);
    await logActivity({
      req,
      propertyId,
      username: s.username,
      userId: s.userId,
      userRole: s.userRole,
      action: `إلغاء حجز الضيف: ${(updated as any).guestName ?? updated.firstName}`,
      actionType: "CANCEL",
      module: "reservations",
      entityType: "reservation",
      entityId: updated.id,
      severity: "warning",
    });

    broadcastToProperty(propertyId, {
      module: "reservations",
      action: "updated",
      entityId: updated.id,
    });
    broadcastToProperty(propertyId, { module: "dashboard", action: "sync" });

    res.json({ ...fmtReservation(updated), propertyId });
  } catch (err: any) {
    logger.error({ err }, "[CANCEL reservation] error");
    res.status(500).json({
      error: "تعذر إلغاء الحجز",
      errorEn: "Failed to cancel reservation",
    });
  }
};

router.patch(
  "/reservations/:id/cancel",
  requirePermission("reservations", "edit"),
  handleCancelReservation,
);
router.post(
  "/reservations/:id/cancel",
  requirePermission("reservations", "edit"),
  handleCancelReservation,
);

// ── إرسال / إعادة إرسال تأكيد الحجز يدوياً عبر الواتساب ──────────────
// Sending a WhatsApp confirmation is an outbound action with a real side
// effect (it messages the guest), so it needs the action-level `edit`
// permission — like cancel/extend — not just `view`.
router.post(
  "/reservations/:id/send-whatsapp",
  requirePermission("reservations", "edit"),
  validate({ params: IdParams }),
  validate({ body: SendWhatsAppBody }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف العقار مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }

      const reservationId = parseInt(String(req.params.id), 10);
      if (isNaN(reservationId)) {
        res.status(400).json({
          error: "معرّف الحجز غير صالح",
          errorEn: "Invalid reservation ID",
        });
        return;
      }

      const phoneOverride = req.body?.phone
        ? String(req.body.phone).trim()
        : undefined;

      const result = await sendReservationConfirmationWhatsApp({
        propertyId,
        reservationId,
        phoneOverride,
      });

      if (!result.success) {
        res.status(400).json(result);
        return;
      }

      res.json(result);
    } catch (err: any) {
      logger.error({ err }, "[POST /reservations/:id/send-whatsapp] error");
      res.status(500).json({
        error: "تعذر إرسال تأكيد واتساب",
        errorEn: "Failed to dispatch WhatsApp confirmation",
      });
    }
  },
);

export default router;
