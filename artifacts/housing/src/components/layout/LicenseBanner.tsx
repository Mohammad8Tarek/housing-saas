/**
 * License banner — shown to EVERY user of a property (not just admins):
 *   • 30 days before the license ends: a notice
 *   • 7 days before: an urgent notice
 *   • expired: read-only warning
 *   • suspended: full lock warning
 * It reads one cached endpoint (15s server cache), so it is cheap on every
 * page load and never depends on a cron job.
 */
import { useQuery } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { AlertTriangle, Clock, Lock, ShieldAlert } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";

export interface LicenseStateLite {
  propertyId: number;
  status: "active" | "expired" | "suspended" | "missing" | "not_started";
  plan: string | null;
  endsAt: string | null;
  daysLeft: number | null;
  bedCap: number | null;
  bedCount: number | null;
  bedsRemaining: number | null;
  warning: "none" | "notice" | "urgent" | "expired" | "suspended";
  messageAr: string;
  messageEn: string;
  suspendReason: string | null;
}

export function useLicenseState(propertyId?: number | "all") {
  const enabled = typeof propertyId === "number" && propertyId > 0;
  return useQuery({
    queryKey: ["license-status", propertyId],
    queryFn: () =>
      customFetch<LicenseStateLite>(
        `/api/licensing/status?propertyId=${propertyId}`,
      ),
    enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
}

export function LicenseBanner() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { activePropertyId } = useProperty();
  const { data } = useLicenseState(activePropertyId);

  if (!data || data.warning === "none") return null;

  const tone =
    data.warning === "notice"
      ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
      : data.warning === "urgent"
        ? "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-200"
        : "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200";

  const Icon =
    data.warning === "suspended"
      ? Lock
      : data.warning === "expired"
        ? ShieldAlert
        : data.warning === "urgent"
          ? AlertTriangle
          : Clock;

  return (
    <div
      className={`mb-4 rounded-lg border px-4 py-3 flex items-start gap-3 text-sm shadow-sm ${tone}`}
      role="status"
    >
      <Icon className="w-5 h-5 flex-shrink-0 mt-0.5" />
      <div className="flex-1 space-y-0.5">
        <p className="font-semibold">
          {data.warning === "suspended"
            ? ar
              ? "تشغيل النظام موقوف لهذا الفندق"
              : "Property operation suspended"
            : data.warning === "expired"
              ? ar
                ? "انتهى ترخيص النظام: قراءة فقط"
                : "Property license expired — read-only"
              : ar
                ? "ترخيص النظام قرب ينتهي"
                : "Property license expiring soon"}
        </p>
        <p>{ar ? data.messageAr : data.messageEn}</p>
        {data.bedCap !== null && (
          <p className="text-xs opacity-80">
            {ar
              ? `الأسرّة المرخّصة ${data.bedCap} — المستخدمة ${data.bedCount ?? 0}`
              : `Licensed beds ${data.bedCap} — in use ${data.bedCount ?? 0}`}
          </p>
        )}
      </div>
    </div>
  );
}
