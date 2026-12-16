/**
 * Accounting · the starter chart.
 *
 * A property that opens the ledger for the first time has no accounts, so the
 * entry screen has nothing to post to and the module looks broken on day one.
 * This loads the chart a hotel actually starts from - the accounts an Egyptian
 * hotel's auditor asks for first - and refuses to touch a chart that already has
 * anything in it, so it can never overwrite real books.
 */
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { withTenant, glAccountsTable } from "@workspace/db";
import { count } from "drizzle-orm";
import { getTenantId } from "../../lib/request-utils.js";
import { requirePermission } from "../../middlewares/permissions.js";
import { logActivity } from "../../lib/activity-logger.js";
import { actorOf } from "../procurement/shared.js";

const router: Router = Router();

function requireProperty(req: Request, res: Response): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res.status(400).json({ success: false, message: "propertyId required" });
    return null;
  }
  return propertyId;
}

type SeedAccount = {
  code: string;
  nameAr: string;
  nameEn: string;
  accountType: "asset" | "liability" | "equity" | "revenue" | "expense";
  isPostable: boolean;
};

/** The standard hotel chart, in the order a trial balance reads it. */
const CHART: SeedAccount[] = [
  {
    code: "1000",
    nameAr: "الأصول",
    nameEn: "Assets",
    accountType: "asset",
    isPostable: false,
  },
  {
    code: "1010",
    nameAr: "النقدية بالصندوق",
    nameEn: "Cash on hand",
    accountType: "asset",
    isPostable: true,
  },
  {
    code: "1020",
    nameAr: "النقدية بالبنك",
    nameEn: "Cash at bank",
    accountType: "asset",
    isPostable: true,
  },
  {
    code: "1030",
    nameAr: "مدينون - نزلاء",
    nameEn: "Guest receivables",
    accountType: "asset",
    isPostable: true,
  },
  {
    code: "1040",
    nameAr: "مخزون الأغذية والمشروبات",
    nameEn: "Food and beverage inventory",
    accountType: "asset",
    isPostable: true,
  },
  {
    code: "1050",
    nameAr: "مخزون مستلزمات التشغيل",
    nameEn: "Operating supplies inventory",
    accountType: "asset",
    isPostable: true,
  },
  {
    code: "1060",
    nameAr: "مصروفات مدفوعة مقدماً",
    nameEn: "Prepaid expenses",
    accountType: "asset",
    isPostable: true,
  },
  {
    code: "1070",
    nameAr: "ضريبة القيمة المضافة - مشتريات",
    nameEn: "Input VAT recoverable",
    accountType: "asset",
    isPostable: true,
  },
  {
    code: "1100",
    nameAr: "أصول ثابتة",
    nameEn: "Fixed assets",
    accountType: "asset",
    isPostable: true,
  },

  {
    code: "2000",
    nameAr: "الالتزامات",
    nameEn: "Liabilities",
    accountType: "liability",
    isPostable: false,
  },
  {
    code: "2010",
    nameAr: "دائنون - موردون",
    nameEn: "Supplier payables",
    accountType: "liability",
    isPostable: true,
  },
  {
    code: "2020",
    nameAr: "ضريبة القيمة المضافة المستحقة",
    nameEn: "VAT payable",
    accountType: "liability",
    isPostable: true,
  },
  {
    code: "2030",
    nameAr: "رواتب مستحقة",
    nameEn: "Accrued payroll",
    accountType: "liability",
    isPostable: true,
  },
  {
    code: "2040",
    nameAr: "إيرادات مقبوضة مقدماً",
    nameEn: "Deferred revenue",
    accountType: "liability",
    isPostable: true,
  },

  {
    code: "3000",
    nameAr: "حقوق الملكية",
    nameEn: "Equity",
    accountType: "equity",
    isPostable: false,
  },
  {
    code: "3010",
    nameAr: "رأس المال",
    nameEn: "Capital",
    accountType: "equity",
    isPostable: true,
  },
  {
    code: "3020",
    nameAr: "الأرباح المحتجزة",
    nameEn: "Retained earnings",
    accountType: "equity",
    isPostable: true,
  },

  {
    code: "4000",
    nameAr: "الإيرادات",
    nameEn: "Revenue",
    accountType: "revenue",
    isPostable: false,
  },
  {
    code: "4010",
    nameAr: "إيرادات الإقامة",
    nameEn: "Room revenue",
    accountType: "revenue",
    isPostable: true,
  },
  {
    code: "4020",
    nameAr: "إيرادات المطعم",
    nameEn: "Restaurant revenue",
    accountType: "revenue",
    isPostable: true,
  },
  {
    code: "4030",
    nameAr: "إيرادات العضويات",
    nameEn: "Membership revenue",
    accountType: "revenue",
    isPostable: true,
  },
  {
    code: "4040",
    nameAr: "إيرادات الأنشطة الرياضية",
    nameEn: "Sports revenue",
    accountType: "revenue",
    isPostable: true,
  },
  {
    code: "4050",
    nameAr: "إيرادات أخرى",
    nameEn: "Other revenue",
    accountType: "revenue",
    isPostable: true,
  },

  {
    code: "5000",
    nameAr: "المصروفات",
    nameEn: "Expenses",
    accountType: "expense",
    isPostable: false,
  },
  {
    code: "5010",
    nameAr: "تكلفة الأغذية والمشروبات",
    nameEn: "Food and beverage cost",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5020",
    nameAr: "رواتب وأجور",
    nameEn: "Salaries and wages",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5030",
    nameAr: "التدبير المنزلي ومستلزماته",
    nameEn: "Housekeeping supplies",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5040",
    nameAr: "كهرباء ومياه",
    nameEn: "Utilities",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5050",
    nameAr: "صيانة وإصلاحات",
    nameEn: "Repairs and maintenance",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5060",
    nameAr: "إيجارات",
    nameEn: "Rent",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5070",
    nameAr: "مصروفات إدارية وعمومية",
    nameEn: "Administrative expenses",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5080",
    nameAr: "تسويق وبيع",
    nameEn: "Marketing and sales",
    accountType: "expense",
    isPostable: true,
  },
];

router.post(
  "/accounts/seed",
  requirePermission("accounting", "create"),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const propertyId = requireProperty(req, res);
      if (!propertyId) return;

      const result = await withTenant(propertyId, async (tenantDb) => {
        const [existing] = await tenantDb
          .select({ total: count() })
          .from(glAccountsTable);
        if ((existing?.total ?? 0) > 0)
          return { alreadyHas: existing?.total ?? 0 };

        const parents = new Map<string, number>();
        let created = 0;
        for (const account of CHART) {
          const parentCode = `${account.code.slice(0, 1)}000`;
          const parentId =
            !account.isPostable && account.code.endsWith("000")
              ? null
              : (parents.get(parentCode) ?? null);
          const [row] = await tenantDb
            .insert(glAccountsTable)
            .values({
              code: account.code,
              nameAr: account.nameAr,
              nameEn: account.nameEn,
              accountType: account.accountType,
              parentId,
              isPostable: account.isPostable,
              normalBalance: ["liability", "equity", "revenue"].includes(
                account.accountType,
              )
                ? "credit"
                : "debit",
            })
            .returning({ id: glAccountsTable.id });
          if (!account.isPostable) parents.set(account.code, row.id);
          created++;
        }
        return { created };
      });

      if ("alreadyHas" in result) {
        res.status(409).json({
          success: false,
          message: `this chart already has ${result.alreadyHas} accounts; the starter chart is only for an empty ledger`,
        });
        return;
      }

      await logActivity({
        req,
        propertyId,
        username: actorOf(req).name,
        userId: actorOf(req).userId,
        action: `Loaded the standard chart of accounts (${result.created} accounts)`,
        module: "accounting",
        entityType: "gl_account",
        entityId: undefined,
      });

      res
        .status(201)
        .json({ success: true, data: { created: result.created } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
