/**
 * Accounting UI — shared pieces.
 */
import { customFetch } from "@workspace/api-client-react";
import { useProperty } from "@/context/PropertyContext";

export function useActivePropertyId(): number | undefined {
  const { activePropertyId } = useProperty() as { activePropertyId?: unknown };
  const numeric = Number(activePropertyId);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function withProperty(path: string, propertyId?: number): string {
  if (!propertyId) return path;
  return path.includes("?")
    ? `${path}&propertyId=${propertyId}`
    : `${path}?propertyId=${propertyId}`;
}

export async function apiGet<T>(path: string, propertyId?: number): Promise<T> {
  return customFetch<T>(withProperty(path, propertyId));
}

export async function apiSend<T>(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body: unknown,
  propertyId?: number,
): Promise<T> {
  return customFetch<T>(withProperty(path, propertyId), {
    method,
    body: JSON.stringify(body ?? {}),
  } as RequestInit);
}

export function money(value: string | number | null | undefined): string {
  const n = Number(value ?? 0);
  return n.toLocaleString("en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const ACCOUNT_TYPES: Record<string, { ar: string; en: string }> = {
  asset: { ar: "أصول", en: "Assets" },
  liability: { ar: "التزامات", en: "Liabilities" },
  equity: { ar: "حقوق ملكية", en: "Equity" },
  revenue: { ar: "إيرادات", en: "Revenue" },
  expense: { ar: "مصروفات", en: "Expenses" },
};

export const ENTRY_STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: "مسودة", en: "Draft" },
  posted: { ar: "مُرحَّل", en: "Posted" },
  reversed: { ar: "معكوس", en: "Reversed" },
};

export const SOURCE_TYPES: Record<string, { ar: string; en: string }> = {
  manual: { ar: "يدوي", en: "Manual" },
  restaurant: { ar: "المطعم", en: "Restaurant" },
  procurement: { ar: "المشتريات", en: "Procurement" },
  payroll: { ar: "الرواتب", en: "Payroll" },
  membership: { ar: "العضويات", en: "Memberships" },
  membership_dues: { ar: "اشتراكات النادي", en: "Club dues" },
  sports: { ar: "الأنشطة", en: "Sports" },
  inventory: { ar: "المخزن", en: "Inventory" },
  cash_shift: { ar: "وردية الخزينة", en: "Cash shift" },
  client_account: { ar: "حسابات الشركات", en: "Company account" },
  bank: { ar: "مطابقة البنك", en: "Bank reconciliation" },
  opening: { ar: "رصيد افتتاحي", en: "Opening balance" },
  year_close: { ar: "إقفال السنة", en: "Year close" },
  accounting: { ar: "المحاسبة", en: "Accounting" },
  front_office: { ar: "الاستقبال", en: "Front office" },
};

export type Account = {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  accountType: string;
  parentId: number | null;
  isPostable: boolean;
  normalBalance: string;
  costCenter: string;
  isActive: boolean;
  debit: number;
  credit: number;
};

export type Entry = {
  id: number;
  entryNo: string;
  entryDate: string;
  period: string;
  descriptionAr: string;
  descriptionEn: string;
  sourceType: string;
  sourceId: number | null;
  status: string;
  totalDebit: string;
  totalCredit: string;
  /** the record's own currency, and its rate that day when it was foreign */
  currency: string;
  exchangeRate: string | null;
  postedBy: string;
  postedAt: string | null;
  lineCount: number;
};

export function accountName(
  account: { nameAr: string; nameEn?: string },
  ar: boolean,
): string {
  return (ar ? account.nameAr : account.nameEn) || account.nameAr;
}
