import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { showApiError } from "@/lib/api-error";
import { Button } from "@/components/ui/button";

/**
 * What the desk must not miss.
 *
 * The day close no longer refuses on a folio that could not be priced, so this
 * list is where those folios stay visible: every unpriced account and every
 * open balance, with the amount and a way straight into the folio. It shows
 * nothing at all when the house is clean, so a card on the screen means there
 * is something to fix.
 */
type AttentionItem = {
  code: string;
  severity: "warning" | "error";
  folioId: number | null;
  messageAr: string;
  messageEn: string;
  amount: number;
};

export function AttentionCard({
  onOpenFolio,
  refreshKey = 0,
}: {
  onOpenFolio?: (folioId: number) => void;
  refreshKey?: number;
}) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { activePropertyId, buildNavHref } = useProperty();
  const propertyId =
    typeof activePropertyId === "number" ? activePropertyId : undefined;

  const [items, setItems] = useState<AttentionItem[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!propertyId) return;
    setLoading(true);
    try {
      const raw = await fetch(
        `/api/front-office/attention?propertyId=${propertyId}`,
        { credentials: "include" },
      );
      const data = await raw.json().catch(() => ({}));
      setItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      showApiError(err, ar ? "تعذر تحميل التنبيهات" : "Failed to load alerts");
    } finally {
      setLoading(false);
    }
  }, [propertyId, ar]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (!propertyId || items.length === 0) return null;

  return (
    <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <p className="text-sm font-bold">
            {ar
              ? `${items.length} حساب يحتاج متابعة قبل أن يُغلق اليوم نظيفاً`
              : `${items.length} folio(s) need attention before the day is clean`}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void load()}
          disabled={loading}
          className="h-7 text-xs"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${ar ? "ml-1" : "mr-1"} ${loading ? "animate-spin" : ""}`}
          />
          {ar ? "تحديث" : "Refresh"}
        </Button>
      </div>
      <ul className="mt-2 space-y-1.5">
        {items.map((item, index) => (
          <li
            key={`${item.code}-${item.folioId ?? index}`}
            className="flex items-center justify-between gap-3 rounded-lg bg-background/70 px-3 py-2 text-xs"
          >
            <span className="flex-1">
              {ar ? item.messageAr : item.messageEn}
              {item.amount ? (
                <span className="font-mono font-semibold mx-1">
                  {item.amount.toFixed(2)}
                </span>
              ) : null}
            </span>
            {item.folioId ? (
              <Button
                size="sm"
                variant="outline"
                className="h-6 text-[11px]"
                onClick={() => {
                  if (onOpenFolio) {
                    onOpenFolio(item.folioId as number);
                    return;
                  }
                  window.location.assign(
                    buildNavHref(`/front-office/billing?folio=${item.folioId}`),
                  );
                }}
              >
                {ar ? "فتح الحساب" : "Open folio"}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
