import { Router } from "express";
import {
  db,
  pool,
  withTenant,
  assignmentsTable,
  reservationsTable,
  roomsTable,
  profilesTable,
  maintenanceTable,
  buildingsTable,
  floorsTable,
  propertiesTable,
} from "@workspace/db";
import { eq, and, lte, gte, count, desc, sql } from "drizzle-orm";
import {
  requirePermission,
  requireSuperAdmin,
} from "../../middlewares/permissions.js";
import { getTenantId } from "../../lib/request-utils.js";
import { isDirtyRoomStatus } from "../../lib/room-status.js";
import { safeCount, safeSelect, statusEq } from "./shared.js";
import { logger } from "../../lib/logger.js";

const router: Router = Router();

// ─── GET /dashboard/all-stats (aggregated across all properties - SUPER ADMIN ONLY) ───────
// ─── GET /dashboard/all-stats (aggregated across all properties - SUPER ADMIN ONLY) ───────
router.get(
  "/dashboard/all-stats",
  requireSuperAdmin(),
  async (req, res): Promise<void> => {
    const result = await pool.query(
      "SELECT id, name, code, display_name FROM public.properties ORDER BY id",
    );
    const allProperties = result.rows.map((r: any) => ({
      id: r.id as number,
      name: (r.display_name || r.name) as string,
      code: r.code as string,
    }));

    const perProperty = await Promise.all(
      allProperties.map(
        async (p: { id: number; name: string; code: string }) => {
          try {
            const stats = await withTenant(p.id, async (tenantDb) => {
              const allRooms = await safeSelect(() =>
                tenantDb
                  .select({
                    id: roomsTable.id,
                    roomNumber: roomsTable.roomNumber,
                    capacity: roomsTable.capacity,
                    status: roomsTable.status,
                    gender: roomsTable.gender,
                  })
                  .from(roomsTable),
              );

              const activeAssigns = await safeSelect(() =>
                tenantDb
                  .select({
                    id: assignmentsTable.id,
                    roomId: assignmentsTable.roomId,
                    isEntireRoom: assignmentsTable.isEntireRoom,
                  })
                  .from(assignmentsTable)
                  .where(statusEq(assignmentsTable.status, "active")),
              );

              const [
                totalProfiles,
                openMaintenance,
                upcomingReservations,
                totalBuildings,
                totalFloors,
                recentArrivals,
                recentTickets,
                deptRows,
                genderRows,
              ] = await Promise.all([
                safeCount(() =>
                  tenantDb.select({ count: count() }).from(profilesTable),
                ),
                safeCount(() =>
                  tenantDb
                    .select({ count: count() })
                    .from(maintenanceTable)
                    .where(
                      sql`lower(${maintenanceTable.status}) IN ('open', 'in_progress')`,
                    ),
                ),
                safeCount(() =>
                  tenantDb
                    .select({ count: count() })
                    .from(reservationsTable)
                    .where(statusEq(reservationsTable.status, "upcoming")),
                ),
                safeCount(() =>
                  tenantDb.select({ count: count() }).from(buildingsTable),
                ),
                safeCount(() =>
                  tenantDb.select({ count: count() }).from(floorsTable),
                ),
                safeSelect(() =>
                  tenantDb
                    .select({
                      id: reservationsTable.id,
                      firstName: reservationsTable.firstName,
                      lastName: reservationsTable.lastName,
                      checkInDate: reservationsTable.checkInDate,
                      roomId: reservationsTable.roomId,
                      status: reservationsTable.status,
                    })
                    .from(reservationsTable)
                    .where(statusEq(reservationsTable.status, "upcoming"))
                    .limit(6),
                ),
                safeSelect(() =>
                  tenantDb
                    .select({
                      id: maintenanceTable.id,
                      problemType: maintenanceTable.problemType,
                      category: maintenanceTable.category,
                      priority: maintenanceTable.priority,
                      status: maintenanceTable.status,
                      roomId: maintenanceTable.roomId,
                    })
                    .from(maintenanceTable)
                    .where(
                      sql`lower(${maintenanceTable.status}) IN ('open', 'in_progress')`,
                    )
                    .limit(6),
                ),
                safeSelect(() =>
                  tenantDb
                    .select({
                      department: profilesTable.department,
                      count: count(),
                    })
                    .from(profilesTable)
                    .groupBy(profilesTable.department),
                ),
                safeSelect(() =>
                  tenantDb
                    .select({
                      gender: profilesTable.gender,
                      count: count(),
                    })
                    .from(profilesTable)
                    .groupBy(profilesTable.gender),
                ),
              ]);

              const roomCapacityMap = new Map<number, number>();
              const roomNumberMap = new Map<number, string>();
              const roomOccMap = new Map<number, number>();
              let totalBeds = 0;
              let dirtyRooms = 0;
              let oooRooms = 0;
              let availableRooms = 0;
              let occupiedRooms = 0;

              for (const r of allRooms) {
                const cap = Number(r.capacity) || 1;
                roomCapacityMap.set(r.id, cap);
                roomNumberMap.set(r.id, r.roomNumber || `#${r.id}`);
                totalBeds += cap;

                const st = (r.status || "available").toLowerCase();
                // Per-room occupancy from active assignments (entire-room
                // locks occupy the whole capacity). Fully-vacant-only rule:
                // a room with any occupied bed is NOT available.
                let occ = 0;
                for (const a of activeAssigns) {
                  if (a.roomId !== r.id) continue;
                  occ += a.isEntireRoom ? cap : 1;
                }
                roomOccMap.set(r.id, Math.min(cap, occ));

                // One definition across every screen: a room with a guest in
                // it is occupied, even if it also needs cleaning; a room only
                // counts as needing cleaning when it is empty and dirty; a
                // room is ready only when it is empty, clean and in service.
                if (
                  st === "maintenance" ||
                  st === "out_of_service" ||
                  st === "out_of_order" ||
                  st === "ooo" ||
                  st === "oos"
                ) {
                  oooRooms++;
                } else if (
                  occ > 0 ||
                  st === "occupied" ||
                  st === "occupied_dirty" ||
                  st === "occupied_vacation"
                ) {
                  occupiedRooms++;
                } else if (isDirtyRoomStatus(st)) {
                  dirtyRooms++;
                } else {
                  availableRooms++;
                }
              }

              let occupiedBeds = 0;
              for (const a of activeAssigns) {
                if (!a.roomId) continue;
                if (a.isEntireRoom) {
                  occupiedBeds += roomCapacityMap.get(a.roomId) || 1;
                } else {
                  occupiedBeds += 1;
                }
              }

              const totalRooms = allRooms.length;
              const availableBeds = Math.max(0, totalBeds - occupiedBeds);
              const bedOccupancyRate =
                totalBeds > 0
                  ? Math.round((occupiedBeds / totalBeds) * 1000) / 10
                  : 0;
              const roomOccupancyRate =
                totalRooms > 0
                  ? Math.round((occupiedRooms / totalRooms) * 1000) / 10
                  : 0;
              const cleanRate =
                totalRooms > 0
                  ? Math.round(
                      ((availableRooms + occupiedRooms) / totalRooms) * 100,
                    )
                  : 100;

              const formattedArrivals = (recentArrivals || []).map(
                (arr: any) => ({
                  ...arr,
                  guestName:
                    [arr.firstName, arr.lastName].filter(Boolean).join(" ") ||
                    "Guest",
                  propertyName: p.name,
                  propertyId: p.id,
                  roomNumber: roomNumberMap.get(arr.roomId) || "—",
                }),
              );

              const formattedTickets = (recentTickets || []).map((t: any) => ({
                ...t,
                propertyName: p.name,
                propertyId: p.id,
                roomNumber: roomNumberMap.get(t.roomId) || "—",
              }));

              return {
                totalRooms,
                occupiedRooms,
                availableRooms,
                dirtyRooms,
                oooRooms,
                cleanRate,
                totalBeds,
                occupiedBeds,
                availableBeds,
                bedOccupancyRate,
                roomOccupancyRate,
                occupancyRate: bedOccupancyRate,
                totalProfiles,
                activeAssignments: activeAssigns.length,
                openMaintenance,
                upcomingReservations,
                totalBuildings,
                totalFloors,
                arrivals: formattedArrivals,
                tickets: formattedTickets,
                deptRows,
                genderRows,
              };
            });
            return { ...p, ...stats };
          } catch {
            return {
              ...p,
              totalRooms: 0,
              occupiedRooms: 0,
              availableRooms: 0,
              dirtyRooms: 0,
              oooRooms: 0,
              cleanRate: 100,
              totalBeds: 0,
              occupiedBeds: 0,
              availableBeds: 0,
              bedOccupancyRate: 0,
              roomOccupancyRate: 0,
              occupancyRate: 0,
              totalProfiles: 0,
              activeAssignments: 0,
              openMaintenance: 0,
              upcomingReservations: 0,
              totalBuildings: 0,
              totalFloors: 0,
              arrivals: [],
              tickets: [],
              deptRows: [],
              genderRows: [],
            };
          }
        },
      ),
    );

    const totals = perProperty.reduce(
      (acc: any, p: any) => ({
        totalRooms: acc.totalRooms + p.totalRooms,
        occupiedRooms: acc.occupiedRooms + p.occupiedRooms,
        availableRooms: acc.availableRooms + p.availableRooms,
        dirtyRooms: acc.dirtyRooms + (p.dirtyRooms || 0),
        oooRooms: acc.oooRooms + (p.oooRooms || 0),
        totalBeds: acc.totalBeds + p.totalBeds,
        occupiedBeds: acc.occupiedBeds + p.occupiedBeds,
        availableBeds: acc.availableBeds + p.availableBeds,
        totalProfiles: acc.totalProfiles + p.totalProfiles,
        activeAssignments: acc.activeAssignments + p.activeAssignments,
        openMaintenance: acc.openMaintenance + p.openMaintenance,
        upcomingReservations: acc.upcomingReservations + p.upcomingReservations,
        totalBuildings: acc.totalBuildings + p.totalBuildings,
        totalFloors: acc.totalFloors + (p.totalFloors || 0),
      }),
      {
        totalRooms: 0,
        occupiedRooms: 0,
        availableRooms: 0,
        dirtyRooms: 0,
        oooRooms: 0,
        totalBeds: 0,
        occupiedBeds: 0,
        availableBeds: 0,
        totalProfiles: 0,
        activeAssignments: 0,
        openMaintenance: 0,
        upcomingReservations: 0,
        totalBuildings: 0,
        totalFloors: 0,
      },
    );

    const aggregateBedRate =
      totals.totalBeds > 0
        ? Math.round((totals.occupiedBeds / totals.totalBeds) * 1000) / 10
        : 0;
    const aggregateRoomRate =
      totals.totalRooms > 0
        ? Math.round((totals.occupiedRooms / totals.totalRooms) * 1000) / 10
        : 0;
    const aggregateCleanRate =
      totals.totalRooms > 0
        ? Math.round(
            ((totals.availableRooms + totals.occupiedRooms) /
              totals.totalRooms) *
              100,
          )
        : 100;

    totals.occupancyRate = aggregateBedRate;
    totals.bedOccupancyRate = aggregateBedRate;
    totals.roomOccupancyRate = aggregateRoomRate;
    totals.cleanRate = aggregateCleanRate;

    // Aggregate Departments across all properties
    const deptMap = new Map<string, number>();
    for (const p of perProperty) {
      for (const d of p.deptRows || []) {
        if (!d.department) continue;
        const name = String(d.department).trim();
        deptMap.set(name, (deptMap.get(name) || 0) + Number(d.count || 0));
      }
    }
    const departmentBreakdown = Array.from(deptMap.entries())
      .map(([name, count]) => ({
        name,
        nameAr: name,
        count,
        percent:
          totals.totalProfiles > 0
            ? Math.round((count / totals.totalProfiles) * 100)
            : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Aggregate Gender across all properties
    let maleCount = 0;
    let femaleCount = 0;
    for (const p of perProperty) {
      for (const g of p.genderRows || []) {
        const gen = String(g.gender || "")
          .toLowerCase()
          .trim();
        if (gen === "female" || gen === "f" || gen === "أنثى") {
          femaleCount += Number(g.count || 0);
        } else if (gen === "male" || gen === "m" || gen === "ذكر") {
          maleCount += Number(g.count || 0);
        }
      }
    }
    const genderTotal = maleCount + femaleCount;
    const genderDistribution = {
      male: {
        count: maleCount,
        percent:
          genderTotal > 0 ? Math.round((maleCount / genderTotal) * 100) : 50,
      },
      female: {
        count: femaleCount,
        percent:
          genderTotal > 0 ? Math.round((femaleCount / genderTotal) * 100) : 50,
      },
    };

    // Combine recent arrivals and maintenance across all properties
    const allArrivals: any[] = [];
    const allTickets: any[] = [];
    for (const p of perProperty) {
      if (Array.isArray(p.arrivals)) allArrivals.push(...p.arrivals);
      if (Array.isArray(p.tickets)) allTickets.push(...p.tickets);
    }
    allArrivals.sort(
      (a, b) =>
        new Date(a.checkInDate || 0).getTime() -
        new Date(b.checkInDate || 0).getTime(),
    );
    allTickets.sort((a, b) => (b.id || 0) - (a.id || 0));

    const analytics = {
      roomStatusBreakdown: {
        total: totals.totalRooms,
        available: totals.availableRooms,
        occupied: totals.occupiedRooms,
        dirty: totals.dirtyRooms,
        maintenance: totals.oooRooms,
        occupancyRate: totals.roomOccupancyRate,
      },
      bedCapacity: {
        totalBeds: totals.totalBeds,
        occupiedBeds: totals.occupiedBeds,
        availableBeds: totals.availableBeds,
        utilizationPercent: totals.bedOccupancyRate,
      },
      turnoverHealth: {
        cleanRate: totals.cleanRate,
        pendingClean: totals.dirtyRooms,
      },
      departmentBreakdown,
      genderDistribution,
    };

    const operations = {
      checkIns: allArrivals.slice(0, 10),
      maintenanceRequests: allTickets.slice(0, 10),
    };

    res.json({ totals, perProperty, analytics, operations });
  },
);

// ─── GET /dashboard/stats ─────────────────────────────────────────────────
router.get(
  "/dashboard/stats",
  requirePermission("dashboard", "view"),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        success: false,
        message: "معرّف الفندق مطلوب",
        messageEn: "propertyId is required",
      });
      return;
    }

    const stats = await withTenant(propertyId, async (tenantDb) => {
      // 1. All rooms to compute total capacity, room types, and statuses
      const allRooms = await safeSelect(() =>
        tenantDb
          .select({
            id: roomsTable.id,
            capacity: roomsTable.capacity,
            status: roomsTable.status,
            buildingId: roomsTable.buildingId,
          })
          .from(roomsTable),
      );

      // 2. Active assignments
      const activeAssigns = await safeSelect(() =>
        tenantDb
          .select({
            id: assignmentsTable.id,
            roomId: assignmentsTable.roomId,
            isEntireRoom: assignmentsTable.isEntireRoom,
          })
          .from(assignmentsTable)
          .where(statusEq(assignmentsTable.status, "active")),
      );

      const [
        totalProfiles,
        activeProfilesCount,
        openMaintenance,
        inProgressMaint,
        upcomingReservations,
        totalReservations,
        totalBuildings,
        totalFloors,
      ] = await Promise.all([
        safeCount(() =>
          tenantDb.select({ count: count() }).from(profilesTable),
        ),
        safeCount(() =>
          tenantDb
            .select({ count: count() })
            .from(profilesTable)
            .where(statusEq(profilesTable.status, "active")),
        ),
        safeCount(() =>
          tenantDb
            .select({ count: count() })
            .from(maintenanceTable)
            .where(statusEq(maintenanceTable.status, "open")),
        ),
        safeCount(() =>
          tenantDb
            .select({ count: count() })
            .from(maintenanceTable)
            .where(statusEq(maintenanceTable.status, "in_progress")),
        ),
        safeCount(() =>
          tenantDb
            .select({ count: count() })
            .from(reservationsTable)
            .where(statusEq(reservationsTable.status, "upcoming")),
        ),
        safeCount(() =>
          tenantDb.select({ count: count() }).from(reservationsTable),
        ),
        safeCount(() =>
          tenantDb.select({ count: count() }).from(buildingsTable),
        ),
        safeCount(() => tenantDb.select({ count: count() }).from(floorsTable)),
      ]);

      const roomCapacityMap = new Map<number, number>();
      let totalBeds = 0;
      let readyRooms = 0;
      let dirtyRooms = 0;
      let maintenanceRooms = 0;

      // One definition everywhere: out of service first, then occupied, then
      // empty-and-dirty, then ready. A room with a guest is never also counted
      // as waiting for housekeeping, so the four numbers add up to the room
      // count instead of overlapping.
      const occupiedRoomIds = new Set(
        activeAssigns.filter((a: any) => a.roomId).map((a: any) => a.roomId),
      );
      for (const r of allRooms) {
        const cap = Number(r.capacity) || 1;
        roomCapacityMap.set(r.id, cap);
        totalBeds += cap;

        const st = (r.status || "available").toLowerCase();
        if (
          st === "maintenance" ||
          st === "out_of_service" ||
          st === "out_of_order" ||
          st === "ooo" ||
          st === "oos"
        ) {
          maintenanceRooms++;
        } else if (occupiedRoomIds.has(r.id)) {
          // counted through roomOccupantCount below
        } else if (isDirtyRoomStatus(st)) {
          dirtyRooms++;
        }
      }

      // Compute occupied beds and rooms taking isEntireRoom into account
      const roomOccupantCount = new Map<number, number>();
      let occupiedBeds = 0;

      for (const a of activeAssigns) {
        if (!a.roomId) continue;
        roomOccupantCount.set(
          a.roomId,
          (roomOccupantCount.get(a.roomId) || 0) + 1,
        );
        if (a.isEntireRoom) {
          occupiedBeds += roomCapacityMap.get(a.roomId) || 1;
        } else {
          occupiedBeds += 1;
        }
      }

      const totalRooms = allRooms.length;
      const occupiedRooms = roomOccupantCount.size;
      const availableRooms = Math.max(
        0,
        totalRooms - occupiedRooms - dirtyRooms - maintenanceRooms,
      );
      const availableBeds = Math.max(0, totalBeds - occupiedBeds);

      // Bed-level occupancy (true capacity utilization)
      const bedOccupancyRate =
        totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 1000) / 10 : 0;
      // Room-level occupancy
      const roomOccupancyRate =
        totalRooms > 0
          ? Math.round((occupiedRooms / totalRooms) * 1000) / 10
          : 0;

      return {
        totalRooms,
        occupiedRooms,
        availableRooms,
        readyRooms: availableRooms,
        dirtyRooms,
        maintenanceRooms,
        totalBeds,
        occupiedBeds,
        availableBeds,
        bedOccupancyRate,
        roomOccupancyRate,
        occupancyRate: bedOccupancyRate,
        totalProfiles,
        activeProfilesCount,
        activeAssignments: activeAssigns.length,
        openMaintenance,
        inProgressMaint,
        upcomingReservations,
        totalReservations,
        totalBuildings,
        totalFloors,
      };
    });

    const unhousedProfiles = Math.max(
      0,
      stats.totalProfiles - stats.activeAssignments,
    );
    const pendingMaintenance = stats.openMaintenance + stats.inProgressMaint;

    res.json({
      ...stats,
      unhousedProfiles,
      pendingMaintenance,
      activeProfiles: stats.activeProfilesCount,
      overdueMaintenance: stats.inProgressMaint,
    });
  },
);

// ─── GET /dashboard/housing-breakdown ─────────────────────────────────────
// Hierarchical Housing -> Buildings -> Floors -> Rooms live inspection
router.get(
  "/dashboard/housing-breakdown",
  requirePermission("dashboard", "view"),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        success: false,
        message: "معرّف الفندق مطلوب",
        messageEn: "propertyId is required",
      });
      return;
    }

    try {
      const data = await withTenant(propertyId, async (tenantDb) => {
        const [propertyRow] = await db
          .select({
            id: propertiesTable.id,
            name: propertiesTable.name,
            displayName: propertiesTable.displayName,
            code: propertiesTable.code,
          })
          .from(propertiesTable)
          .where(eq(propertiesTable.id, propertyId))
          .limit(1);

        const [buildings, floors, rooms, assignments, profiles] =
          await Promise.all([
            safeSelect(() => tenantDb.select().from(buildingsTable)),
            safeSelect(() => tenantDb.select().from(floorsTable)),
            safeSelect(() => tenantDb.select().from(roomsTable)),
            safeSelect(() =>
              tenantDb
                .select()
                .from(assignmentsTable)
                .where(
                  sql`lower(${assignmentsTable.status}) IN ('active', 'vacation', 'occupied_vacation')`,
                ),
            ),
            safeSelect(() => tenantDb.select().from(profilesTable)),
          ]);

        const profileMap = new Map<number, any>();
        for (const p of profiles) {
          const fullName =
            `${p.firstName || ""} ${p.lastName || ""}`.trim() ||
            (p as any).fullName ||
            (p as any).name ||
            `Staff #${p.profileId || p.id}`;
          const fullNameAr =
            `${(p as any).firstNameAr || ""} ${(p as any).lastNameAr || ""}`.trim();
          profileMap.set(p.id, {
            id: p.id,
            profileId: p.profileId || (p as any).code || String(p.id),
            fullName,
            fullNameAr,
            name: fullName,
            nameAr: fullNameAr,
            department: p.department || "General",
            departmentAr: (p as any).departmentAr || "",
            jobTitle: p.jobTitle || (p as any).position || "Staff",
            jobTitleAr: (p as any).jobTitleAr || "",
            gender: p.gender || "M",
            phone: p.phone || "",
            nationality: p.nationality || "",
            nationalId: (p as any).nationalId || "",
            address: (p as any).address || "",
            companyName: (p as any).companyName || "",
            employeeNumber: p.profileId || (p as any).code || String(p.id),
          });
        }

        // Map active assignments by roomId
        const assignmentsByRoom = new Map<number, any[]>();
        for (const a of assignments) {
          if (!a.roomId) continue;
          const list = assignmentsByRoom.get(a.roomId) || [];
          const prof = profileMap.get(a.profileId) || {
            id: a.profileId,
            profileId: String(a.profileId),
            fullName: "Resident",
            fullNameAr: "",
            name: "Resident",
            nameAr: "",
            department: "General",
            departmentAr: "",
            jobTitle: "Staff",
            jobTitleAr: "",
            gender: "M",
            phone: "",
            nationality: "",
            nationalId: "",
            address: "",
            companyName: "",
            employeeNumber: String(a.profileId),
          };
          list.push({
            assignmentId: a.id,
            bedNumber: a.bedNumber ?? list.length + 1,
            isEntireRoom: Boolean(a.isEntireRoom),
            checkInDate: a.checkInDate,
            expectedCheckOutDate: a.expectedCheckOutDate,
            name: prof.fullName,
            nameAr: prof.fullNameAr,
            fullName: prof.fullName,
            fullNameAr: prof.fullNameAr,
            employeeNumber: prof.profileId,
            profileCode: prof.profileId,
            department: prof.department,
            departmentAr: prof.departmentAr,
            jobTitle: prof.jobTitle,
            jobTitleAr: prof.jobTitleAr,
            gender: prof.gender,
            phone: prof.phone,
            nationality: prof.nationality,
            nationalId: prof.nationalId,
            address: prof.address,
            companyName: prof.companyName,
            status: a.status,
            profile: prof,
          });
          assignmentsByRoom.set(a.roomId, list);
        }

        // Group rooms by floorId
        const roomsByFloor = new Map<number, any[]>();
        for (const r of rooms) {
          const fId = r.floorId;
          const list = roomsByFloor.get(fId) || [];
          const roomAssigns = assignmentsByRoom.get(r.id) || [];
          const cap = Number(r.capacity) || 1;
          const occ = roomAssigns.length;
          const isEntire = roomAssigns.some((a) => a.isEntireRoom);
          const occupiedBeds = isEntire ? cap : occ;
          const vacantBeds = Math.max(0, cap - occupiedBeds);

          let displayStatus = (r.status || "available").toLowerCase();
          const rawSt = (r.status || "available").toLowerCase();
          if (displayStatus === "available" && occ > 0) {
            displayStatus =
              occupiedBeds >= cap ? "occupied" : "partially_occupied";
          } else if (displayStatus === "occupied" && occ < cap && !isEntire) {
            displayStatus = occ === 0 ? "available" : "partially_occupied";
          }

          let statusCategory = "available";
          if (
            rawSt.includes("out_of_service") ||
            rawSt.includes("out_of_order") ||
            rawSt.includes("maintenance")
          ) {
            statusCategory = "maintenance";
          } else if (displayStatus === "occupied" || occupiedBeds >= cap) {
            statusCategory = "occupied";
          } else if (
            displayStatus === "partially_occupied" ||
            (occupiedBeds > 0 && occupiedBeds < cap)
          ) {
            statusCategory = "partial";
          }

          const cleanlinessStatus = rawSt.includes("dirty")
            ? "dirty"
            : rawSt.includes("inspected")
              ? "inspected"
              : "clean";

          list.push({
            id: r.id,
            roomNumber: r.roomNumber,
            roomType: r.roomType || "standard",
            capacity: cap,
            occupiedBeds,
            occupiedCount: occupiedBeds,
            vacantBeds,
            availableBeds: vacantBeds,
            currentOccupancy: occ,
            status: displayStatus,
            statusCategory,
            cleanlinessStatus,
            rawStatus: r.status,
            gender: r.gender,
            separatorDoor: r.separatorDoor,
            buildingId: r.buildingId,
            floorId: r.floorId,
            residents: roomAssigns,
          });
          roomsByFloor.set(fId, list);
        }

        // Group floors by buildingId
        const floorsByBuilding = new Map<number, any[]>();
        for (const f of floors) {
          const bId = f.buildingId;
          const list = floorsByBuilding.get(bId) || [];
          const fRooms = roomsByFloor.get(f.id) || [];

          let floorCapacity = 0;
          let floorOccupiedBeds = 0;
          let floorOccupiedRooms = 0;

          for (const rm of fRooms) {
            floorCapacity += rm.capacity;
            floorOccupiedBeds += rm.occupiedBeds;
            if (rm.occupiedBeds > 0) floorOccupiedRooms++;
          }

          const floorVacantBeds = Math.max(
            0,
            floorCapacity - floorOccupiedBeds,
          );
          const floorOccupancyRate =
            floorCapacity > 0
              ? Math.round((floorOccupiedBeds / floorCapacity) * 1000) / 10
              : 0;

          list.push({
            id: f.id,
            floorNumber: f.floorNumber,
            description: f.description,
            buildingId: f.buildingId,
            totalRooms: fRooms.length,
            occupiedRooms: floorOccupiedRooms,
            availableRooms: Math.max(0, fRooms.length - floorOccupiedRooms),
            totalCapacity: floorCapacity,
            occupiedBeds: floorOccupiedBeds,
            vacantBeds: floorVacantBeds,
            occupancyRate: floorOccupancyRate,
            rooms: fRooms.sort((a, b) =>
              a.roomNumber.localeCompare(b.roomNumber, undefined, {
                numeric: true,
              }),
            ),
          });
          floorsByBuilding.set(bId, list);
        }

        // Build buildings array
        let totalHousingCapacity = 0;
        let totalHousingOccupiedBeds = 0;
        let totalHousingOccupiedRooms = 0;
        const totalHousingRooms = rooms.length;

        const enrichedBuildings = buildings.map((b) => {
          const bFloors = floorsByBuilding.get(b.id) || [];
          let bTotalRooms = 0;
          let bOccupiedRooms = 0;
          let bCapacity = 0;
          let bOccupiedBeds = 0;

          for (const fl of bFloors) {
            bTotalRooms += fl.totalRooms;
            bOccupiedRooms += fl.occupiedRooms;
            bCapacity += fl.totalCapacity;
            bOccupiedBeds += fl.occupiedBeds;
          }

          const bVacantBeds = Math.max(0, bCapacity - bOccupiedBeds);
          const bOccupancyRate =
            bCapacity > 0
              ? Math.round((bOccupiedBeds / bCapacity) * 1000) / 10
              : 0;

          totalHousingCapacity += bCapacity;
          totalHousingOccupiedBeds += bOccupiedBeds;
          totalHousingOccupiedRooms += bOccupiedRooms;

          return {
            id: b.id,
            name: b.name,
            location: b.location,
            status: b.status,
            totalFloors: bFloors.length,
            totalRooms: bTotalRooms,
            occupiedRooms: bOccupiedRooms,
            availableRooms: Math.max(0, bTotalRooms - bOccupiedRooms),
            totalCapacity: bCapacity,
            occupiedBeds: bOccupiedBeds,
            vacantBeds: bVacantBeds,
            occupancyRate: bOccupancyRate,
            floors: bFloors.sort((a, b) =>
              String(a.floorNumber).localeCompare(
                String(b.floorNumber),
                undefined,
                {
                  numeric: true,
                },
              ),
            ),
          };
        });

        const totalHousingVacantBeds = Math.max(
          0,
          totalHousingCapacity - totalHousingOccupiedBeds,
        );
        const bedOccupancyRate =
          totalHousingCapacity > 0
            ? Math.round(
                (totalHousingOccupiedBeds / totalHousingCapacity) * 1000,
              ) / 10
            : 0;
        const roomOccupancyRate =
          totalHousingRooms > 0
            ? Math.round(
                (totalHousingOccupiedRooms / totalHousingRooms) * 1000,
              ) / 10
            : 0;

        const housingSummary = {
          propertyId,
          propertyName:
            propertyRow?.displayName || propertyRow?.name || "BedOps",
          propertyCode: propertyRow?.code || "",
          totalBuildings: buildings.length,
          totalFloors: floors.length,
          totalRooms: totalHousingRooms,
          occupiedRooms: totalHousingOccupiedRooms,
          availableRooms: Math.max(
            0,
            totalHousingRooms - totalHousingOccupiedRooms,
          ),
          totalCapacity: totalHousingCapacity,
          totalBeds: totalHousingCapacity,
          occupiedBeds: totalHousingOccupiedBeds,
          availableBeds: totalHousingVacantBeds,
          vacantBeds: totalHousingVacantBeds,
          bedOccupancyRate,
          roomOccupancyRate,
          totalProfiles: profiles.length,
          activeAssignments: assignments.length,
        };

        return {
          housing: housingSummary,
          summary: housingSummary,
          buildings: enrichedBuildings.sort((a, b) =>
            a.name.localeCompare(b.name),
          ),
        };
      });

      res.json({ success: true, ...data });
    } catch (err: any) {
      logger.error({ err }, "[DashboardHousingBreakdown] Error");
      res.status(500).json({
        success: false,
        message: err.message || "Failed to load housing breakdown",
      });
    }
  },
);

// ─── GET /dashboard/pending ────────────────────────────────────────────────
router.get(
  "/dashboard/pending",
  requirePermission("dashboard", "view"),
  async (req, res): Promise<void> => {
    const propertyId = getTenantId(req);
    if (!propertyId) {
      res.status(400).json({
        success: false,
        message: "معرّف الفندق مطلوب",
        messageEn: "propertyId is required",
      });
      return;
    }

    const today = new Date().toISOString().split("T")[0]!;
    const future7 = new Date(Date.now() + 7 * 86_400_000)
      .toISOString()
      .split("T")[0]!;
    const future30 = new Date(Date.now() + 30 * 86_400_000)
      .toISOString()
      .split("T")[0]!;

    const result = await withTenant(propertyId, async (tenantDb) => {
      const checkOuts = await safeSelect(() =>
        tenantDb
          .select({
            assignment: assignmentsTable,
            profile: profilesTable,
            room: roomsTable,
            building: buildingsTable,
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
          .where(
            and(
              statusEq(assignmentsTable.status, "active"),
              lte(assignmentsTable.expectedCheckOutDate, future7),
            ),
          )
          .limit(20),
      );

      const checkIns = await safeSelect(() =>
        tenantDb
          .select({
            reservation: reservationsTable,
            room: roomsTable,
            building: buildingsTable,
          })
          .from(reservationsTable)
          .leftJoin(roomsTable, eq(reservationsTable.roomId, roomsTable.id))
          .leftJoin(
            buildingsTable,
            eq(roomsTable.buildingId, buildingsTable.id),
          )
          .where(
            and(
              statusEq(reservationsTable.status, "upcoming"),
              lte(reservationsTable.checkInDate, future7),
            ),
          )
          .orderBy(reservationsTable.checkInDate)
          .limit(20),
      );

      const maintenanceRequests = await safeSelect(() =>
        tenantDb
          .select({
            maintenance: maintenanceTable,
            room: roomsTable,
            building: buildingsTable,
          })
          .from(maintenanceTable)
          .leftJoin(roomsTable, eq(maintenanceTable.roomId, roomsTable.id))
          .leftJoin(
            buildingsTable,
            eq(roomsTable.buildingId, buildingsTable.id),
          )
          .where(statusEq(maintenanceTable.status, "open"))
          .orderBy(desc(maintenanceTable.reportedAt))
          .limit(20),
      );

      const dirtyRooms = await safeSelect(() =>
        tenantDb
          .select({
            room: roomsTable,
            building: buildingsTable,
          })
          .from(roomsTable)
          .leftJoin(
            buildingsTable,
            eq(roomsTable.buildingId, buildingsTable.id),
          )
          .where(
            sql`lower(${roomsTable.status}) IN ('dirty', 'occupied_dirty')`,
          )
          .limit(15),
      );

      const expiringContracts = await safeSelect(() =>
        tenantDb
          .select({
            profile: profilesTable,
          })
          .from(profilesTable)
          .where(
            and(
              gte(profilesTable.contractEndDate, today),
              lte(profilesTable.contractEndDate, future30),
            ),
          )
          .orderBy(profilesTable.contractEndDate)
          .limit(10),
      );

      return {
        checkOuts,
        checkIns,
        maintenanceRequests,
        dirtyRooms,
        expiringContracts,
      };
    });

    const todayDate = new Date();
    todayDate.setHours(0, 0, 0, 0);

    const checkOutsEnriched = result.checkOuts.map((r) => {
      let daysRemaining = 0;
      if (r.assignment.expectedCheckOutDate) {
        const exp = new Date(r.assignment.expectedCheckOutDate);
        exp.setHours(0, 0, 0, 0);
        daysRemaining = Math.round(
          (exp.getTime() - todayDate.getTime()) / 86_400_000,
        );
      }
      const fullName = [r.profile?.firstName, r.profile?.lastName]
        .filter(Boolean)
        .join(" ");
      return {
        ...r.assignment,
        assignmentId: r.assignment.id,
        profileName: fullName || r.profile?.firstName || "Unknown",
        department: r.profile?.department || "",
        roomNumber: r.room?.roomNumber || "N/A",
        buildingName: r.building?.name || "",
        daysRemaining,
      };
    });

    const checkInsEnriched = result.checkIns.map((r) => {
      let daysUntil = 0;
      if (r.reservation.checkInDate) {
        const d = new Date(r.reservation.checkInDate);
        d.setHours(0, 0, 0, 0);
        daysUntil = Math.round(
          (d.getTime() - todayDate.getTime()) / 86_400_000,
        );
      }
      const fullName = [r.reservation.firstName, r.reservation.lastName]
        .filter(Boolean)
        .join(" ");
      return {
        ...r.reservation,
        guestName: fullName,
        roomNumber: r.room?.roomNumber || "Pending",
        buildingName: r.building?.name || "",
        daysUntil,
      };
    });

    const maintenanceEnriched = result.maintenanceRequests.map((r) => ({
      ...r.maintenance,
      roomNumber: r.room?.roomNumber || "N/A",
      buildingName: r.building?.name || "",
    }));

    const dirtyRoomsEnriched = result.dirtyRooms.map((r) => ({
      id: r.room.id,
      roomNumber: r.room.roomNumber,
      capacity: r.room.capacity,
      status: r.room.status,
      floorId: r.room.floorId,
      buildingName: r.building?.name || "Main",
      buildingId: r.room.buildingId,
    }));

    const expiringContractsEnriched = result.expiringContracts.map((r) => {
      let daysUntil = 0;
      if (r.profile.contractEndDate) {
        const d = new Date(r.profile.contractEndDate);
        d.setHours(0, 0, 0, 0);
        daysUntil = Math.round(
          (d.getTime() - todayDate.getTime()) / 86_400_000,
        );
      }
      const fullName = [r.profile.firstName, r.profile.lastName]
        .filter(Boolean)
        .join(" ");
      return {
        id: r.profile.id,
        profileId: r.profile.profileId,
        name: fullName,
        department: r.profile.department,
        jobTitle: r.profile.jobTitle,
        contractEndDate: r.profile.contractEndDate,
        daysUntil,
      };
    });

    res.json({
      checkOuts: checkOutsEnriched,
      checkIns: checkInsEnriched,
      maintenanceRequests: maintenanceEnriched,
      dirtyRooms: dirtyRoomsEnriched,
      expiringContracts: expiringContractsEnriched,
    });
  },
);

export default router;
