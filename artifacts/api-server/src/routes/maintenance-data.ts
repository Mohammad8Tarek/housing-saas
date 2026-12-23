/**
 * Maintenance · import and export.
 *
 * The sheet is the ticket book: a room number rather than a room id, the
 * problem in the words the screen uses, and the dates as YYYY-MM-DD.
 *
 * Import is two steps. The first call parses and validates every row and
 * returns a plan - how many will be created and every rejected row with its
 * line number, column and reason. Nothing is written. The second call, with
 * dryRun false, writes exactly the rows the plan accepted, so a file with a bad
 * row is never half-imported.
 *
 * A ticket is a record of something that happened in a room: import creates
 * tickets, it never rewrites one. History stays history.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, maintenanceTable, roomsTable } from "@workspace/db";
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
import { MaintenanceImportBody } from "../validation/schemas.js";
import { SERVICE_LABELS } from "../lib/maintenance-daily-report.js";

const router: Router = Router();

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({
      success: false,
      message: "معرّف العقار مطلوب",
      messageEn: "propertyId required",
    });
    return null;
  }
  return propertyId;
}

// The words the screen and the daily report already use.
const STATUS_TO_AR: Record<string, string> = {
  open: "مفتوح",
  pending: "معلق",
  in_progress: "قيد التنفيذ",
  resolved: "تم الحل",
  closed: "مغلق",
};
const PRIORITY_TO_AR: Record<string, string> = {
  low: "منخفضة",
  medium: "متوسطة",
  high: "عالية",
  urgent: "عاجلة",
};
/** The department a ticket belongs to, in the words the screen uses. */
const CATEGORY_TO_AR: Record<string, string> = {
  maintenance: "صيانة",
  housekeeping: "تدبير منزلي",
  general: "عام",
};
const CATEGORY_FROM_AR: Record<string, string> = {
  صيانة: "maintenance",
  "تدبير منزلي": "housekeeping",
  عام: "general",
  maintenance: "maintenance",
  housekeeping: "housekeeping",
  general: "general",
};

const PRIORITY_FROM_AR: Record<string, string> = Object.fromEntries(
  Object.entries(PRIORITY_TO_AR).map(([code, ar]) => [ar, code]),
);
const SERVICE_FROM_AR: Record<string, string> = Object.fromEntries(
  Object.entries(SERVICE_LABELS).map(([code, label]) => [label.ar, code]),
);

type TicketRow = {
  roomNumber: string;
  category: string;
  problemType: string;
  description: string;
  priority: string;
  reportedBy: string;
  dueDate: string;
  notes: string;
};

const COLUMNS: CsvColumn<TicketRow>[] = [
  {
    key: "roomNumber",
    headerAr: "الغرفة",
    headerEn: "Room",
    value: (r) => r.roomNumber,
  },
  {
    key: "category",
    headerAr: "القسم",
    headerEn: "Department",
    value: (r) => r.category,
  },
  {
    key: "problemType",
    headerAr: "نوع المشكلة",
    headerEn: "Problem",
    value: (r) => r.problemType,
  },
  {
    key: "description",
    headerAr: "الوصف",
    headerEn: "Description",
    value: (r) => r.description,
  },
  {
    key: "priority",
    headerAr: "الأولوية",
    headerEn: "Priority",
    value: (r) => r.priority,
  },
  {
    key: "reportedBy",
    headerAr: "أبلغ عنها",
    headerEn: "Reported by",
    value: (r) => r.reportedBy,
  },
  {
    key: "dueDate",
    headerAr: "تاريخ الاستحقاق",
    headerEn: "Due date",
    value: (r) => r.dueDate,
  },
  {
    key: "notes",
    headerAr: "ملاحظات",
    headerEn: "Notes",
    value: (r) => r.notes,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/maintenance/export.csv",
  requirePermission("maintenance", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            id: maintenanceTable.id,
            roomNumber: roomsTable.roomNumber,
            category: maintenanceTable.category,
            problemType: maintenanceTable.problemType,
            description: maintenanceTable.description,
            status: maintenanceTable.status,
            priority: maintenanceTable.priority,
            reportedBy: maintenanceTable.reportedBy,
            reportedAt: maintenanceTable.reportedAt,
            dueDate: maintenanceTable.dueDate,
            notes: maintenanceTable.notes,
          })
          .from(maintenanceTable)
          .leftJoin(roomsTable, eq(maintenanceTable.roomId, roomsTable.id))
          .orderBy(maintenanceTable.id),
      );

      const body = toCsv(
        rows.map((r) => ({
          roomNumber: r.roomNumber ?? "",
          category:
            CATEGORY_TO_AR[String(r.category).toLowerCase()] ?? r.category,
          problemType: SERVICE_LABELS[r.problemType]?.ar ?? r.problemType,
          description: r.description,
          // The screen stores some of these in capitals and some in lower case;
          // the sheet speaks one language, so compare without case.
          priority:
            PRIORITY_TO_AR[String(r.priority).toLowerCase()] ?? r.priority,
          reportedBy: r.reportedBy ?? "",
          dueDate: r.dueDate ?? "",
          notes: r.notes ?? "",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`maintenance-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/maintenance/import-template.csv",
  requirePermission("maintenance", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      roomNumber: "101",
      category: "صيانة",
      problemType: SERVICE_LABELS.plumbing?.ar ?? "سباكة",
      description: "الصنبور يقطر",
      priority: PRIORITY_TO_AR.medium,
      reportedBy: "",
      dueDate: "",
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("maintenance-template.csv")
      .send(body);
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

router.post(
  "/maintenance/import",
  requirePermission("maintenance", "create"),
  validate({ body: MaintenanceImportBody }),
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
        { key: "roomNumber", headerAr: "الغرفة" },
        { key: "problemType", headerAr: "نوع المشكلة" },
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
        const rooms = await tenantDb
          .select({ id: roomsTable.id, roomNumber: roomsTable.roomNumber })
          .from(roomsTable);
        const roomByNumber = new Map(
          rooms.map((r) => [String(r.roomNumber).trim(), r.id]),
        );

        const issues: ImportIssue[] = [];
        const accepted: {
          line: number;
          row: TicketRow;
          roomId: number;
          problemType: string;
        }[] = [];

        for (const { line, values } of parsed.rows) {
          const row: TicketRow = {
            roomNumber: (values["الغرفة"] ?? "").trim(),
            category:
              CATEGORY_FROM_AR[(values["القسم"] ?? "").trim()] ??
              (values["القسم"] ?? "").trim(),
            problemType: (values["نوع المشكلة"] ?? "").trim(),
            description: (values["الوصف"] ?? "").trim(),
            priority: (values["الأولوية"] ?? "").trim(),
            reportedBy: (values["أبلغ عنها"] ?? "").trim(),
            dueDate: (values["تاريخ الاستحقاق"] ?? "").trim(),
            notes: (values["ملاحظات"] ?? "").trim(),
          };

          const roomId = roomByNumber.get(row.roomNumber);
          if (!row.roomNumber || roomId === undefined) {
            issues.push(
              issue(
                line,
                "الغرفة",
                "No room has this number.",
                "لا توجد غرفة بهذا الرقم.",
              ),
            );
            continue;
          }
          const problemType =
            SERVICE_FROM_AR[row.problemType] ??
            (SERVICE_LABELS[row.problemType] ? row.problemType : "");
          if (!problemType) {
            issues.push(
              issue(
                line,
                "نوع المشكلة",
                "This is not a problem type the system knows.",
                "نوع المشكلة غير معروف في النظام.",
              ),
            );
            continue;
          }
          if (row.dueDate && !DATE_RE.test(row.dueDate)) {
            issues.push(
              issue(
                line,
                "تاريخ الاستحقاق",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          accepted.push({ line, row, roomId, problemType });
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
        for (const { row, roomId, problemType } of accepted) {
          await tenantDb.insert(maintenanceTable).values({
            roomId,
            category: row.category || "maintenance",
            problemType,
            description: row.description,
            status: "open",
            priority:
              PRIORITY_FROM_AR[row.priority] ??
              (PRIORITY_TO_AR[row.priority] ? row.priority : "medium"),
            reportedBy: row.reportedBy || null,
            dueDate: row.dueDate || null,
            notes: row.notes || null,
            source: "admin",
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
