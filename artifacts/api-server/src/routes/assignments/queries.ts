import { Router } from "express";
import {
  withTenant,
  assignmentsTable,
  roomsTable,
  profilesTable,
  buildingsTable,
  floorsTable,
} from "@workspace/db";
import { eq, and, or, sql, SQL, desc } from "drizzle-orm";
import {
  ListAssignmentsQueryParams,
  ListAssignmentsResponse,
} from "@workspace/api-zod";
import { requirePermission } from "../../middlewares/permissions.js";
import { getTenantId, propertyScopeOf } from "../../lib/request-utils.js";
import { findProfileAcrossAllProperties } from "../../lib/cross-property-service.js";
import { buildAssignmentSearchConditions } from "../../lib/search-helper.js";
import { fmtAssignment } from "./shared.js";
import { toCsv, type CsvColumn } from "../../lib/csv.js";
import { validate } from "../../middlewares/validate.js";
import { CommonListQuery, InHouseListQuery } from "../../validation/schemas.js";
import { cairoToday } from "../../lib/maintenance-daily-report.js";

const router: Router = Router();

/** The stay states in the words the accommodation screens use for them. */
const ASSIGNMENT_STATUS_TO_AR: Record<string, string> = {
  ACTIVE: "نشط",
  CHECKED_OUT: "مغادرة",
  TRANSFERRED: "منقول",
  ENDED: "منتهي",
  CANCELLED: "ملغي",
};

// ─── GET /assignments/export.csv — the residents as a sheet ───────────────────
// Same property, same joins and same status filter as the list, so the file is
// the list. Behind accommodation.export, which existed as a tick in the roles
// screens and gated nothing because there was no residents export at all.
router.get(
  "/assignments/export.csv",
  requirePermission("accommodation", "export"),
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

      const status = String(req.query.status ?? "all");
      const conditions: SQL[] = [];
      if (status.toLowerCase() !== "all") {
        conditions.push(eq(assignmentsTable.status, status.toUpperCase()));
      }

      const rows = await withTenant(propertyId, async (tenantDb) => {
        const base = tenantDb
          .select({
            bedNumber: assignmentsTable.bedNumber,
            isEntireRoom: assignmentsTable.isEntireRoom,
            checkInDate: assignmentsTable.checkInDate,
            expectedCheckOutDate: assignmentsTable.expectedCheckOutDate,
            checkOutDate: assignmentsTable.checkOutDate,
            status: assignmentsTable.status,
            notes: assignmentsTable.notes,
            roomNumber: roomsTable.roomNumber,
            buildingName: buildingsTable.name,
            floorNumber: floorsTable.floorNumber,
            profileFirstName: profilesTable.firstName,
            profileLastName: profilesTable.lastName,
            profileFirstNameAr: profilesTable.firstNameAr,
            profileLastNameAr: profilesTable.lastNameAr,
            profileCode: profilesTable.profileId,
            profileDepartment: profilesTable.department,
            profileDepartmentAr: profilesTable.departmentAr,
            profileJobTitle: profilesTable.jobTitle,
            profileJobTitleAr: profilesTable.jobTitleAr,
            profileNationality: profilesTable.nationality,
          })
          .from(assignmentsTable)
          .leftJoin(
            profilesTable,
            eq(assignmentsTable.profileId, profilesTable.id),
          )
          .leftJoin(roomsTable, eq(assignmentsTable.roomId, roomsTable.id))
          .leftJoin(
            buildingsTable,
            eq(roomsTable.buildingId, buildingsTable.id),
          )
          .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id));

        return conditions.length > 0
          ? await base
              .where(and(...conditions))
              .orderBy(desc(assignmentsTable.id))
          : await base.orderBy(desc(assignmentsTable.id));
      });

      const columns: CsvColumn<(typeof rows)[number]>[] = [
        {
          key: "profileCode",
          headerAr: "كود النزيل",
          headerEn: "Resident code",
          value: (r) => r.profileCode ?? "",
        },
        {
          key: "name",
          headerAr: "الاسم",
          headerEn: "Name",
          value: (r) => {
            const arName = [r.profileFirstNameAr, r.profileLastNameAr]
              .filter(Boolean)
              .join(" ");
            const latin = [r.profileFirstName, r.profileLastName]
              .filter(Boolean)
              .join(" ");
            return arName || latin;
          },
        },
        {
          key: "department",
          headerAr: "القسم",
          headerEn: "Department",
          value: (r) => r.profileDepartmentAr ?? r.profileDepartment ?? "",
        },
        {
          key: "jobTitle",
          headerAr: "الوظيفة",
          headerEn: "Job title",
          value: (r) => r.profileJobTitleAr ?? r.profileJobTitle ?? "",
        },
        {
          key: "nationality",
          headerAr: "الجنسية",
          headerEn: "Nationality",
          value: (r) => r.profileNationality ?? "",
        },
        {
          key: "building",
          headerAr: "المبنى",
          headerEn: "Building",
          value: (r) => r.buildingName ?? "",
        },
        {
          key: "floor",
          headerAr: "الطابق",
          headerEn: "Floor",
          value: (r) => r.floorNumber ?? "",
        },
        {
          key: "room",
          headerAr: "الغرفة",
          headerEn: "Room",
          value: (r) => r.roomNumber ?? "",
        },
        {
          key: "bed",
          headerAr: "السرير",
          headerEn: "Bed",
          value: (r) => (r.isEntireRoom ? "الغرفة كاملة" : (r.bedNumber ?? "")),
        },
        {
          key: "checkInDate",
          headerAr: "تاريخ التسكين",
          headerEn: "Check-in",
          // The column is a date; the driver hands back a Date, and Excel
          // should read a day here, not a timestamp.
          value: (r) =>
            r.checkInDate ? String(r.checkInDate).slice(0, 10) : "",
        },
        {
          key: "expectedCheckOutDate",
          headerAr: "الخروج المتوقع",
          headerEn: "Expected check-out",
          value: (r) => r.expectedCheckOutDate ?? "",
        },
        {
          key: "checkOutDate",
          headerAr: "الخروج الفعلي",
          headerEn: "Actual check-out",
          value: (r) => r.checkOutDate ?? "",
        },
        {
          key: "status",
          headerAr: "الحالة",
          headerEn: "Status",
          value: (r) => ASSIGNMENT_STATUS_TO_AR[r.status] ?? r.status,
        },
        {
          key: "notes",
          headerAr: "ملاحظات",
          headerEn: "Notes",
          value: (r) => r.notes ?? "",
        },
      ];

      const body = toCsv(rows, columns);

      res
        .type("text/csv; charset=utf-8")
        .attachment(`residents-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

// ─── GET /assignments/in-house ────────────────────────────────────────────────
router.get(
  "/assignments/in-house",
  requirePermission("accommodation", "view"),
  validate({ query: InHouseListQuery }),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        error: "معرّف الفندق مطلوب",
        errorEn: "propertyId is required",
      });
      return;
    }

    const query = req.query as any;
    const page = Math.max(1, parseInt(query.page || "1"));
    const limit = Math.max(1, parseInt(query.limit || "10"));
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [];

    if (query.status && String(query.status).toUpperCase() !== "ALL") {
      conditions.push(eq(assignmentsTable.status, query.status));
    } else if (!query.status) {
      conditions.push(eq(assignmentsTable.status, "ACTIVE"));
    }
    if (query.buildingId) {
      conditions.push(eq(roomsTable.buildingId, parseInt(query.buildingId)));
    }
    if (query.floorId) {
      conditions.push(eq(roomsTable.floorId, parseInt(query.floorId)));
    }
    // Stays ending soon (expected_check_out_date is a YYYY-MM-DD text column).
    const today = cairoToday();
    const plusDays = (n: number) => {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };
    const endDate = sql`nullif(${assignmentsTable.expectedCheckOutDate}, '')`;
    const ending = query.ending as string | undefined;
    if (ending === "overdue") {
      conditions.push(sql`${endDate} < ${today}`);
    } else if (ending) {
      conditions.push(
        sql`${endDate} >= ${today} AND ${endDate} <= ${plusDays(Number(ending))}`,
      );
    }
    if (query.search) {
      const searchCond = buildAssignmentSearchConditions(query.search, {
        profilesTable,
        roomsTable,
        buildingsTable,
        assignmentsTable,
      });
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const result = await withTenant(propertyId, async (tenantDb) => {
      const baseQuery = tenantDb
        .select({
          id: assignmentsTable.id,
          assignment: assignmentsTable,
          profileStatus: profilesTable.status,
          vacationStartDate: profilesTable.vacationStartDate,
          vacationEndDate: profilesTable.vacationEndDate,
          profileFirstName: profilesTable.firstName,
          profileLastName: profilesTable.lastName,
          profileFirstNameAr: profilesTable.firstNameAr,
          profileLastNameAr: profilesTable.lastNameAr,
          profileThirdNameAr: profilesTable.thirdNameAr,
          profileFourthNameAr: profilesTable.fourthNameAr,
          profileCode: profilesTable.profileId,
          profileGender: profilesTable.gender,
          profileNationality: profilesTable.nationality,
          profileDepartment: profilesTable.department,
          profileDepartmentAr: profilesTable.departmentAr,
          profileJobTitle: profilesTable.jobTitle,
          profileJobTitleAr: profilesTable.jobTitleAr,
          profilePhotoUrl: profilesTable.photoUrl,
          roomNumber: roomsTable.roomNumber,
          roomType: roomsTable.roomType,
          buildingId: roomsTable.buildingId,
          floorId: roomsTable.floorId,
          buildingName: buildingsTable.name,
          floorNumber: floorsTable.floorNumber,
        })
        .from(assignmentsTable)
        .leftJoin(
          profilesTable,
          eq(assignmentsTable.profileId, profilesTable.id),
        )
        .leftJoin(roomsTable, eq(assignmentsTable.roomId, roomsTable.id))
        .leftJoin(buildingsTable, eq(roomsTable.buildingId, buildingsTable.id))
        .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id))
        .where(and(...conditions));

      const countResult = await tenantDb
        .select({ count: sql<number>`count(*)` })
        .from(assignmentsTable)
        .leftJoin(
          profilesTable,
          eq(assignmentsTable.profileId, profilesTable.id),
        )
        .leftJoin(roomsTable, eq(assignmentsTable.roomId, roomsTable.id))
        .leftJoin(buildingsTable, eq(roomsTable.buildingId, buildingsTable.id))
        .where(and(...conditions));

      const total = Number(countResult[0]?.count || 0);

      // How many active stays end soon — for the In-House filter chips.
      const [endingCounts] = await tenantDb
        .select({
          overdue: sql<number>`count(*) FILTER (WHERE ${endDate} < ${today})::int`,
          d7: sql<number>`count(*) FILTER (WHERE ${endDate} >= ${today} AND ${endDate} <= ${plusDays(7)})::int`,
          d14: sql<number>`count(*) FILTER (WHERE ${endDate} >= ${today} AND ${endDate} <= ${plusDays(14)})::int`,
          d30: sql<number>`count(*) FILTER (WHERE ${endDate} >= ${today} AND ${endDate} <= ${plusDays(30)})::int`,
        })
        .from(assignmentsTable)
        .where(eq(assignmentsTable.status, "ACTIVE"));

      const items = await baseQuery
        .orderBy(
          ...(ending
            ? [sql`${endDate} ASC NULLS LAST`, desc(assignmentsTable.createdAt)]
            : [desc(assignmentsTable.createdAt)]),
        )
        .limit(limit)
        .offset(offset);

      return {
        total,
        endingCounts,
        data: items.map((i) => ({
          ...i.assignment,
          profileStatus: i.profileStatus,
          vacationStartDate: i.vacationStartDate,
          vacationEndDate: i.vacationEndDate,
          profileFirstName: i.profileFirstName,
          profileLastName: i.profileLastName,
          profileFirstNameAr: i.profileFirstNameAr,
          profileLastNameAr: i.profileLastNameAr,
          profileThirdNameAr: i.profileThirdNameAr,
          profileFourthNameAr: i.profileFourthNameAr,
          profileCode: i.profileCode,
          profileGender: i.profileGender,
          gender: i.profileGender,
          profileNationality: i.profileNationality,
          profileDepartment: i.profileDepartment,
          profileDepartmentAr: i.profileDepartmentAr,
          profileJobTitle: i.profileJobTitle,
          profileJobTitleAr: i.profileJobTitleAr,
          profilePhotoUrl: i.profilePhotoUrl,
          roomNumber: i.roomNumber,
          roomType: i.roomType,
          buildingId: i.buildingId,
          floorId: i.floorId,
          buildingName: i.buildingName,
          floorNumber: i.floorNumber,
        })),
      };
    });

    // Resilient fallback: Enrich any assignment whose profile data is missing locally
    // Cache lookups for this request so each profile id is searched across
    // tenants at most once (avoids one cross-tenant query per row).
    const profileLookupCache = new Map<
      number,
      ReturnType<typeof findProfileAcrossAllProperties>
    >();
    const lookupProfileCached = (id: number) => {
      let hit = profileLookupCache.get(id);
      if (!hit) {
        hit = findProfileAcrossAllProperties(id, propertyScopeOf(req));
        profileLookupCache.set(id, hit);
      }
      return hit;
    };
    for (const item of result.data) {
      if (!item.profileFirstName && item.profileId) {
        const found = await lookupProfileCached(item.profileId);
        if (found?.profile) {
          item.profileFirstName = found.profile.firstName;
          item.profileLastName = found.profile.lastName;
          item.profileFirstNameAr = found.profile.firstNameAr;
          item.profileLastNameAr = found.profile.lastNameAr;
          item.profileThirdNameAr = found.profile.thirdNameAr;
          item.profileFourthNameAr = found.profile.fourthNameAr;
          item.profileCode = found.profile.profileId;
          item.profileNationality = found.profile.nationality;
          item.profileDepartment = found.profile.department;
          item.profileDepartmentAr = found.profile.departmentAr;
          item.profileJobTitle = found.profile.jobTitle;
          item.profileJobTitleAr = found.profile.jobTitleAr;
          item.profilePhotoUrl = found.profile.photoUrl;
          item.profileStatus = found.profile.status;
        }
      }
    }

    res.json({
      data: result.data.map((a) => fmtAssignment({ ...a, propertyId })),
      pagination: {
        total: result.total,
        page,
        limit,
      },
      endingCounts: result.endingCounts,
    });
  },
);

// ─── GET /assignments/history ────────────────────────────────────────────────
router.get(
  "/assignments/history",
  requirePermission("accommodation", "view"),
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

    const query = req.query as any;
    const page = Math.max(1, parseInt(query.page || "1"));
    const limit = Math.max(1, parseInt(query.limit || "20"));
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [
      sql`upper(${assignmentsTable.status}) != 'ACTIVE'`,
    ];

    if (query.status && query.status !== "ALL") {
      const s = String(query.status).toUpperCase();
      if (s === "ENDED" || s === "CHECKED_OUT") {
        conditions.push(
          or(
            eq(assignmentsTable.status, "CHECKED_OUT"),
            eq(assignmentsTable.status, "ENDED"),
          )!,
        );
      } else {
        conditions.push(eq(assignmentsTable.status, s));
      }
    }

    if (query.search) {
      const searchCond = buildAssignmentSearchConditions(query.search, {
        profilesTable,
        roomsTable,
        buildingsTable,
        assignmentsTable,
      });
      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const result = await withTenant(propertyId, async (tenantDb) => {
      const baseQuery = tenantDb
        .select({
          id: assignmentsTable.id,
          assignment: assignmentsTable,
          profileFirstName: profilesTable.firstName,
          profileLastName: profilesTable.lastName,
          profileFirstNameAr: profilesTable.firstNameAr,
          profileLastNameAr: profilesTable.lastNameAr,
          profileThirdNameAr: profilesTable.thirdNameAr,
          profileFourthNameAr: profilesTable.fourthNameAr,
          profileCode: profilesTable.profileId,
          profileNationalId: profilesTable.nationalId,
          profileNationality: profilesTable.nationality,
          profileDepartment: profilesTable.department,
          profileDepartmentAr: profilesTable.departmentAr,
          profileJobTitle: profilesTable.jobTitle,
          profileJobTitleAr: profilesTable.jobTitleAr,
          profilePhotoUrl: profilesTable.photoUrl,
          roomNumber: roomsTable.roomNumber,
          roomType: roomsTable.roomType,
          buildingId: roomsTable.buildingId,
          floorId: roomsTable.floorId,
          buildingName: buildingsTable.name,
          floorNumber: floorsTable.floorNumber,
        })
        .from(assignmentsTable)
        .leftJoin(
          profilesTable,
          eq(assignmentsTable.profileId, profilesTable.id),
        )
        .leftJoin(roomsTable, eq(assignmentsTable.roomId, roomsTable.id))
        .leftJoin(buildingsTable, eq(roomsTable.buildingId, buildingsTable.id))
        .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id))
        .where(and(...conditions));

      const countResult = await tenantDb
        .select({ count: sql<number>`count(*)` })
        .from(assignmentsTable)
        .leftJoin(
          profilesTable,
          eq(assignmentsTable.profileId, profilesTable.id),
        )
        .leftJoin(roomsTable, eq(assignmentsTable.roomId, roomsTable.id))
        .leftJoin(buildingsTable, eq(roomsTable.buildingId, buildingsTable.id))
        .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id))
        .where(and(...conditions));

      const total = Number(countResult[0]?.count || 0);

      const items = await baseQuery
        .orderBy(
          desc(
            sql`COALESCE(${assignmentsTable.checkOutDate}, ${assignmentsTable.createdAt}::text)`,
          ),
        )
        .limit(limit)
        .offset(offset);

      return {
        total,
        data: items.map((i) => ({
          ...i.assignment,
          profileFirstName: i.profileFirstName,
          profileLastName: i.profileLastName,
          profileFirstNameAr: i.profileFirstNameAr,
          profileLastNameAr: i.profileLastNameAr,
          profileThirdNameAr: i.profileThirdNameAr,
          profileFourthNameAr: i.profileFourthNameAr,
          profileCode: i.profileCode,
          profileNationalId: i.profileNationalId,
          profileNationality: i.profileNationality,
          profileDepartment: i.profileDepartment,
          profileDepartmentAr: i.profileDepartmentAr,
          profileJobTitle: i.profileJobTitle,
          profileJobTitleAr: i.profileJobTitleAr,
          profilePhotoUrl: i.profilePhotoUrl,
          roomNumber: i.roomNumber,
          roomType: i.roomType,
          buildingId: i.buildingId,
          floorId: i.floorId,
          buildingName: i.buildingName,
          floorNumber: i.floorNumber,
        })),
      };
    });

    // Resilient fallback: Enrich any history record whose profile data is missing locally
    // Cache lookups for this request so each profile id is searched across
    // tenants at most once (avoids one cross-tenant query per row).
    const profileLookupCache = new Map<
      number,
      ReturnType<typeof findProfileAcrossAllProperties>
    >();
    const lookupProfileCached = (id: number) => {
      let hit = profileLookupCache.get(id);
      if (!hit) {
        hit = findProfileAcrossAllProperties(id, propertyScopeOf(req));
        profileLookupCache.set(id, hit);
      }
      return hit;
    };
    for (const item of result.data) {
      if (!item.profileFirstName && item.profileId) {
        const found = await lookupProfileCached(item.profileId);
        if (found?.profile) {
          item.profileFirstName = found.profile.firstName;
          item.profileLastName = found.profile.lastName;
          item.profileFirstNameAr = found.profile.firstNameAr;
          item.profileLastNameAr = found.profile.lastNameAr;
          item.profileThirdNameAr = found.profile.thirdNameAr;
          item.profileFourthNameAr = found.profile.fourthNameAr;
          item.profileCode = found.profile.profileId;
          item.profileNationalId = found.profile.nationalId;
          item.profileNationality = found.profile.nationality;
          item.profileDepartment = found.profile.department;
          item.profileDepartmentAr = found.profile.departmentAr;
          item.profileJobTitle = found.profile.jobTitle;
          item.profileJobTitleAr = found.profile.jobTitleAr;
          item.profilePhotoUrl = found.profile.photoUrl;
        }
      }
    }

    res.json({
      data: result.data.map((a) => fmtAssignment({ ...a, propertyId })),
      pagination: {
        total: result.total,
        page,
        limit,
      },
    });
  },
);

// ─── GET /assignments ─────────────────────────────────────────────────────
router.get(
  "/assignments",
  requirePermission("accommodation", "view"),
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

    const query = ListAssignmentsQueryParams.safeParse(req.query);
    const conditions: SQL[] = [];

    if (query.success) {
      if (
        query.data.status &&
        String(query.data.status).toUpperCase() !== "ALL"
      )
        conditions.push(eq(assignmentsTable.status, query.data.status));
      if (query.data.profileId)
        conditions.push(eq(assignmentsTable.profileId, query.data.profileId));
      if (query.data.roomId)
        conditions.push(eq(assignmentsTable.roomId, query.data.roomId));
    }

    const assignments = await withTenant(propertyId, async (tenantDb) => {
      const base = tenantDb
        .select({
          id: assignmentsTable.id,
          profileId: assignmentsTable.profileId,
          roomId: assignmentsTable.roomId,
          bedNumber: assignmentsTable.bedNumber,
          isEntireRoom: assignmentsTable.isEntireRoom,
          checkInDate: assignmentsTable.checkInDate,
          expectedCheckOutDate: assignmentsTable.expectedCheckOutDate,
          checkOutDate: assignmentsTable.checkOutDate,
          checkOutReason: assignmentsTable.checkOutReason,
          notes: assignmentsTable.notes,
          status: assignmentsTable.status,
          createdAt: assignmentsTable.createdAt,
          roomNumber: roomsTable.roomNumber,
          // The cashier's new-account dialog reads the room type off the stay
          // it picks; without it here the field stayed empty while the resident
          // and the room came through.
          roomType: roomsTable.roomType,
          buildingId: roomsTable.buildingId,
          floorId: roomsTable.floorId,
          buildingName: buildingsTable.name,
          floorNumber: floorsTable.floorNumber,
          profileFirstName: profilesTable.firstName,
          profileLastName: profilesTable.lastName,
          profileFirstNameAr: profilesTable.firstNameAr,
          profileLastNameAr: profilesTable.lastNameAr,
          profileCode: profilesTable.profileId,
          profileGender: profilesTable.gender,
          gender: profilesTable.gender,
          profileDepartment: profilesTable.department,
          profileDepartmentAr: profilesTable.departmentAr,
          profileJobTitle: profilesTable.jobTitle,
          profileJobTitleAr: profilesTable.jobTitleAr,
          profileNationality: profilesTable.nationality,
        })
        .from(assignmentsTable)
        .leftJoin(
          profilesTable,
          eq(assignmentsTable.profileId, profilesTable.id),
        )
        .leftJoin(roomsTable, eq(assignmentsTable.roomId, roomsTable.id))
        .leftJoin(buildingsTable, eq(roomsTable.buildingId, buildingsTable.id))
        .leftJoin(floorsTable, eq(roomsTable.floorId, floorsTable.id));

      return conditions.length > 0
        ? await base
            .where(and(...conditions))
            .orderBy(desc(assignmentsTable.id))
        : await base.orderBy(desc(assignmentsTable.id));
    });

    const mapped = assignments.map((a) => ({
      ...fmtAssignment({ ...a, propertyId }),
      roomNumber: a.roomNumber ?? null,
      roomType: a.roomType ?? null,
      buildingId: a.buildingId ?? null,
      floorId: a.floorId ?? null,
      buildingName: a.buildingName ?? null,
      floorNumber: a.floorNumber ?? null,
      profileFirstName: a.profileFirstName ?? null,
      profileLastName: a.profileLastName ?? null,
      profileFirstNameAr: a.profileFirstNameAr ?? null,
      profileLastNameAr: a.profileLastNameAr ?? null,
      profileCode: a.profileCode ?? null,
      profileGender: a.profileGender ?? null,
      gender: a.gender ?? a.profileGender ?? null,
      profileDepartment: a.profileDepartment ?? null,
      profileDepartmentAr: a.profileDepartmentAr ?? null,
      profileJobTitle: a.profileJobTitle ?? null,
      profileJobTitleAr: a.profileJobTitleAr ?? null,
      profileNationality: a.profileNationality ?? null,
    }));

    const parsed = ListAssignmentsResponse.safeParse(mapped);
    res.json(parsed.success ? parsed.data : mapped);
  },
);

export default router;
