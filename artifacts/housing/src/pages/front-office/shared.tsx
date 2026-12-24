import { useCallback } from "react";
import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { useProperty } from "@/context/PropertyContext";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Shared types and plumbing for the front office screens.
 *
 * The front office is deliberately split into separate screens the way Opera
 * splits it: Billing (cashiering), Rates & Packages, and Business Date & End of
 * Day. Each screen owns its own data and permissions; nothing here talks to the
 * API except the small `api` helper the hook returns.
 */

export type Totals = {
  revenue: number;
  tax: number;
  payments: number;
  adjustments: number;
  byCode: Record<string, number>;
  byMethod: Record<string, number>;
};

export type CloseException = {
  code: string;
  message: string;
  messageAr?: string;
  severity: "error" | "warning";
  folioId?: number;
};

export type BusinessDateState = {
  businessDate: string;
  status: string;
  lastClosedAt: string | null;
  lastClosedBy: string | null;
  totals: Totals;
  exceptions: CloseException[];
  openFolios: Array<{ id: number; guestName: string; balance: number }>;
};

export type EndOfDayRun = {
  id: number;
  businessDate: string;
  closedAt: string;
  closedBy: string | null;
  revenue: number;
  tax: number;
  payments: number;
  adjustments: number;
  exceptionCount: number;
  status: string;
  reopenedBy?: string | null;
  reopenReason?: string;
};

export type RatePlan = {
  id: number;
  code: string;
  nameEn: string;
  nameAr: string;
  currency: string;
  pricingMode: string;
  baseAmount: number;
  taxPercent: number;
  isActive: boolean;
  prices: Array<{ roomType: string; amount: number }>;
  seasons: Array<{
    name: string;
    startDate: string;
    endDate: string;
    multiplier: number;
  }>;
};

export type FolioPosting = {
  id: number;
  businessDate: string;
  kind: string;
  code: string;
  description: string;
  amount: number;
  method: string | null;
  tenderedCurrency?: string | null;
  tenderedAmount?: number | null;
  source: string;
  voided: boolean;
  runningBalance: number;
};

export type Folio = {
  id: number;
  guestName: string;
  roomType: string;
  ratePlanId: number | null;
  checkInDate: string;
  checkOutDate: string;
  status: string;
  currency: string;
  summary: {
    charges: number;
    payments: number;
    adjustments: number;
    balance: number;
    postings: number;
  };
  postings: FolioPosting[];
  businessDate?: string;
};

export type FolioListItem = {
  id: number;
  guestName: string;
  roomType: string;
  checkInDate: string;
  checkOutDate: string;
  status: string;
  balance: number;
};

export function money(value: number, currency = "EGP") {
  const n = Number(value || 0);
  return `${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

/** ISO date `days` after today, used for default arrival/departure pairs. */
export function isoInDays(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The server's own reason in the language of the screen. */
export function refusalText(data: any, ar: boolean, fallback: string): string {
  return (
    data?.details?.[0]?.message ||
    (ar
      ? data?.messageAr || data?.error
      : data?.errorEn || data?.messageEn || data?.error || data?.message) ||
    data?.message ||
    fallback
  );
}

export function useFrontOffice() {
  const { activePropertyId } = useProperty();
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId =
    typeof activePropertyId === "number" ? activePropertyId : null;

  const api = useCallback(
    (path: string, init?: RequestInit) => {
      const sep = path.includes("?") ? "&" : "?";
      const url = propertyId ? `${path}${sep}propertyId=${propertyId}` : path;
      return fetch(url, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(init?.headers || {}),
        },
      });
    },
    [propertyId],
  );

  return { ar, propertyId, api };
}

export function NoPropertyCard({ ar }: { ar: boolean }) {
  return (
    <div className="p-6">
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          {ar
            ? "اختر فندقاً أولاً لإدارة المكتب الأمامي."
            : "Select a property first to use the front office."}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The screen title block every front office screen shares: a small module
 * breadcrumb (the Opera menu path), the screen name, and its actions.
 */
export function ScreenHeader({
  icon,
  eyebrow,
  title,
  description,
  actions,
}: {
  icon: ReactNode;
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="text-xs uppercase tracking-wide text-muted-foreground">
          {eyebrow}
        </div>
        <h1 className="text-2xl font-bold flex items-center gap-2 mt-0.5">
          {icon}
          {title}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const WORDS: Record<string, { en: string; ar: string }> = {
  charge: { en: "Charge", ar: "بند" },
  payment: { en: "Payment", ar: "دفعة" },
  discount: { en: "Discount", ar: "خصم" },
  refund: { en: "Refund", ar: "رد مبلغ" },
  adjustment: { en: "Adjustment", ar: "تسوية" },
  tax: { en: "Tax", ar: "ضريبة" },
  room: { en: "Room", ar: "إقامة" },
  cash: { en: "Cash", ar: "نقدي" },
  card: { en: "Card", ar: "بطاقة" },
  transfer: { en: "Transfer", ar: "تحويل" },
  company: { en: "Company account", ar: "على حساب شركة" },
  ota: { en: "OTA", ar: "موقع حجوزات" },
  other: { en: "Other", ar: "أخرى" },
  nightly: { en: "Nightly", ar: "ليلي" },
  weekly: { en: "Weekly", ar: "أسبوعي" },
  monthly: { en: "Monthly", ar: "شهري" },
  open: { en: "Open", ar: "مفتوح" },
  closed: { en: "Closed", ar: "مقفول" },
  closed_with_exceptions: {
    en: "Closed with exceptions",
    ar: "مقفول باستثناءات",
  },
  reopened: { en: "Reopened", ar: "أُعيد فتحه" },
  settled: { en: "Settled", ar: "مسدَّد" },
  running: { en: "Running", ar: "جارٍ" },
  completed: { en: "Completed", ar: "تم" },
  failed: { en: "Failed", ar: "فشل" },
};

/** A stored value (a posting kind, a payment method, a status) as a word. */
export function deskWord(value: string, ar: boolean): string {
  return WORDS[value]?.[ar ? "ar" : "en"] ?? value;
}
