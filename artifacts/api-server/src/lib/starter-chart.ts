import { eq } from "drizzle-orm";
import { glAccountsTable } from "@workspace/db";

/**
 * The starter chart of accounts a property's ledger is seeded with.
 *
 * Headings (x000) are not postable; every account below a heading hangs off
 * the heading with the same first digit. Assets and expenses carry a debit
 * normal balance, liabilities, equity and revenue a credit one. The posting
 * rules in ledger-postings.ts name accounts from this chart by code.
 */

export type SeedAccount = {
  code: string;
  nameAr: string;
  nameEn: string;
  accountType: "asset" | "liability" | "equity" | "revenue" | "expense";
  isPostable: boolean;
};

/** The standard hotel chart, in the order a trial balance reads it. */
export const STARTER_CHART: SeedAccount[] = [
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
    code: "2050",
    nameAr: "بضاعة مستلمة لم تصل فاتورتها",
    nameEn: "Goods received, not invoiced",
    accountType: "liability",
    isPostable: true,
  },
  {
    // What payroll withheld from people and now owes the tax office. Its own
    // account, because it is a debt with a filing date, not part of net pay.
    code: "2060",
    nameAr: "ضريبة كسب العمل المستحقة",
    nameEn: "Payroll income tax payable",
    accountType: "liability",
    isPostable: true,
  },
  {
    // The employee's share of social insurance, withheld and owed onwards.
    code: "2070",
    nameAr: "تأمينات اجتماعية - حصة العامل",
    nameEn: "Social insurance - employee share",
    accountType: "liability",
    isPostable: true,
  },
  {
    // The employer's share: never withheld from anyone, but owed all the same.
    code: "2071",
    nameAr: "تأمينات اجتماعية - حصة صاحب العمل",
    nameEn: "Social insurance - employer share",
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
    code: "3030",
    nameAr: "أرصدة افتتاحية",
    nameEn: "Opening balances",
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
  {
    // The employer's insurance is a cost of employing somebody, so it sits in
    // the expenses beside salaries rather than inside them.
    code: "5100",
    nameAr: "اشتراكات التأمينات - حصة صاحب العمل",
    nameEn: "Employer social insurance",
    accountType: "expense",
    isPostable: true,
  },
  {
    code: "5090",
    nameAr: "فروق جرد المخزون",
    nameEn: "Stock count differences",
    accountType: "expense",
    isPostable: true,
  },
];

/** The heading an account hangs under, or null for a heading itself. */
export function parentCodeOf(account: SeedAccount): string | null {
  return !account.isPostable && account.code.endsWith("000")
    ? null
    : `${account.code.slice(0, 1)}000`;
}

export function normalBalanceOf(
  accountType: SeedAccount["accountType"],
): "debit" | "credit" {
  return ["liability", "equity", "revenue"].includes(accountType)
    ? "credit"
    : "debit";
}

/**
 * The accounts an upgrade added by itself to hotels that had no chart yet
 * (migration tenant.gl_accounts.payroll_egypt). Nobody set them up, so on their
 * own they are not a chart, and they must not stop the real one from loading.
 */
export const UPGRADE_ADDED_CODES = ["2060", "2070", "2071", "5100"];

/**
 * Write the starter chart into a property's ledger.
 *
 * Refuses to touch a chart that already has anything in it, so it can never
 * overwrite real books; a property is seeded once, either when it is created or
 * from the chart screen's own button. Accounts an upgrade left behind are kept
 * and hung under their heading.
 */
/** The tenant-scoped database the seeding writes through. */
type TenantDb = any;

export async function seedStarterChart(
  tenantDb: TenantDb,
): Promise<{ created: number } | { alreadyHas: number }> {
  const existing: { id: number; code: string }[] = await tenantDb
    .select({ id: glAccountsTable.id, code: glAccountsTable.code })
    .from(glAccountsTable);
  if (existing.some((row) => !UPGRADE_ADDED_CODES.includes(row.code)))
    return { alreadyHas: existing.length };
  const kept = new Map(existing.map((row) => [row.code, row.id]));

  const parents = new Map<string, number>();
  let created = 0;
  for (const account of STARTER_CHART) {
    const parentCode = parentCodeOf(account);
    const parentId =
      parentCode === null ? null : (parents.get(parentCode) ?? null);
    const keptId = kept.get(account.code);
    if (keptId !== undefined) {
      await tenantDb
        .update(glAccountsTable)
        .set({ parentId })
        .where(eq(glAccountsTable.id, keptId));
      continue;
    }
    const [row] = await tenantDb
      .insert(glAccountsTable)
      .values({
        code: account.code,
        nameAr: account.nameAr,
        nameEn: account.nameEn,
        accountType: account.accountType,
        parentId,
        isPostable: account.isPostable,
        normalBalance: normalBalanceOf(account.accountType),
      })
      .returning({ id: glAccountsTable.id });
    if (!account.isPostable) parents.set(account.code, row.id);
    created++;
  }
  return { created };
}
