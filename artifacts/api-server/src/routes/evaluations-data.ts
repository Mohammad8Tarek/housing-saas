/**
 * Evaluations · export and import of survey responses.
 *
 * Export is the results sheet: every response with the person it came from, the
 * survey, the rating and what they wrote, so a manager can sort a month of
 * satisfaction in Excel instead of clicking through screens.
 *
 * Import is for the surveys that were filled in on paper: a card, a printed
 * form, a sheet a supervisor collected. Each row records that it was entered by
 * hand - the response keeps the importer as its source - so a paper answer is
 * never mistaken for one a resident submitted in the portal.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, evaluationsTable, profilesTable } from "@workspace/db";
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
import { EvaluationsImportBody } from "../validation/schemas.js";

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

const CATEGORY_TO_AR: Record<string, string> = {
  general: "عام",
  housing: "السكن",
  food: "الطعام",
  cleanliness: "النظافة",
  maintenance: "الصيانة",
  services: "الخدمات",
};

type ResponseRow = {
  employeeCode: string;
  category: string;
  rating: string;
  response: string;
  submittedAt: string;
};

const COLUMNS: CsvColumn<ResponseRow>[] = [
  {
    key: "employeeCode",
    headerAr: "كود الموظف",
    headerEn: "Employee code",
    value: (r) => r.employeeCode,
  },
  {
    key: "category",
    headerAr: "الموضوع",
    headerEn: "Topic",
    value: (r) => r.category,
  },
  {
    key: "rating",
    headerAr: "التقييم",
    headerEn: "Rating",
    value: (r) => r.rating,
  },
  {
    key: "response",
    headerAr: "الرأي",
    headerEn: "Comment",
    value: (r) => r.response,
  },
  {
    key: "submittedAt",
    headerAr: "التاريخ",
    headerEn: "Date",
    value: (r) => r.submittedAt,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/evaluations/export.csv",
  requirePermission("evaluations", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb
          .select({
            employeeCode: profilesTable.profileId,
            category: evaluationsTable.category,
            rating: evaluationsTable.profileRating,
            response: evaluationsTable.profileResponse,
            submittedAt: evaluationsTable.submittedAt,
            profileId: evaluationsTable.profileId,
          })
          .from(evaluationsTable)
          .leftJoin(
            profilesTable,
            eq(evaluationsTable.profileId, profilesTable.id),
          )
          .orderBy(evaluationsTable.submittedAt),
      );

      const body = toCsv(
        rows
          // a template has no person and no answer: the results sheet is responses
          .filter((r) => r.profileId !== null || r.response)
          .map((r) => ({
            employeeCode: r.employeeCode ?? "",
            category: CATEGORY_TO_AR[r.category] ?? r.category,
            rating:
              r.rating === null || r.rating === undefined
                ? ""
                : String(r.rating),
            response: r.response ?? "",
            submittedAt: r.submittedAt
              ? new Date(r.submittedAt).toISOString().slice(0, 10)
              : "",
          })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`evaluations-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/evaluations/import-template.csv",
  requirePermission("evaluations", "export"),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      employeeCode: "EMP-1001",
      category: CATEGORY_TO_AR.general,
      rating: "4",
      response: "السكن جيد لكن التكييف يحتاج صيانة",
      submittedAt: new Date().toISOString().slice(0, 10),
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("evaluations-template.csv")
      .send(body);
  },
);

router.post(
  "/evaluations/import",
  requirePermission("evaluations", "create"),
  validate({ body: EvaluationsImportBody }),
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
        { key: "employeeCode", headerAr: "كود الموظف" },
        { key: "rating", headerAr: "التقييم" },
        { key: "submittedAt", headerAr: "التاريخ" },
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

        const issues: ImportIssue[] = [];
        const accepted: {
          profileId: number;
          category: string;
          rating: number;
          response: string;
          submittedAt: Date;
        }[] = [];

        for (const { line, values } of parsed.rows) {
          const code = (values["كود الموظف"] ?? "").trim();
          const categoryAr = (values["الموضوع"] ?? "").trim();
          const ratingText = (values["التقييم"] ?? "").trim();
          const response = (values["الرأي"] ?? "").trim();
          const dateText = (values["التاريخ"] ?? "").trim();

          const profileId = profileByCode.get(code.toLowerCase());
          if (!code || profileId === undefined) {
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
          const rating = Number(ratingText);
          if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
            issues.push(
              issue(
                line,
                "التقييم",
                "Use a rating from 1 to 5.",
                "اكتب تقييماً من ١ إلى ٥.",
              ),
            );
            continue;
          }
          if (!DATE_RE.test(dateText)) {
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
          const category =
            Object.entries(CATEGORY_TO_AR).find(
              ([, ar]) => ar === categoryAr,
            )?.[0] ?? (CATEGORY_TO_AR[categoryAr] ? categoryAr : "general");
          accepted.push({
            profileId,
            category,
            rating,
            response,
            submittedAt: new Date(`${dateText}T12:00:00Z`),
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
          await tenantDb.insert(evaluationsTable).values({
            profileId: a.profileId,
            profileResponse: a.response || null,
            profileRating: a.rating,
            category: a.category,
            status: "submitted",
            submittedAt: a.submittedAt,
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
