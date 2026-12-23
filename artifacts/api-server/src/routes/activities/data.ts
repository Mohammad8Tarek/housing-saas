/**
 * Activities · import and export.
 *
 * The sheet is the list of what the residence announces: Arabic headers, the
 * Arabic title on its start date as the identity that decides
 * create-or-update, and the status and category in the words the screen uses
 * rather than the database's.
 *
 * Import is two steps. The first call parses and validates every row and
 * returns a plan - how many will be created, how many updated, and every
 * rejected row with its line number, column and reason. Nothing is written.
 * The second call, with dryRun false, writes exactly the rows the plan
 * accepted. A file with a bad row is never half-imported.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, activitiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { validate } from "../../middlewares/validate.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../../lib/csv.js";
import { ActivitiesImportBody } from "../../validation/schemas.js";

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

// The words the screen uses, both ways round: a file a person filled in carries
// the Arabic, a file we wrote carries the Arabic, and the database keeps the code.
const STATUS_TO_AR: Record<string, string> = {
  planned: "مخططة",
  ongoing: "جارية",
  completed: "مكتملة",
  cancelled: "ملغاة",
};
const STATUS_FROM_AR: Record<string, string> = Object.fromEntries(
  Object.entries(STATUS_TO_AR).map(([code, ar]) => [ar, code]),
);

const CATEGORY_TO_AR: Record<string, string> = {
  general: "عامة",
  sports: "رياضية",
  cultural: "ثقافية",
  social: "اجتماعية",
  religious: "دينية",
  educational: "تعليمية",
};
const CATEGORY_FROM_AR: Record<string, string> = Object.fromEntries(
  Object.entries(CATEGORY_TO_AR).map(([code, ar]) => [ar, code]),
);

type ActivityRow = {
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: string;
  locationAr: string;
  locationEn: string;
  startDate: string;
  endDate: string;
  startTime: string;
  maxParticipants: string;
  status: string;
  isPublished: string;
};

const COLUMNS: CsvColumn<ActivityRow>[] = [
  {
    key: "titleAr",
    headerAr: "العنوان بالعربية",
    headerEn: "Title (Arabic)",
    value: (r) => r.titleAr,
  },
  {
    key: "titleEn",
    headerAr: "العنوان بالإنجليزية",
    headerEn: "Title (English)",
    value: (r) => r.titleEn,
  },
  {
    key: "descriptionAr",
    headerAr: "الوصف بالعربية",
    headerEn: "Description (Arabic)",
    value: (r) => r.descriptionAr,
  },
  {
    key: "descriptionEn",
    headerAr: "الوصف بالإنجليزية",
    headerEn: "Description (English)",
    value: (r) => r.descriptionEn,
  },
  {
    key: "category",
    headerAr: "التصنيف",
    headerEn: "Category",
    value: (r) => r.category,
  },
  {
    key: "locationAr",
    headerAr: "المكان بالعربية",
    headerEn: "Location (Arabic)",
    value: (r) => r.locationAr,
  },
  {
    key: "locationEn",
    headerAr: "المكان بالإنجليزية",
    headerEn: "Location (English)",
    value: (r) => r.locationEn,
  },
  {
    key: "startDate",
    headerAr: "تاريخ البداية",
    headerEn: "Start date",
    value: (r) => r.startDate,
  },
  {
    key: "endDate",
    headerAr: "تاريخ النهاية",
    headerEn: "End date",
    value: (r) => r.endDate,
  },
  {
    key: "startTime",
    headerAr: "وقت البداية",
    headerEn: "Start time",
    value: (r) => r.startTime,
  },
  {
    key: "maxParticipants",
    headerAr: "الحد الأقصى للمشاركين",
    headerEn: "Max participants",
    value: (r) => r.maxParticipants,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "isPublished",
    headerAr: "منشورة",
    headerEn: "Published",
    value: (r) => r.isPublished,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The key that decides create-or-update: the Arabic title on its start date. */
function identityOf(titleAr: string, startDate: string): string {
  return `${titleAr.trim()}|${startDate.trim()}`;
}

// ─── Export ───────────────────────────────────────────────────────────────

router.get(
  "/activities/export.csv",
  requirePermission("activities", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select()
          .from(activitiesTable)
          .orderBy(activitiesTable.startDate, activitiesTable.id),
      );

      const body = toCsv(
        rows.map((r) => ({
          titleAr: r.titleAr ?? "",
          titleEn: r.titleEn ?? "",
          descriptionAr: r.descriptionAr ?? "",
          descriptionEn: r.descriptionEn ?? "",
          category: CATEGORY_TO_AR[r.category] ?? r.category ?? "",
          locationAr: r.locationAr ?? "",
          locationEn: r.locationEn ?? "",
          startDate: String(r.startDate ?? ""),
          endDate: r.endDate ? String(r.endDate) : "",
          startTime: r.startTime ?? "",
          maxParticipants: r.maxParticipants ?? "",
          status: STATUS_TO_AR[r.status] ?? r.status ?? "",
          isPublished: r.isPublished ? "نعم" : "لا",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`activities-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/activities/import-template.csv",
  requirePermission("activities", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      titleAr: "إفطار جماعي",
      titleEn: "Community breakfast",
      descriptionAr: "إفطار في مطعم السكن",
      descriptionEn: "Breakfast in the residence restaurant",
      category: CATEGORY_TO_AR.general,
      locationAr: "مطعم السكن",
      locationEn: "Residence restaurant",
      startDate: new Date().toISOString().slice(0, 10),
      endDate: "",
      startTime: "09:00",
      maxParticipants: "40",
      status: STATUS_TO_AR.planned,
      isPublished: "نعم",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("activities-template.csv")
      .send(body);
  },
);

// ─── Import ───────────────────────────────────────────────────────────────

router.post(
  "/activities/import",
  requirePermission("activities", "create"),
  validate({ body: ActivitiesImportBody }),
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
        { key: "titleAr", headerAr: "العنوان بالعربية" },
        { key: "startDate", headerAr: "تاريخ البداية" },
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
        const existing = await tenantDb
          .select({
            id: activitiesTable.id,
            titleAr: activitiesTable.titleAr,
            startDate: activitiesTable.startDate,
          })
          .from(activitiesTable);
        const idByKey = new Map(
          existing.map((a) => [
            identityOf(a.titleAr ?? "", String(a.startDate ?? "")),
            a.id,
          ]),
        );

        const issues: ImportIssue[] = [];
        const accepted: { line: number; row: ActivityRow; id?: number }[] = [];
        const seen = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: ActivityRow = {
            titleAr: (values["العنوان بالعربية"] ?? "").trim(),
            titleEn: (values["العنوان بالإنجليزية"] ?? "").trim(),
            descriptionAr: (values["الوصف بالعربية"] ?? "").trim(),
            descriptionEn: (values["الوصف بالإنجليزية"] ?? "").trim(),
            category: (values["التصنيف"] ?? "").trim(),
            locationAr: (values["المكان بالعربية"] ?? "").trim(),
            locationEn: (values["المكان بالإنجليزية"] ?? "").trim(),
            startDate: (values["تاريخ البداية"] ?? "").trim(),
            endDate: (values["تاريخ النهاية"] ?? "").trim(),
            startTime: (values["وقت البداية"] ?? "").trim(),
            maxParticipants: (values["الحد الأقصى للمشاركين"] ?? "").trim(),
            status: (values["الحالة"] ?? "").trim(),
            isPublished: (values["منشورة"] ?? "").trim(),
          };

          if (!row.titleAr) {
            issues.push(
              issue(
                line,
                "العنوان بالعربية",
                "The Arabic title is required.",
                "العنوان بالعربية مطلوب.",
              ),
            );
            continue;
          }
          if (!DATE_RE.test(row.startDate)) {
            issues.push(
              issue(
                line,
                "تاريخ البداية",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.endDate && !DATE_RE.test(row.endDate)) {
            issues.push(
              issue(
                line,
                "تاريخ النهاية",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          if (row.endDate && row.endDate < row.startDate) {
            issues.push(
              issue(
                line,
                "تاريخ النهاية",
                "The end date is before the start date.",
                "تاريخ النهاية قبل تاريخ البداية.",
              ),
            );
            continue;
          }
          if (row.maxParticipants) {
            const seats = Number(row.maxParticipants);
            if (!Number.isInteger(seats) || seats < 1) {
              issues.push(
                issue(
                  line,
                  "الحد الأقصى للمشاركين",
                  "Use a whole number of one or more.",
                  "اكتب عدداً صحيحاً أكبر من صفر.",
                ),
              );
              continue;
            }
          }
          const status =
            STATUS_FROM_AR[row.status] ??
            (STATUS_TO_AR[row.status] ? row.status : "planned");
          const key = identityOf(row.titleAr, row.startDate);
          if (seen.has(key)) {
            issues.push(
              issue(
                line,
                "العنوان بالعربية",
                "The same activity appears twice in this file.",
                "النشاط نفسه مكرر في الملف.",
              ),
            );
            continue;
          }
          seen.add(key);
          accepted.push({
            line,
            row: { ...row, status },
            id: idByKey.get(key),
          });
        }

        const toCreate = accepted.filter((a) => a.id === undefined).length;
        const toUpdate = accepted.length - toCreate;

        if (dryRun) {
          return {
            total: parsed.rows.length,
            toCreate,
            toUpdate,
            issues,
            written: 0,
          };
        }

        let written = 0;
        for (const { row, id } of accepted) {
          const seats = row.maxParticipants
            ? Number(row.maxParticipants)
            : null;
          const values = {
            titleAr: row.titleAr,
            titleEn: row.titleEn || row.titleAr,
            descriptionAr: row.descriptionAr || null,
            descriptionEn: row.descriptionEn || null,
            category:
              CATEGORY_FROM_AR[row.category] ?? (row.category || "general"),
            locationAr: row.locationAr || null,
            locationEn: row.locationEn || null,
            startDate: row.startDate,
            endDate: row.endDate || null,
            startTime: row.startTime || null,
            maxParticipants: seats,
            status: row.status,
            isPublished:
              row.isPublished === ""
                ? true
                : row.isPublished === "نعم" ||
                  row.isPublished.toLowerCase() === "yes",
          } as Record<string, unknown>;
          if (id === undefined) {
            await tenantDb.insert(activitiesTable).values(values as never);
          } else {
            await tenantDb
              .update(activitiesTable)
              .set(values as never)
              .where(eq(activitiesTable.id, id));
          }
          written += 1;
        }
        return {
          total: parsed.rows.length,
          toCreate,
          toUpdate,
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
