/**
 * Gate · export and import of the access log.
 *
 * The log is what the security desk works from: who came in, who went out, and
 * when. Export takes a date range so a month can be handed to an auditor.
 *
 * Import exists for the one case that actually happens: a shift's entries were
 * taken on paper, or a site ran offline, and someone has to put them in. Rows
 * land as they were written - direction, status and method in the words the
 * screen uses - and every imported row is marked with the person who imported
 * it, so a paper log never passes for a scan.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, gateLogsTable } from "@workspace/db";
import { and, gte, lte, type SQL } from "drizzle-orm";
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
import { GateImportBody } from "../validation/schemas.js";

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

const DIRECTION_TO_AR: Record<string, string> = { IN: "دخول", OUT: "خروج" };
const DIRECTION_FROM_AR: Record<string, string> = { دخول: "IN", خروج: "OUT" };

const STATUS_TO_AR: Record<string, string> = {
  GRANTED: "مسموح",
  DENIED: "مرفوض",
  WARNING: "تحذير",
};
const STATUS_FROM_AR: Record<string, string> = {
  مسموح: "GRANTED",
  مرفوض: "DENIED",
  تحذير: "WARNING",
};

const METHOD_TO_AR: Record<string, string> = {
  QR_SCAN: "مسح رمز",
  BARCODE_GUN: "قارئ باركود",
  MANUAL: "يدوي",
};
const METHOD_FROM_AR: Record<string, string> = {
  "مسح رمز": "QR_SCAN",
  "قارئ باركود": "BARCODE_GUN",
  يدوي: "MANUAL",
};

type LogRow = {
  employeeId: string;
  fullName: string;
  department: string;
  jobTitle: string;
  roomNumber: string;
  buildingName: string;
  direction: string;
  status: string;
  reason: string;
  scanMethod: string;
  scannedAt: string;
  notes: string;
};

const COLUMNS: CsvColumn<LogRow>[] = [
  {
    key: "employeeId",
    headerAr: "كود الموظف",
    headerEn: "Employee code",
    value: (r) => r.employeeId,
  },
  {
    key: "fullName",
    headerAr: "الاسم",
    headerEn: "Name",
    value: (r) => r.fullName,
  },
  {
    key: "department",
    headerAr: "الإدارة",
    headerEn: "Department",
    value: (r) => r.department,
  },
  {
    key: "jobTitle",
    headerAr: "المسمى الوظيفي",
    headerEn: "Job title",
    value: (r) => r.jobTitle,
  },
  {
    key: "roomNumber",
    headerAr: "الغرفة",
    headerEn: "Room",
    value: (r) => r.roomNumber,
  },
  {
    key: "buildingName",
    headerAr: "المبنى",
    headerEn: "Building",
    value: (r) => r.buildingName,
  },
  {
    key: "direction",
    headerAr: "الاتجاه",
    headerEn: "Direction",
    value: (r) => r.direction,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "reason",
    headerAr: "السبب",
    headerEn: "Reason",
    value: (r) => r.reason,
  },
  {
    key: "scanMethod",
    headerAr: "طريقة التسجيل",
    headerEn: "Method",
    value: (r) => r.scanMethod,
  },
  {
    key: "scannedAt",
    headerAr: "التاريخ",
    headerEn: "Date",
    value: (r) => r.scannedAt,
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
  "/gate/export.csv",
  requirePermission("gate", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const from = String(req.query.from ?? "").trim();
      const to = String(req.query.to ?? "").trim();
      const filters: SQL[] = [];
      if (DATE_RE.test(from)) {
        filters.push(
          gte(gateLogsTable.scannedAt, new Date(`${from}T00:00:00Z`)),
        );
      }
      if (DATE_RE.test(to)) {
        filters.push(lte(gateLogsTable.scannedAt, new Date(`${to}T23:59:59Z`)));
      }

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(gateLogsTable)
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(gateLogsTable.scannedAt),
      );

      const body = toCsv(
        rows.map((r) => ({
          employeeId: r.employeeId ?? "",
          fullName: r.fullName ?? "",
          department: r.department ?? "",
          jobTitle: r.jobTitle ?? "",
          roomNumber: r.roomNumber ?? "",
          buildingName: r.buildingName ?? "",
          direction: DIRECTION_TO_AR[r.direction] ?? r.direction,
          status: STATUS_TO_AR[r.status] ?? r.status,
          reason: r.reason ?? "",
          scanMethod: METHOD_TO_AR[r.scanMethod] ?? r.scanMethod,
          scannedAt: r.scannedAt
            ? new Date(r.scannedAt).toISOString().slice(0, 10)
            : "",
          notes: r.notes ?? "",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`gate-log-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/gate/import-template.csv",
  requirePermission("gate", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      employeeId: "EMP-1001",
      fullName: "Ahmed Hassan",
      department: "",
      jobTitle: "",
      roomNumber: "",
      buildingName: "",
      direction: DIRECTION_TO_AR.IN,
      status: STATUS_TO_AR.GRANTED,
      reason: "",
      scanMethod: METHOD_TO_AR.MANUAL,
      scannedAt: new Date().toISOString().slice(0, 10),
      notes: "",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("gate-log-template.csv")
      .send(body);
  },
);

router.post(
  "/gate/import",
  requirePermission("gate", "create"),
  validate({ body: GateImportBody }),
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
        { key: "employeeId", headerAr: "كود الموظف" },
        { key: "fullName", headerAr: "الاسم" },
        { key: "scannedAt", headerAr: "التاريخ" },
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

      const actor = (req as any).authUser?.username ?? "system";
      const issues: ImportIssue[] = [];
      const accepted: LogRow[] = [];

      for (const { line, values } of parsed.rows) {
        const row: LogRow = {
          employeeId: (values["كود الموظف"] ?? "").trim(),
          fullName: (values["الاسم"] ?? "").trim(),
          department: (values["الإدارة"] ?? "").trim(),
          jobTitle: (values["المسمى الوظيفي"] ?? "").trim(),
          roomNumber: (values["الغرفة"] ?? "").trim(),
          buildingName: (values["المبنى"] ?? "").trim(),
          direction: (values["الاتجاه"] ?? "").trim(),
          status: (values["الحالة"] ?? "").trim(),
          reason: (values["السبب"] ?? "").trim(),
          scanMethod: (values["طريقة التسجيل"] ?? "").trim(),
          scannedAt: (values["التاريخ"] ?? "").trim(),
          notes: (values["ملاحظات"] ?? "").trim(),
        };

        if (!row.employeeId || !row.fullName) {
          issues.push(
            issue(
              line,
              "كود الموظف",
              "The employee code and the name are required.",
              "كود الموظف والاسم مطلوبان.",
            ),
          );
          continue;
        }
        if (!DATE_RE.test(row.scannedAt)) {
          issues.push(
            issue(
              line,
              "التاريخ",
              "Use YYYY-MM-DD.",
              "اكتب التاريخ بصيغة سنة-شهر-يوم.",
            ),
          );
          continue;
        }
        const direction =
          DIRECTION_FROM_AR[row.direction] ??
          (DIRECTION_TO_AR[row.direction] ? row.direction : "");
        if (!direction) {
          issues.push(
            issue(line, "الاتجاه", "Use دخول or خروج.", "اكتب دخول أو خروج."),
          );
          continue;
        }
        accepted.push({ ...row, direction });
      }

      if (dryRun) {
        res.json({
          success: true,
          data: {
            total: parsed.rows.length,
            toCreate: accepted.length,
            issues,
            written: 0,
          },
        });
        return;
      }

      const written = await withTenant(propertyId, async (tenantDb) => {
        for (const row of accepted) {
          await tenantDb.insert(gateLogsTable).values({
            propertyId,
            employeeId: row.employeeId,
            fullName: row.fullName,
            department: row.department || null,
            jobTitle: row.jobTitle || null,
            roomNumber: row.roomNumber || null,
            buildingName: row.buildingName || null,
            direction: row.direction,
            status:
              STATUS_FROM_AR[row.status] ??
              (STATUS_TO_AR[row.status] ? row.status : "GRANTED"),
            reason: row.reason || null,
            scanMethod:
              METHOD_FROM_AR[row.scanMethod] ??
              (METHOD_TO_AR[row.scanMethod] ? row.scanMethod : "MANUAL"),
            scannedBy: actor,
            scannedAt: new Date(`${row.scannedAt}T12:00:00Z`),
            notes: row.notes || null,
          } as never);
        }
        return accepted.length;
      });

      res.json({
        success: true,
        data: {
          total: parsed.rows.length,
          toCreate: accepted.length,
          issues,
          written,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
