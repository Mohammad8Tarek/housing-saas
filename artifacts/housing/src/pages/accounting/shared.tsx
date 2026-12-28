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
  postedBy: string;
  postedAt: string | null;
  lineCount: number;
};

/**
 * Where an entry came from, when the app has a page for that record. A source
 * without a page of its own stays plain text: a link that lands on a list and
 * leaves the person hunting is worse than no link.
 */
export function sourceHref(entry: {
  sourceType: string;
  sourceId?: number | null;
  descriptionAr?: string;
  descriptionEn?: string;
}) {
  const id = Number(entry.sourceId);
  if (!Number.isFinite(id) || id <= 0) return null;
  if (entry.sourceType === "restaurant") return `/restaurant/check/${id}`;
  // A supplier invoice and a payment against it both post with the invoice as
  // their source, so one page shows the bill, its payments and its entries.
  if (entry.sourceType === "procurement") return `/procurement/invoices/${id}`;
  // A payroll entry's source id is the run, and a run has its own page.
  if (entry.sourceType === "payroll") return `/hr/payroll/${id}`;
  // A sports entry's source id is the enrolment. Older enrolments still post
  // as "membership" and are handled below, so anything labelled sports here is
  // an enrolment that has its own page.
  if (entry.sourceType === "sports") return `/sports/enrollments/${id}`;
  // A club subscription posts as "اشتراك عضوية SUB-…". Sports enrolments
  // written before they had their own source type still say "membership", so
  // the description decides here, not the source alone: linking an old sports
  // row to a subscription would open the wrong record.
  if (entry.sourceType === "membership") {
    const text = entry.descriptionAr || entry.descriptionEn || "";
    return /(?:اشتراك عضوية|Membership subscription)/.test(text)
      ? `/memberships/subscriptions/${id}`
      : null;
  }
  // A front-office entry's source id is the folio LINE. The folio number leads
  // the description ("حساب نزيل 7 #41: ..."), and the billing screen opens a
  // folio from ?folio=.
  if (entry.sourceType === "front_office") {
    const folio = /(?:حساب نزيل|Guest folio)\s+(\d+)/.exec(
      entry.descriptionAr || entry.descriptionEn || "",
    );
    return folio ? `/front-office/billing?folio=${folio[1]}` : null;
  }
  return null;
}
