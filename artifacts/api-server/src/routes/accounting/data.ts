/**
 * Accounting · chart of accounts import and export.
 *
 * The chart is the one list a hotel already has on paper, so it comes in as a
 * sheet: Arabic headers, the account code as the identity that decides create or
 * update, and the type in Arabic. Validate first, then commit - a half-imported
 * chart is worse than none, because the trial balance would silently disagree
 * with the paper it came from.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, glAccountsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";
import {
  csvTemplate,
  issue,
  missingColumns,
  parseCsv,
  toCsv,
  type CsvColumn,
  type ImportIssue,
} from "../../lib/csv.js";
import { validate } from "../../middlewares/validate.js";
import {
  AccountingAccountsQuery,
  AccountsImportBody,
} from "../../validation/schemas.js";

const router: Router = Router();

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({ success: false, message: "propertyId required" });
    return null;
  }
  return propertyId;
}

type AccountRow = {
  code: string;
  nameAr: string;
  nameEn: string;
  accountType: string;
  costCenter: string;
  isPostable: string;
  isActive: string;
};

const COLUMNS: CsvColumn<AccountRow>[] = [
  {
    key: "code",
    headerAr: "كود الحساب",
    headerEn: "Account code",
    value: (r) => r.code,
  },
  {
    key: "nameAr",
    headerAr: "اسم الحساب",
    headerEn: "Account name",
    value: (r) => r.nameAr,
  },
  {
    key: "nameEn",
    headerAr: "الاسم بالإنجليزية",
    headerEn: "Name (English)",
    value: (r) => r.nameEn,
  },
  {
    key: "accountType",
    headerAr: "نوع الحساب",
    headerEn: "Type",
    value: (r) => r.accountType,
  },
  {
    key: "costCenter",
    headerAr: "مركز التكلفة",
    headerEn: "Cost centre",
    value: (r) => r.costCenter,
  },
  {
    key: "isPostable",
    headerAr: "حساب ترحيل",
    headerEn: "Postable",
    value: (r) => r.isPostable,
  },
  {
    key: "isActive",
    headerAr: "نشط",
    headerEn: "Active",
    value: (r) => r.isActive,
  },
];

const TYPE_BY_AR: Record<string, string> = {
  أصول: "asset",
  التزامات: "liability",
  "حقوق ملكية": "equity",
  إيرادات: "revenue",
  مصروفات: "expense",
};

const TYPE_TO_AR: Record<string, string> = {
  asset: "أصول",
  liability: "التزامات",
  equity: "حقوق ملكية",
  revenue: "إيرادات",
  expense: "مصروفات",
};

const yes = (value: string): boolean =>
  /^(نعم|yes|true|1)$/i.test(value.trim());

router.get(
  "/accounts/export.csv",
  requirePermission("accounting", "export"),
  validate({ query: AccountingAccountsQuery }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const rows = await withTenant(propertyId, async (tenantDb) => {
        return tenantDb
          .select()
          .from(glAccountsTable)
          .orderBy(glAccountsTable.code);
      });

      const body = toCsv(
        rows.map((r) => ({
          code: r.code,
          nameAr: r.nameAr,
          nameEn: r.nameEn,
          accountType: TYPE_TO_AR[r.accountType] ?? r.accountType,
          costCenter: r.costCenter,
          isPostable: r.isPostable ? "نعم" : "لا",
          isActive: r.isActive ? "نعم" : "لا",
        })),
        COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `chart-of-accounts-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/accounts/template.csv",
  requirePermission("accounting", "view"),
  (_req: Request, res: Response): void => {
    const body = csvTemplate(COLUMNS, {
      code: "5100",
      nameAr: "مصروفات التدبير المنزلي",
      nameEn: "Housekeeping expense",
      accountType: "مصروفات",
      costCenter: "HK",
      isPostable: "نعم",
      isActive: "نعم",
    });
    res
      .type("text/csv; charset=utf-8")
      .attachment("chart-of-accounts-template.csv")
      .send(body);
  },
);

router.post(
  "/accounts/import",
  requirePermission("accounting", "create"),
  validate({ body: AccountsImportBody }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const body = req.body as { csv?: string; dryRun?: boolean };
      if (!body.csv || typeof body.csv !== "string") {
        res.status(400).json({ success: false, message: "csv is required" });
        return;
      }
      const dryRun = body.dryRun !== false;

      const parsed = parseCsv(body.csv);
      const missing = missingColumns(parsed.headers, [
        { key: "code", headerAr: "كود الحساب" },
        { key: "nameAr", headerAr: "اسم الحساب" },
        { key: "accountType", headerAr: "نوع الحساب" },
      ]);
      if (missing.length > 0) {
        res.status(400).json({
          success: false,
          message: "missing columns",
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
          .select({ id: glAccountsTable.id, code: glAccountsTable.code })
          .from(glAccountsTable);
        const idByCode = new Map(existing.map((a) => [a.code, a.id]));

        const issues: ImportIssue[] = [];
        const accepted: { row: AccountRow; id?: number }[] = [];
        const seen = new Set<string>();

        for (const { line, values } of parsed.rows) {
          const row: AccountRow = {
            code: (values["كود الحساب"] ?? "").trim(),
            nameAr: (values["اسم الحساب"] ?? "").trim(),
            nameEn: (values["الاسم بالإنجليزية"] ?? "").trim(),
            accountType: (values["نوع الحساب"] ?? "").trim(),
            costCenter: (values["مركز التكلفة"] ?? "").trim(),
            isPostable: (values["حساب ترحيل"] ?? "نعم").trim(),
            isActive: (values["نشط"] ?? "نعم").trim(),
          };

          let ok = true;
          if (!row.code) {
            issues.push(
              issue(line, "كود الحساب", "Code is required.", "الكود مطلوب."),
            );
            ok = false;
          } else if (seen.has(row.code)) {
            issues.push(
              issue(
                line,
                "كود الحساب",
                "This code appears twice.",
                "الكود مكرر داخل الملف.",
              ),
            );
            ok = false;
          } else {
            seen.add(row.code);
          }
          if (!row.nameAr) {
            issues.push(
              issue(
                line,
                "اسم الحساب",
                "Name is required.",
                "اسم الحساب مطلوب.",
              ),
            );
            ok = false;
          }
          const type = TYPE_BY_AR[row.accountType] ?? null;
          if (!type) {
            issues.push(
              issue(
                line,
                "نوع الحساب",
                "Use one of: أصول، التزامات، حقوق ملكية، إيرادات، مصروفات.",
                "اكتب النوع: أصول أو التزامات أو حقوق ملكية أو إيرادات أو مصروفات.",
              ),
            );
            ok = false;
          }
          if (ok && type) {
            accepted.push({ row, id: idByCode.get(row.code) });
          }
        }

        const toCreate = accepted.filter((a) => a.id === undefined);
        const toUpdate = accepted.filter((a) => a.id !== undefined);

        if (!dryRun) {
          for (const item of accepted) {
            const type = TYPE_BY_AR[item.row.accountType] ?? "expense";
            const values = {
              code: item.row.code,
              nameAr: item.row.nameAr,
              nameEn: item.row.nameEn,
              accountType: type,
              costCenter: item.row.costCenter,
              isPostable: yes(item.row.isPostable),
              isActive: yes(item.row.isActive),
              normalBalance: ["liability", "equity", "revenue"].includes(type)
                ? "credit"
                : "debit",
            };
            if (item.id) {
              await tenantDb
                .update(glAccountsTable)
                .set(values)
                .where(eq(glAccountsTable.id, item.id));
            } else {
              await tenantDb.insert(glAccountsTable).values(values);
            }
          }
        }

        return {
          total: parsed.rows.length,
          toCreate: toCreate.length,
          toUpdate: toUpdate.length,
          issues,
        };
      });

      if (!dryRun && result.toCreate + result.toUpdate > 0) {
        await logActivity({
          req,
          propertyId,
          username: actorOf(req).name,
          userId: actorOf(req).userId,
          action: `Imported chart of accounts: ${result.toCreate} created, ${result.toUpdate} updated`,
          module: "accounting",
          entityType: "gl_account",
          entityId: undefined,
        });
      }

      res.json({ success: true, data: { dryRun, ...result } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
