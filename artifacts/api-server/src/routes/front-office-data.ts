/**
 * Front office · rate plans in and out.
 *
 * A rate plan is configuration, not a transaction: a hotel keeps its seasonal
 * rates in a spreadsheet and expects to hand that sheet over. So import here
 * creates a plan whose code is new and updates one whose code already exists -
 * the opposite of the transactional modules, where an import never rewrites an
 * existing record.
 *
 * Two steps as always: a dry run says what would be created and updated and
 * rejects rows with their line, column and reason; only dryRun false writes.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, ratePlansTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTenantId } from "../lib/request-utils.js";
import {
  requireAnyPermission,
  requirePermission,
} from "../middlewares/permissions.js";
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
import { RatePlansImportBody } from "../validation/schemas.js";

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

const MODE_TO_AR: Record<string, string> = {
  nightly: "لكل ليلة",
  weekly: "لكل أسبوع",
  monthly: "لكل شهر",
};
const MODE_FROM_AR: Record<string, string> = {
  "لكل ليلة": "nightly",
  "لكل أسبوع": "weekly",
  "لكل شهر": "monthly",
};

type PlanRow = {
  code: string;
  nameEn: string;
  nameAr: string;
  currency: string;
  pricingMode: string;
  baseAmount: string;
  taxPercent: string;
  includedAdults: string;
  extraAdultAmount: string;
  validFrom: string;
  validTo: string;
  isActive: string;
};

const COLUMNS: CsvColumn<PlanRow>[] = [
  { key: "code", headerAr: "الكود", headerEn: "Code", value: (r) => r.code },
  {
    key: "nameEn",
    headerAr: "الاسم بالإنجليزية",
    headerEn: "Name (English)",
    value: (r) => r.nameEn,
  },
  {
    key: "nameAr",
    headerAr: "الاسم بالعربية",
    headerEn: "Name (Arabic)",
    value: (r) => r.nameAr,
  },
  {
    key: "currency",
    headerAr: "العملة",
    headerEn: "Currency",
    value: (r) => r.currency,
  },
  {
    key: "pricingMode",
    headerAr: "طريقة التسعير",
    headerEn: "Pricing",
    value: (r) => r.pricingMode,
  },
  {
    key: "baseAmount",
    headerAr: "السعر الأساسي",
    headerEn: "Base amount",
    value: (r) => r.baseAmount,
  },
  {
    key: "taxPercent",
    headerAr: "نسبة الضريبة",
    headerEn: "Tax %",
    value: (r) => r.taxPercent,
  },
  {
    key: "includedAdults",
    headerAr: "عدد الأفراد المشمول",
    headerEn: "Included adults",
    value: (r) => r.includedAdults,
  },
  {
    key: "extraAdultAmount",
    headerAr: "سعر الفرد الإضافي",
    headerEn: "Extra adult",
    value: (r) => r.extraAdultAmount,
  },
  {
    key: "validFrom",
    headerAr: "ساري من",
    headerEn: "Valid from",
    value: (r) => r.validFrom,
  },
  {
    key: "validTo",
    headerAr: "ساري إلى",
    headerEn: "Valid to",
    value: (r) => r.validTo,
  },
  {
    key: "isActive",
    headerAr: "مفعّل",
    headerEn: "Active",
    value: (r) => r.isActive,
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  "/front-office/rate-plans/export.csv",
  requirePermission("front_office", "export"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) =>
        tenantDb.select().from(ratePlansTable).orderBy(ratePlansTable.code),
      );

      const body = toCsv(
        rows.map((r) => ({
          code: r.code ?? "",
          nameEn: r.nameEn ?? "",
          nameAr: r.nameAr ?? "",
          currency: r.currency ?? "",
          pricingMode: MODE_TO_AR[r.pricingMode] ?? r.pricingMode,
          baseAmount: r.baseAmount ?? "",
          taxPercent: r.taxPercent ?? "",
          includedAdults: String(r.includedAdults ?? ""),
          extraAdultAmount: r.extraAdultAmount ?? "",
          validFrom: r.validFrom ?? "",
          validTo: r.validTo ?? "",
          isActive: r.isActive ? "نعم" : "لا",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(`rate-plans-${new Date().toISOString().slice(0, 10)}.csv`)
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/front-office/rate-plans/import-template.csv",
  requireAnyPermission(["front_office", "export"], ["front_office", "view"]),
  async (_req: Request, res: Response): Promise<void> => {
    const body = csvTemplate(COLUMNS, {
      code: "STD-2027",
      nameEn: "Standard 2027",
      nameAr: "قياسي ٢٠٢٧",
      currency: "EGP",
      pricingMode: MODE_TO_AR.nightly,
      baseAmount: "1200",
      taxPercent: "14",
      includedAdults: "1",
      extraAdultAmount: "200",
      validFrom: "2027-01-01",
      validTo: "2027-12-31",
      isActive: "نعم",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("rate-plans-template.csv")
      .send(body);
  },
);

router.post(
  "/front-office/rate-plans/import",
  requireAnyPermission(["front_office", "manage_rates"]),
  validate({ body: RatePlansImportBody }),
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
        { key: "code", headerAr: "الكود" },
        { key: "nameEn", headerAr: "الاسم بالإنجليزية" },
        { key: "baseAmount", headerAr: "السعر الأساسي" },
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
          .select({ id: ratePlansTable.id, code: ratePlansTable.code })
          .from(ratePlansTable);
        const idByCode = new Map(
          existing.map((p) => [String(p.code).trim().toLowerCase(), p.id]),
        );

        const issues: ImportIssue[] = [];
        const accepted: { row: PlanRow; id?: number }[] = [];
        const seen = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: PlanRow = {
            code: (values["الكود"] ?? "").trim(),
            nameEn: (values["الاسم بالإنجليزية"] ?? "").trim(),
            nameAr: (values["الاسم بالعربية"] ?? "").trim(),
            currency: (values["العملة"] ?? "").trim(),
            pricingMode: (values["طريقة التسعير"] ?? "").trim(),
            baseAmount: (values["السعر الأساسي"] ?? "").trim(),
            taxPercent: (values["نسبة الضريبة"] ?? "").trim(),
            includedAdults: (values["عدد الأفراد المشمول"] ?? "").trim(),
            extraAdultAmount: (values["سعر الفرد الإضافي"] ?? "").trim(),
            validFrom: (values["ساري من"] ?? "").trim(),
            validTo: (values["ساري إلى"] ?? "").trim(),
            isActive: (values["مفعّل"] ?? "").trim(),
          };

          if (!row.code || !row.nameEn) {
            issues.push(
              issue(
                line,
                "الكود",
                "The code and the English name are required.",
                "الكود والاسم بالإنجليزية مطلوبان.",
              ),
            );
            continue;
          }
          const base = Number(row.baseAmount);
          if (!Number.isFinite(base) || base < 0) {
            issues.push(
              issue(
                line,
                "السعر الأساسي",
                "Use a number of zero or more.",
                "اكتب رقماً صفراً أو أكبر.",
              ),
            );
            continue;
          }
          for (const [column, value] of [
            ["نسبة الضريبة", row.taxPercent],
            ["سعر الفرد الإضافي", row.extraAdultAmount],
          ] as [string, string][]) {
            if (value && !Number.isFinite(Number(value))) {
              issues.push(issue(line, column, "Use a number.", "اكتب رقماً."));
              break;
            }
          }
          if (
            (row.validFrom && !DATE_RE.test(row.validFrom)) ||
            (row.validTo && !DATE_RE.test(row.validTo))
          ) {
            issues.push(
              issue(
                line,
                "ساري من",
                "Use YYYY-MM-DD.",
                "اكتب التاريخ بصيغة سنة-شهر-يوم.",
              ),
            );
            continue;
          }
          const key = row.code.toLowerCase();
          if (seen.has(key)) {
            issues.push(
              issue(
                line,
                "الكود",
                "The same code appears twice in this file.",
                "الكود مكرر في الملف.",
              ),
            );
            continue;
          }
          seen.add(key);
          accepted.push({ row, id: idByCode.get(key) });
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
          const values = {
            code: row.code,
            nameEn: row.nameEn,
            nameAr: row.nameAr,
            currency: row.currency || "EGP",
            pricingMode:
              MODE_FROM_AR[row.pricingMode] ??
              (MODE_TO_AR[row.pricingMode] ? row.pricingMode : "nightly"),
            baseAmount: row.baseAmount,
            taxPercent: row.taxPercent || "0",
            includedAdults: row.includedAdults ? Number(row.includedAdults) : 1,
            extraAdultAmount: row.extraAdultAmount || "0",
            validFrom: row.validFrom,
            validTo: row.validTo,
            isActive: row.isActive === "" ? true : row.isActive === "نعم",
          } as Record<string, unknown>;
          if (id === undefined) {
            await tenantDb.insert(ratePlansTable).values(values as never);
          } else {
            await tenantDb
              .update(ratePlansTable)
              .set(values as never)
              .where(eq(ratePlansTable.id, id));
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
