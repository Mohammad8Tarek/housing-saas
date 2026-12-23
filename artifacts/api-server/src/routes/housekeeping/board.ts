/**
 * Housekeeping · the cleaning board as a file.
 *
 * Housekeeping in this product is a view over rooms: the board lists every
 * room with its cleaning state, and the bulk buttons move those states. There
 * is no separate housekeeping record, so the board itself is what a supervisor
 * exports at the start of a shift and what comes back marked up at the end.
 *
 * Import is deliberately narrow: a room number and a state. It moves the same
 * three states the buttons move (متسخ / نظيف / صيانة) and nothing else, so a
 * sheet cannot silently change a room's type, capacity or occupancy.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  roomsTable,
  buildingsTable,
  floorsTable,
} from "@workspace/db";
import { asc, eq } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import {
  csvTemplate,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
} from "../../lib/csv.js";

const router: Router = Router();

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف الفندق مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

type BoardRow = {
  buildingName: string;
  floorNumber: string;
  roomNumber: string;
  occupancy: string;
  status: string;
  notes: string;
};

/** Room state as the board shows it, in the words the screen uses. */
const STATUS_TO_AR: Record<string, string> = {
  available: "متاح",
  clean: "نظيف",
  dirty: "متسخ",
  vacant_dirty: "متسخ",
  occupied: "مشغول",
  occupied_clean: "مشغول ونظيف",
  occupied_dirty: "مشغول ومتسخ",
  maintenance: "صيانة",
  out_of_service: "خارج الخدمة",
  blocked: "محجوب",
};

const COLUMNS: CsvColumn<BoardRow>[] = [
  {
    key: "buildingName",
    headerAr: "المبنى",
    headerEn: "Building",
    value: (r) => r.buildingName,
  },
  {
    key: "floorNumber",
    headerAr: "الطابق",
    headerEn: "Floor",
    value: (r) => r.floorNumber,
  },
  {
    key: "roomNumber",
    headerAr: "رقم الغرفة",
    headerEn: "Room",
    value: (r) => r.roomNumber,
  },
  {
    key: "occupancy",
    headerAr: "الإشغال",
    headerEn: "Occupancy",
    value: (r) => r.occupancy,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "State",
    value: (r) => r.status,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

/** What a sheet may ask for, and the state it becomes on a room. */
const CLEANING_BY_AR: Record<string, "dirty" | "clean" | "maintenance"> = {
  متسخ: "dirty",
  نظيف: "clean",
  صيانة: "maintenance",
  dirty: "dirty",
  clean: "clean",
  maintenance: "maintenance",
};

const OCCUPIED = new Set(["occupied", "occupied_clean", "occupied_dirty"]);

/** The state a room lands in, given what it is now and what the sheet says. */
function nextStatus(
  current: string,
  asked: "dirty" | "clean" | "maintenance",
): string {
  const now = String(current || "")
    .toLowerCase()
    .trim();
  const occupied = OCCUPIED.has(now) || now.startsWith("occupied");
  if (asked === "maintenance") return "maintenance";
  if (asked === "clean") return occupied ? "occupied" : "available";
  return occupied ? "occupied_dirty" : "dirty";
}

async function boardRows(propertyId: number): Promise<BoardRow[]> {
  return withTenant(propertyId, async (tenantDb) => {
    const rows = await tenantDb
      .select({
        roomNumber: roomsTable.roomNumber,
        status: roomsTable.status,
        occupancy: roomsTable.currentOccupancy,
        notes: roomsTable.notes,
        buildingName: buildingsTable.name,
        floorNumber: floorsTable.floorNumber,
      })
      .from(roomsTable)
      .leftJoin(buildingsTable, eq(buildingsTable.id, roomsTable.buildingId))
      .leftJoin(floorsTable, eq(floorsTable.id, roomsTable.floorId))
      .orderBy(asc(roomsTable.roomNumber));

    return rows.map((r) => ({
      buildingName: r.buildingName ?? "",
      floorNumber:
        r.floorNumber === null || r.floorNumber === undefined
          ? ""
          : String(r.floorNumber),
      roomNumber: r.roomNumber,
      occupancy: String(r.occupancy ?? 0),
      status:
        STATUS_TO_AR[String(r.status || "").toLowerCase()] ??
        String(r.status ?? ""),
      notes: r.notes ?? "",
    }));
  });
}

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/board/export.csv",
  requirePermission("housekeeping", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;
      const rows = await boardRows(propertyId);
      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `housekeeping-board-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(toCsv(rows, COLUMNS));
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/board/template.csv",
  requirePermission("housekeeping", "view"),
  (_req: Request, res: Response): void => {
    res
      .type("text/csv; charset=utf-8")
      .attachment("housekeeping-board-template.csv")
      .send(
        csvTemplate(COLUMNS, {
          buildingName: "المبنى الرئيسي",
          floorNumber: "1",
          roomNumber: "101",
          occupancy: "0",
          status: "نظيف",
          notes: "الحالة تُقبل: متسخ أو نظيف أو صيانة",
        }),
      );
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

type Issue = {
  line: number;
  column: string;
  message: string;
  messageAr: string;
};

router.post(
  "/board/import",
  requirePermission("housekeeping", "edit"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({
          success: false,
          message: "ملف CSV مطلوب",
          messageEn: "csv is required",
        });
        return;
      }
      const dryRun = body.dryRun !== false;
      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "roomNumber", headerAr: "رقم الغرفة" },
        { key: "status", headerAr: "الحالة" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: `Missing columns: ${missing.join(", ")}`,
          messageAr: `أعمدة ناقصة: ${missing.join("، ")}`,
        });
        return;
      }

      const rooms = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            id: roomsTable.id,
            roomNumber: roomsTable.roomNumber,
            status: roomsTable.status,
          })
          .from(roomsTable),
      );
      const byNumber = new Map(
        rooms.map((r) => [String(r.roomNumber).trim(), r]),
      );

      const issues: Issue[] = [];
      const plan: {
        id: number;
        roomNumber: string;
        from: string;
        to: string;
      }[] = [];
      const seen = new Set<string>();

      parsed.rows.forEach((row) => {
        const roomNumber = String(row.values["رقم الغرفة"] ?? "").trim();
        const askedRaw = String(row.values["الحالة"] ?? "").trim();
        if (!roomNumber && !askedRaw) return;

        if (!roomNumber) {
          issues.push({
            line: row.line,
            column: "رقم الغرفة",
            message: "Room number is empty.",
            messageAr: "رقم الغرفة فارغ.",
          });
          return;
        }
        if (seen.has(roomNumber)) {
          issues.push({
            line: row.line,
            column: "رقم الغرفة",
            message: `Room ${roomNumber} appears twice in the file.`,
            messageAr: `الغرفة ${roomNumber} مكررة في الملف.`,
          });
          return;
        }
        seen.add(roomNumber);

        const room = byNumber.get(roomNumber);
        if (!room) {
          issues.push({
            line: row.line,
            column: "رقم الغرفة",
            message: `No room ${roomNumber} in this property.`,
            messageAr: `لا توجد غرفة ${roomNumber} في هذا الفندق.`,
          });
          return;
        }

        const asked =
          CLEANING_BY_AR[askedRaw.toLowerCase()] ?? CLEANING_BY_AR[askedRaw];
        if (!asked) {
          issues.push({
            line: row.line,
            column: "الحالة",
            message: `Unknown state "${askedRaw}". Use متسخ, نظيف or صيانة.`,
            messageAr: `الحالة "${askedRaw}" غير معروفة — استخدم متسخ أو نظيف أو صيانة.`,
          });
          return;
        }

        plan.push({
          id: room.id,
          roomNumber,
          from: room.status,
          to: nextStatus(room.status, asked),
        });
      });

      const toChange = plan.filter((p) => p.from !== p.to);

      if (!dryRun && issues.length === 0 && toChange.length > 0) {
        await withTenant(propertyId, async (tenantDb) => {
          for (const p of toChange) {
            await tenantDb
              .update(roomsTable)
              .set({ status: p.to })
              .where(eq(roomsTable.id, p.id));
          }
        });
        await logActivity({
          req,
          propertyId,
          username: actorOf(req).name,
          userId: actorOf(req).userId,
          action: `Housekeeping board import: ${toChange.length} room(s) updated`,
          module: "housekeeping",
          entityType: "room",
        });
      }

      res.json({
        success: true,
        data: {
          total: parsed.rows.length,
          toUpdate: toChange.length,
          unchanged: plan.length - toChange.length,
          issues,
          dryRun,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
