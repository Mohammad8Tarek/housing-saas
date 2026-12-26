/**
 * Hostings · import and export.
 *
 * The sheet is the guest-hosting book: the employee by code rather than by id,
 * the room by its number, and the dates as YYYY-MM-DD.
 *
 * Import is two steps, like the other modules: a dry run returns the plan and
 * every rejected row with its line, column and reason, and only dryRun false
 * writes. A file with a bad row is never half-imported. Every imported hosting
 * arrives PENDING - approval is a decision a person makes on the screen, not
 * something a spreadsheet can assert.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import {
  withTenant,
  hostingsTable,
  profilesTable,
  roomsTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTenantId } from "../lib/request-utils.js";
import { requirePermission } from "../middlewares/permissions.js";
import { validate } from "../middlewares/validate.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../lib/csv.js";
import { HostingsImportBody } from "../validation/schemas.js";
import { actorOf } from "./procurement/shared.js";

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

const TYPE_TO_AR: Record<string, string> = {
  SAME_ROOM: "في نفس الغرفة",
  SEPARATE_ROOM: "في غرفة منفصلة",
};
const TYPE_FROM_AR: Record<string, string> = Object.fromEntries(
  Object.entries(TYPE_TO_AR).map(([code, ar]) => [ar, code]),
);

const STATUS_TO_AR: Record<string, string> = {
  PENDING: "قيد الانتظار",
  APPROVED: "معتمد",
  REJECTED: "مرفوض",
  CHECKED_IN: "تم الدخول",
  CHECKED_OUT: "تم الخروج",
  CANCELLED: "ملغى",
};

type HostingRow = {
  employeeCode: string;
  hostingType: string;
  guestsCount: string;
  expectedFrom: string;
  expectedTo: string;
  roomNumber: string;
  notes: string;
};

const COLUMNS: CsvColumn<HostingRow>[] = [
  {
    key: "employeeCode",
    headerAr: "كود الموظف",
    headerEn: "Employee code",
    value: (r) => r.employeeCode,
  },
  {
    key: "hostingType",
    headerAr: "نوع الاستضافة",
    headerEn: "Hosting type",
    value: (r) => r.hostingType,
  },
  {
    key: "guestsCount",
    headerAr: "عدد الضيوف",
    headerEn: "Guests",
    value: (r) => r.guestsCount,
  },
  {
    key: "expectedFrom",
    headerAr: "من تاريخ",
    headerEn: "From",
    value: (r) => r.expectedFrom,
  },
  {
    key: "expectedTo",
    headerAr: "إلى تاريخ",
    headerEn: "To",
    value: (r) => r.expectedTo,
  },
  {
    key: "roomNumber",
    headerAr: "رقم الغرفة",
    headerEn: "Room",
    value: (r) => r.roomNumber,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/hostings/export.csv",
  requirePermission("guest_hosting", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            employeeCode: profilesTable.profileId,
            firstName: profilesTable.firstName,
            lastName: profilesTable.lastName,
            hostingType: hostingsTable.hostingType,
            guestsCount: hostingsTable.guestsCount,
            expectedFrom: hostingsTable.expectedFrom,
            expectedTo: hostingsTable.expectedTo,
            roomNumber: roomsTable.roomNumber,
            status: hostingsTable.status,
            notes: hostingsTable.notes,
          })
          .from(hostingsTable)
          .leftJoin(
            profilesTable,
            eq(hostingsTable.profileId, profilesTable.id),
          )
          .leftJoin(roomsTable, eq(hostingsTable.roomId, roomsTable.id))
          .orderBy(hostingsTable.expectedFrom, hostingsTable.id),
      );

      const body = toCsv(
        rows.map((r) => ({
          employeeCode: r.employeeCode ?? "",
          hostingType: TYPE_TO_AR[r.hostingType] ?? r.hostingType,
          guestsCount: String(r.guestsCount ?? ""),
          expectedFrom: r.expectedFrom,
          expectedTo: r.expectedTo,
          roomNumber: r.roomNumber ?? "",
          notes: [
            r.status ? (STATUS_TO_AR[r.status] ?? r.status) : "",
            r.notes ?? "",
          ]
            .filter(Boolean)
            .join(" - "),
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`hostings-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/hostings/import-template.csv",
  requirePermission("guest_hosting", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      employeeCode: "EMP-1001",
      hostingType: TYPE_TO_AR.SAME_ROOM,
      guestsCount: "2",
      expectedFrom: new Date().toISOString().slice(0, 10),
      expectedTo: new Date().toISOString().slice(0, 10),
      roomNumber: "",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("hostings-template.csv")
      .send(body);
  },
);

router.post(
  "/hostings/import",
  requirePermission("guest_hosting", "create"),
  validate({ body: HostingsImportBody }),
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
      const actor = actorOf(req);

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "employeeCode", headerAr: "كود الموظف" },
        { key: "expectedFrom", headerAr: "من تاريخ" },
        { key: "expectedTo", headerAr: "إلى تاريخ" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "أعمدة ناقصة في الملف",
          messageEn: "missing columns",
          data: {
            missingColumns: missing,
            issues: [
              issue(
                1,
                missing.join(", "),
                "The file is missing required columns.",
                "الملف ناقص أعمدة مطلوبة.",
              ),
            ],
          },
        });
        return;
      }

      const result = await withTenant(propertyId, async (tenantDb) => {
        const people = await tenantDb
          .select({ id: profilesTable.id, profileId: profilesTable.profileId })
          .from(profilesTable);
        const profileByCode = new Map(
          people.map((p) => [
            String(p.profileId ?? "")
              .trim()
              .toLowerCase(),
            p.id,
          ]),
        );
        const rooms = await tenantDb
          .select({ id: roomsTable.id, roomNumber: roomsTable.roomNumber })
          .from(roomsTable);
        const roomByNumber = new Map(
          rooms.map((r) => [String(r.roomNumber ?? "").trim(), r.id]),
        );

        const issues: ImportIssue[] = [];
        const accepted: {
          line: number;
          profileId: number;
          hostingType: string;
          guestsCount: number;
          expectedFrom: string;
          expectedTo: string;
          roomId: number | null;
          notes: string;
        }[] = [];

        for (const { line, values } of parsed.rows) {
          const row: HostingRow = {
            employeeCode: (values["كود الموظف"] ?? "").trim(),
            hostingType: (values["نوع الاستضافة"] ?? "").trim(),
            guestsCount: (values["عدد الضيوف"] ?? "").trim(),
            expectedFrom: (values["من تاريخ"] ?? "").trim(),
            expectedTo: (values["إلى تاريخ"] ?? "").trim(),
            roomNumber: (values["رقم الغرفة"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          const profileId = profileByCode.get(row.employeeCode.toLowerCase());
          if (!row.employeeCode || profileId === undefined) {
            issues.push(
              issue(
                line,
                "كود الموظف",
                "No employee has this code.",
                "لا يوجد موظف بهذا الكود.",
              ),
            );
            continue;
          }
          if (
            !DATE_RE.test(row.expectedFrom) ||
            !DATE_RE.test(row.expectedTo)
          ) {
            issues.push(
              issue(
                line,
                "من تاريخ",
                "Use YYYY-MM-DD for both dates.",
                "اكتب التاريخين بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.expectedTo < row.expectedFrom) {
            issues.push(
              issue(
                line,
                "إلى تاريخ",
                "The end date is before the start date.",
                "تاريخ النهاية قبل تاريخ البداية.",
              ),
            );
            continue;
          }
          const hostingType =
            TYPE_FROM_AR[row.hostingType] ??
            (TYPE_TO_AR[row.hostingType] ? row.hostingType : "SAME_ROOM");
          let roomId: number | null = null;
          if (row.roomNumber) {
            roomId = roomByNumber.get(row.roomNumber) ?? null;
            if (roomId === null) {
              issues.push(
                issue(
                  line,
                  "رقم الغرفة",
                  "No room has this number.",
                  "لا توجد غرفة بهذا الرقم.",
                ),
              );
              continue;
            }
          }
          if (hostingType === "SEPARATE_ROOM" && roomId === null) {
            issues.push(
              issue(
                line,
                "رقم الغرفة",
                "A separate-room hosting needs a room number.",
                "الاستضافة في غرفة منفصلة تحتاج رقم الغرفة.",
              ),
            );
            continue;
          }
          const guests = row.guestsCount ? Number(row.guestsCount) : 1;
          if (!Number.isInteger(guests) || guests < 1) {
            issues.push(
              issue(
                line,
                "عدد الضيوف",
                "Use a whole number of one or more.",
                "اكتب عدداً صحيحاً أكبر من صفر.",
              ),
            );
            continue;
          }
          accepted.push({
            line,
            profileId,
            hostingType,
            guestsCount: guests,
            expectedFrom: row.expectedFrom,
            expectedTo: row.expectedTo,
            roomId,
            notes: row.notes,
          });
        }

        if (dryRun) {
          return {
            total: parsed.rows.length,
            toCreate: accepted.length,
            issues,
            written: 0,
          };
        }

        let written = 0;
        for (const a of accepted) {
          await tenantDb.insert(hostingsTable).values({
            profileId: a.profileId,
            hostingType: a.hostingType,
            guestsCount: a.guestsCount,
            expectedFrom: a.expectedFrom,
            expectedTo: a.expectedTo,
            roomId: a.roomId,
            status: "PENDING",
            notes: a.notes,
            createdBy: actor.name,
          } as never);
          written += 1;
        }
        return {
          total: parsed.rows.length,
          toCreate: accepted.length,
          issues,
          written,
        };
      });

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
