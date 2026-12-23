/**
 * Front desk: the working lists (Arrivals, Departures, In House, Room
 * Assignment, Manage Reservation) and the end-of-day console.
 *
 * Same rules as the rest of the front office: resolve the property, check the
 * caller may act in it (assertPropertyAccess), run every query inside
 * withTenant, and sit behind the front_office permission module. Mounted after
 * licenseGuard(), so an expired licence is read-only and a suspended property
 * is refused.
 */
import { badInput } from "../utils/error-response.js";
import { bookedBed, findBookingClash } from "../lib/booking-clash.js";
import { Router } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import { withTenant } from "@workspace/db";
import { requireAnyPermission } from "../middlewares/permissions.js";
import { assertPropertyAccess, getTenantId, su } from "../lib/request-utils.js";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";
import { addDays, isValidDate } from "../lib/rates.js";
import { todayIn } from "../lib/business-date.js";
import {
  DESK_LISTS,
  DESK_STATES,
  belongsToList,
  dayOf,
  deriveDeskState,
  nightsOf,
  type DeskList,
  type DeskState,
} from "../lib/desk-state.js";

const router: Router = Router();
const BUSINESS_TIMEZONE = process.env.BUSINESS_TIMEZONE || "Africa/Cairo";

type Row = Record<string, any>;

function resolveProperty(req: any, res: any): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res
      .status(400)
      .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
    return null;
  }
  if (!assertPropertyAccess(req, res, propertyId)) return null;
  return propertyId;
}

function fail(
  res: any,
  err: any,
  tag: string,
  message: string,
  messageEn?: string,
) {
  logger.error({ err }, `[front-desk/${tag}] Error`);
  res
    .status(500)
    .json(
      messageEn ? { error: message, errorEn: messageEn } : { error: message },
    );
}

/** The property's business date; falls back to today until a row exists. */
async function currentBusinessDate(tenantDb: any): Promise<string> {
  const r = await tenantDb.execute(
    sql`SELECT business_date FROM business_dates ORDER BY id LIMIT 1`,
  );
  const v = r.rows?.[0]?.business_date;
  return v ? String(v) : todayIn(BUSINESS_TIMEZONE);
}

const optDate = z
  .string()
  .optional()
  .transform((v) => (v && isValidDate(v) ? v : undefined));
const optText = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim().slice(0, 120) : undefined));
const optBool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const ListQuery = z.object({
  list: z.enum(DESK_LISTS as unknown as [DeskList, ...DeskList[]]),
  name: optText,
  firstName: optText,
  company: optText,
  room: optText,
  confirmation: optText,
  status: optText,
  createdBy: optText,
  cancelledBy: optText,
  createdOn: optDate,
  cancelledOn: optDate,
  arrivalFrom: optDate,
  arrivalTo: optDate,
  departureFrom: optDate,
  departureTo: optDate,
  checkedIn: optBool,
  checkedOut: optBool,
  sort: z
    .enum(["name", "arrival", "departure", "room", "confirmation", "created"])
    .optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

const SORTERS: Record<string, (a: Row, b: Row) => number> = {
  name: (a, b) =>
    `${a.lastName} ${a.firstName}`.localeCompare(
      `${b.lastName} ${b.firstName}`,
    ),
  arrival: (a, b) => a.checkInDate.localeCompare(b.checkInDate),
  departure: (a, b) => a.checkOutDate.localeCompare(b.checkOutDate),
  room: (a, b) =>
    (a.roomNumber ?? "").localeCompare(b.roomNumber ?? "", undefined, {
      numeric: true,
    }),
  confirmation: (a, b) => a.id - b.id,
  created: (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)),
};

router.get(
  "/front-office/desk/reservations",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const parsed = ListQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }
    const q = parsed.data;
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const businessDate = await currentBusinessDate(tenantDb);
        const conds: any[] = [];
        const like = (v: string) =>
          `%${v.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
        if (q.name) conds.push(sql`r.last_name ILIKE ${like(q.name)}`);
        if (q.firstName)
          conds.push(sql`r.first_name ILIKE ${like(q.firstName)}`);
        if (q.company)
          conds.push(
            sql`COALESCE(r.company_name, '') ILIKE ${like(q.company)}`,
          );
        if (q.room)
          conds.push(sql`COALESCE(rm.room_number, '') ILIKE ${like(q.room)}`);
        if (q.confirmation) {
          const id = Number(String(q.confirmation).replace(/\D/g, ""));
          if (id) conds.push(sql`r.id = ${id}`);
          else conds.push(sql`FALSE`);
        }
        if (q.createdBy)
          conds.push(
            sql`COALESCE(r.created_by, '') ILIKE ${like(q.createdBy)}`,
          );
        if (q.cancelledBy)
          conds.push(
            sql`COALESCE(r.cancelled_by, '') ILIKE ${like(q.cancelledBy)}`,
          );
        if (q.createdOn)
          conds.push(
            sql`(r.created_at AT TIME ZONE ${BUSINESS_TIMEZONE})::date = ${q.createdOn}::date`,
          );
        if (q.cancelledOn)
          conds.push(
            sql`(r.cancelled_at AT TIME ZONE ${BUSINESS_TIMEZONE})::date = ${q.cancelledOn}::date`,
          );
        const where = conds.length
          ? sql`WHERE ${sql.join(conds, sql` AND `)}`
          : sql``;
        const rows = await tenantDb.execute(
          sql`SELECT r.id, r.first_name, r.last_name, r.company_name, r.room_type,
                     r.room_id, rm.room_number, r.check_in_date, r.check_out_date,
                     r.status, r.created_at, r.created_by, r.cancelled_at,
                     r.cancelled_by, r.guest_phone
                FROM reservations r
                LEFT JOIN rooms rm ON rm.id = r.room_id
                ${where}
                ORDER BY r.id DESC
                LIMIT 5000`,
        );

        const wantStates = q.status
          ? new Set(
              q.status
                .toUpperCase()
                .replace(/ /g, "_")
                .split(",")
                .filter((s) => (DESK_STATES as readonly string[]).includes(s)),
            )
          : null;

        let items = (rows.rows ?? []).map((r: Row) => {
          const base = {
            id: Number(r.id),
            firstName: r.first_name ?? "",
            lastName: r.last_name ?? "",
            company: r.company_name ?? "",
            roomType: r.room_type ?? "",
            roomId: r.room_id ? Number(r.room_id) : null,
            roomNumber: r.room_number ?? null,
            checkInDate: dayOf(r.check_in_date),
            checkOutDate: dayOf(r.check_out_date),
            status: String(r.status ?? ""),
            createdAt: r.created_at,
            createdBy: r.created_by ?? null,
            cancelledAt: r.cancelled_at ?? null,
            cancelledBy: r.cancelled_by ?? null,
            phone: r.guest_phone ?? "",
          };
          const state = deriveDeskState(base, businessDate);
          return {
            ...base,
            state,
            nights: nightsOf(base.checkInDate, base.checkOutDate),
          };
        });

        items = items.filter((it: Row) => {
          if (wantStates && !wantStates.has(it.state)) return false;
          return belongsToList(
            q.list,
            it.state as DeskState,
            it as any,
            businessDate,
            { checkedIn: q.checkedIn, checkedOut: q.checkedOut },
            { from: q.arrivalFrom, to: q.arrivalTo },
            { from: q.departureFrom, to: q.departureTo },
          );
        });

        const sorter = SORTERS[q.sort ?? "name"];
        items.sort(sorter as any);
        if (q.dir === "desc") items.reverse();

        const total = items.length;
        const limit = q.limit ?? 100;
        const page = q.page ?? 1;
        return {
          businessDate,
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
          reservations: items.slice((page - 1) * limit, page * limit),
        };
      });
      res.json(out);
    } catch (err) {
      fail(res, err, "list", "تعذّر تحميل القائمة", "Failed to load the list");
    }
  },
);

// Assign a room to an arrival without checking them in (Opera's Assign Room).
// Capacity and availability are re-validated by the check-in itself.
const AssignBody = z.object({ roomNumber: z.string().trim().min(1).max(40) });

router.patch(
  "/front-office/desk/reservations/:id/room",
  requireAnyPermission(["front_office", "edit"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const id = Number(req.params.id);
    const parsed = AssignBody.safeParse(req.body ?? {});
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
      res.status(400).json({
        error: "البيانات المرسلة غير صحيحة",
        errorEn: "Invalid request",
      });
      return;
    }
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const found = await tenantDb.execute(
          sql`SELECT status, check_in_date, check_out_date, bed_number, notes
                FROM reservations WHERE id = ${id}`,
        );
        const rsv = found.rows?.[0] as Row | undefined;
        if (!rsv)
          return {
            code: 404,
            message: "الحجز غير موجود",
            messageEn: "Reservation not found",
          } as const;
        if (String(rsv.status).toUpperCase() !== "UPCOMING")
          return {
            code: 409,
            message: "لا يمكن تعيين غرفة إلا لحجز لم يصل بعد",
            messageEn:
              "Only a reservation that has not arrived can be assigned a room",
          } as const;
        const room = await tenantDb.execute(
          sql`SELECT id, room_number, status FROM rooms WHERE room_number = ${parsed.data.roomNumber} LIMIT 1`,
        );
        const rm = room.rows?.[0] as Row | undefined;
        if (!rm)
          return {
            code: 404,
            message: "الغرفة غير موجودة",
            messageEn: "Room not found",
          } as const;
        if (["out_of_order", "out_of_service"].includes(String(rm.status))) {
          return {
            code: 409,
            message: `الغرفة ${rm.room_number} خارج الخدمة.`,
            messageEn: `Room ${rm.room_number} is out of order.`,
          } as const;
        }
        const clash = await findBookingClash(tenantDb, {
          roomId: Number(rm.id),
          bed: bookedBed({
            bedNumber: rsv.bed_number as string,
            notes: rsv.notes as string,
          }),
          from: String(rsv.check_in_date ?? ""),
          to: rsv.check_out_date ? String(rsv.check_out_date) : null,
          exceptReservationId: id,
        });
        if (clash) {
          return {
            code: clash.status,
            message: clash.messageAr,
            messageEn: clash.errorEn,
          } as const;
        }
        await tenantDb.execute(
          sql`UPDATE reservations SET room_id = ${Number(rm.id)} WHERE id = ${id}`,
        );
        return {
          ok: true as const,
          roomId: Number(rm.id),
          roomNumber: rm.room_number,
        };
      });
      if ("code" in out) {
        res
          .status(Number(out.code))
          .json({ error: out.message, errorEn: out.messageEn });
        return;
      }
      const actor = su(req);
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: `تعيين غرفة ${out.roomNumber} للحجز #${id}`,
        actionType: "UPDATE",
        module: "front_office",
        entityType: "reservation",
        entityId: id,
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "assign-room",
        "تعذّر تعيين الغرفة",
        "Failed to assign the room",
      );
    }
  },
);

// ─── end of day console ──────────────────────────────────────────────────────

router.get(
  "/front-office/end-of-day/overview",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const businessDate = await currentBusinessDate(tenantDb);
        const rows = await tenantDb.execute(
          sql`SELECT status, check_in_date, check_out_date, room_id FROM reservations
               WHERE status IN ('UPCOMING', 'CHECKED_IN')`,
        );
        let arrivals = 0;
        let departures = 0;
        for (const r of rows.rows ?? []) {
          const row = {
            status: String(r.status),
            checkInDate: dayOf(r.check_in_date as string),
            checkOutDate: dayOf(r.check_out_date as string),
            roomId: r.room_id ? Number(r.room_id) : null,
          };
          const state = deriveDeskState(row, businessDate);
          if (state === "ARRIVAL" && row.checkInDate === businessDate)
            arrivals++;
          if (state === "DEPARTURE") departures++;
        }
        const folios = await tenantDb.execute(
          sql`SELECT COUNT(*)::int AS n FROM folios WHERE status = 'open'`,
        );
        return {
          businessDate,
          arrivals,
          departures,
          openFolios: Number(folios.rows?.[0]?.n ?? 0),
        };
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "eod-overview",
        "تعذّر تحميل ملخص إقفال اليوم",
        "Failed to load the end-of-day overview",
      );
    }
  },
);

const ReportsQuery = z.object({
  date: optDate,
  name: optText,
  status: optText,
});

function reportRow(r: Row) {
  return {
    id: Number(r.id),
    businessDate: r.business_date,
    kind: r.kind,
    name: r.name,
    status: r.status,
    generatedAt: r.generated_at,
    generatedBy: r.generated_by,
    filedAt: r.filed_at,
    filedBy: r.filed_by,
    sentAt: r.sent_at,
  };
}

router.get(
  "/front-office/end-of-day/reports",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const parsed = ReportsQuery.safeParse(req.query);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "بيانات البحث غير صحيحة", errorEn: "Invalid search" });
      return;
    }
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const businessDate = await currentBusinessDate(tenantDb);
        const date = parsed.data.date ?? addDays(businessDate, -1);
        const conds: any[] = [sql`business_date = ${date}`];
        if (parsed.data.name)
          conds.push(sql`name ILIKE ${`%${parsed.data.name}%`}`);
        const statuses = (parsed.data.status ?? "")
          .split(",")
          .filter((s) => ["filed", "sent", "not_processed"].includes(s));
        if (statuses.length)
          conds.push(
            sql`status IN (${sql.join(
              statuses.map((s) => sql`${s}`),
              sql`, `,
            )})`,
          );
        const rows = await tenantDb.execute(
          sql`SELECT id, business_date, kind, name, status, generated_at,
                     generated_by, filed_at, filed_by, sent_at
                FROM end_of_day_reports
               WHERE ${sql.join(conds, sql` AND `)}
               ORDER BY id`,
        );
        return {
          businessDate,
          date,
          reports: (rows.rows ?? []).map(reportRow),
        };
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "eod-reports",
        "تعذّر تحميل تقارير إقفال اليوم",
        "Failed to load the end-of-day reports",
      );
    }
  },
);

router.get(
  "/front-office/end-of-day/reports/:id",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res
        .status(400)
        .json({ error: "بيانات التقرير غير صحيحة", errorEn: "Invalid report" });
      return;
    }
    try {
      const row = await withTenant(propertyId, async (tenantDb) => {
        const r = await tenantDb.execute(
          sql`SELECT * FROM end_of_day_reports WHERE id = ${id}`,
        );
        return (r.rows?.[0] as Row) ?? null;
      });
      if (!row) {
        res
          .status(404)
          .json({ error: "التقرير غير موجود", errorEn: "Report not found" });
        return;
      }
      res.json({ ...reportRow(row), data: row.data ?? {} });
    } catch (err) {
      fail(
        res,
        err,
        "eod-report",
        "تعذّر تحميل التقرير",
        "Failed to load the report",
      );
    }
  },
);

router.post(
  "/front-office/end-of-day/reports/:id/file",
  requireAnyPermission(["front_office", "edit"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res
        .status(400)
        .json({ error: "بيانات التقرير غير صحيحة", errorEn: "Invalid report" });
      return;
    }
    try {
      const actor = su(req);
      const row = await withTenant(propertyId, async (tenantDb) => {
        const r = await tenantDb.execute(
          sql`UPDATE end_of_day_reports
                 SET status = 'filed', filed_at = NOW(), filed_by = ${actor.username ?? null}
               WHERE id = ${id} AND status = 'not_processed'
               RETURNING id, business_date, kind, name, status, generated_at,
                         generated_by, filed_at, filed_by, sent_at`,
        );
        return (r.rows?.[0] as Row) ?? null;
      });
      if (!row) {
        res.status(409).json({
          error: "التقرير غير موجود أو سبق حفظه",
          errorEn: "Report not found or already filed",
        });
        return;
      }
      res.json(reportRow(row));
    } catch (err) {
      fail(
        res,
        err,
        "eod-file",
        "تعذّر حفظ التقرير",
        "Failed to file the report",
      );
    }
  },
);

export default router;
