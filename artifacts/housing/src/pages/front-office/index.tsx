import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PermissionGate } from "@/components/ui/permission-gate";
import { FormSkeleton } from "@/components/ui/page-states";
import { useProperty } from "@/context/PropertyContext";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Coins,
  Plus,
  Receipt,
  RefreshCw,
  SunMedium,
} from "lucide-react";

/**
 * Front office — the Opera-shaped money layer: the hotel's business date, its
 * rate plans, and the guest folios.
 *
 * Three tabs, one screen, because that is how a desk actually works: you price
 * the stay, you post to the account, and at night you close the day.
 */

type Totals = {
  revenue: number;
  tax: number;
  payments: number;
  adjustments: number;
  byCode: Record<string, number>;
  byMethod: Record<string, number>;
};

type CloseException = {
  code: string;
  message: string;
  severity: "error" | "warning";
  folioId?: number;
};

type BusinessDateState = {
  businessDate: string;
  status: string;
  lastClosedAt: string | null;
  lastClosedBy: string | null;
  totals: Totals;
  exceptions: CloseException[];
  openFolios: Array<{ id: number; guestName: string; balance: number }>;
};

type RatePlan = {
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

type FolioPosting = {
  id: number;
  businessDate: string;
  kind: string;
  code: string;
  description: string;
  amount: number;
  method: string | null;
  source: string;
  voided: boolean;
  runningBalance: number;
};

type Folio = {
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

type FolioListItem = {
  id: number;
  guestName: string;
  roomType: string;
  checkInDate: string;
  checkOutDate: string;
  status: string;
  balance: number;
};

function money(value: number, currency = "EGP") {
  const n = Number(value || 0);
  return `${n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function FrontOffice() {
  const { activePropertyId } = useProperty();
  const { language } = useLanguage();
  const { can } = usePermission();
  const ar = language === "ar";
  const propertyId =
    typeof activePropertyId === "number" ? activePropertyId : null;

  const canEdit = can("front_office", "edit");
  const canCloseDay = can("front_office", "close_day");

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

  // ── business date ─────────────────────────────────────────────────────────
  const [day, setDay] = useState<BusinessDateState | null>(null);
  const [dayLoading, setDayLoading] = useState(true);
  const [dayError, setDayError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [lastClose, setLastClose] = useState<{
    closedDate: string;
    businessDate: string;
    exceptions: CloseException[];
    nightsPosted: number;
  } | null>(null);

  const loadDay = useCallback(async () => {
    if (!propertyId) return;
    setDayLoading(true);
    setDayError(null);
    try {
      const res = await api("/api/front-office/business-date");
      if (!res.ok)
        throw new Error(`Failed to load the business date (${res.status})`);
      setDay(await res.json());
    } catch (err: any) {
      setDayError(err?.message || "Failed to load the business date");
    } finally {
      setDayLoading(false);
    }
  }, [api, propertyId]);

  useEffect(() => {
    void loadDay();
  }, [loadDay]);

  const closeDay = async () => {
    setClosing(true);
    try {
      const res = await api("/api/front-office/end-of-day/close", {
        method: "POST",
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to close the day");
      setLastClose({
        closedDate: data.closedDate,
        businessDate: data.businessDate,
        exceptions: data.exceptions ?? [],
        nightsPosted: data.nightsPosted ?? 0,
      });
      toast.success(
        ar
          ? `تم إغلاق ${data.closedDate} — يوم العمل الآن ${data.businessDate}`
          : `Closed ${data.closedDate} — business date is now ${data.businessDate}`,
      );
      await loadDay();
    } catch (err: any) {
      toast.error(err?.message || "Failed to close the day");
    } finally {
      setClosing(false);
    }
  };

  // ── rate plans ────────────────────────────────────────────────────────────
  const [plans, setPlans] = useState<RatePlan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [planForm, setPlanForm] = useState({
    code: "",
    nameEn: "",
    nameAr: "",
    baseAmount: "150",
    taxPercent: "14",
    pricingMode: "nightly",
    roomType: "",
    roomTypeAmount: "",
    seasonName: "",
    seasonStart: "",
    seasonEnd: "",
    seasonMultiplier: "1.5",
  });
  const [savingPlan, setSavingPlan] = useState(false);
  const [preview, setPreview] = useState<{
    nights: number;
    subtotal: number;
    tax: number;
    total: number;
    lines: Array<{ date: string; amount: number; seasonName: string | null }>;
  } | null>(null);
  const [previewPlanId, setPreviewPlanId] = useState<number | null>(null);
  const [previewDates, setPreviewDates] = useState({
    checkIn: todayIso(),
    checkOut: todayIso(),
  });

  const loadPlans = useCallback(async () => {
    if (!propertyId) return;
    setPlansLoading(true);
    try {
      const res = await api("/api/front-office/rate-plans");
      if (!res.ok) throw new Error("Failed to load rate plans");
      const data = await res.json();
      setPlans(data.ratePlans ?? []);
    } catch {
      setPlans([]);
    } finally {
      setPlansLoading(false);
    }
  }, [api, propertyId]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const createPlan = async () => {
    setSavingPlan(true);
    try {
      const body: any = {
        code: planForm.code.trim().toUpperCase(),
        nameEn: planForm.nameEn.trim(),
        nameAr: planForm.nameAr.trim(),
        baseAmount: Number(planForm.baseAmount) || 0,
        taxPercent: Number(planForm.taxPercent) || 0,
        pricingMode: planForm.pricingMode,
      };
      if (planForm.roomType.trim() && planForm.roomTypeAmount) {
        body.prices = [
          {
            roomType: planForm.roomType.trim(),
            amount: Number(planForm.roomTypeAmount) || 0,
          },
        ];
      }
      if (
        planForm.seasonName.trim() &&
        planForm.seasonStart &&
        planForm.seasonEnd
      ) {
        body.seasons = [
          {
            name: planForm.seasonName.trim(),
            startDate: planForm.seasonStart,
            endDate: planForm.seasonEnd,
            multiplier: Number(planForm.seasonMultiplier) || 1,
          },
        ];
      }
      const res = await api("/api/front-office/rate-plans", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.details?.[0]?.message ||
            data?.error ||
            "Failed to create the rate plan",
        );
      }
      toast.success(ar ? "تم إنشاء خطة السعر" : "Rate plan created");
      setPlanForm((f) => ({
        ...f,
        code: "",
        nameEn: "",
        nameAr: "",
        roomType: "",
        roomTypeAmount: "",
        seasonName: "",
        seasonStart: "",
        seasonEnd: "",
      }));
      await loadPlans();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create the rate plan");
    } finally {
      setSavingPlan(false);
    }
  };

  const runPreview = async (planId: number) => {
    setPreviewPlanId(planId);
    setPreview(null);
    try {
      const res = await api(
        `/api/front-office/rate-plans/${planId}/preview?checkIn=${previewDates.checkIn}&checkOut=${previewDates.checkOut}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to price the stay");
      setPreview(data);
    } catch (err: any) {
      toast.error(err?.message || "Failed to price the stay");
    }
  };

  // ── folios ────────────────────────────────────────────────────────────────
  const [folios, setFolios] = useState<FolioListItem[]>([]);
  const [foliosLoading, setFoliosLoading] = useState(true);
  const [folio, setFolio] = useState<Folio | null>(null);
  const [newFolio, setNewFolio] = useState({
    guestName: "",
    roomType: "",
    ratePlanId: "",
    checkInDate: todayIso(),
    checkOutDate: todayIso(),
  });
  const [posting, setPosting] = useState({
    kind: "charge",
    code: "",
    description: "",
    amount: "",
    method: "cash",
    reference: "",
  });
  const [busy, setBusy] = useState(false);

  const loadFolios = useCallback(async () => {
    if (!propertyId) return;
    setFoliosLoading(true);
    try {
      const res = await api("/api/front-office/folios?status=open");
      if (!res.ok) throw new Error("Failed to load folios");
      const data = await res.json();
      setFolios(data.folios ?? []);
    } catch {
      setFolios([]);
    } finally {
      setFoliosLoading(false);
    }
  }, [api, propertyId]);

  useEffect(() => {
    void loadFolios();
  }, [loadFolios]);

  const openFolio = async (id: number) => {
    try {
      const res = await api(`/api/front-office/folios/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load the folio");
      setFolio(data);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load the folio");
    }
  };

  const createFolio = async () => {
    setBusy(true);
    try {
      const res = await api("/api/front-office/folios", {
        method: "POST",
        body: JSON.stringify({
          guestName: newFolio.guestName.trim(),
          roomType: newFolio.roomType.trim(),
          ratePlanId: newFolio.ratePlanId
            ? Number(newFolio.ratePlanId)
            : undefined,
          checkInDate: newFolio.checkInDate,
          checkOutDate: newFolio.checkOutDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.details?.[0]?.message ||
            data?.error ||
            "Failed to open the folio",
        );
      }
      toast.success(
        ar
          ? `تم فتح الحساب — تم ترحيل ${data.postedNights} حركة سعر`
          : `Folio opened — ${data.postedNights} rate night(s) posted`,
      );
      setFolio(data.folio);
      setNewFolio((f) => ({ ...f, guestName: "" }));
      await loadFolios();
    } catch (err: any) {
      toast.error(err?.message || "Failed to open the folio");
    } finally {
      setBusy(false);
    }
  };

  const postToFolio = async () => {
    if (!folio) return;
    setBusy(true);
    try {
      const path =
        posting.kind === "payment"
          ? `/api/front-office/folios/${folio.id}/payments`
          : `/api/front-office/folios/${folio.id}/postings`;
      const body: any = {
        kind: posting.kind,
        code: posting.code.trim() || undefined,
        description: posting.description.trim() || undefined,
        amount: Number(posting.amount) || 0,
      };
      if (posting.kind === "payment") {
        body.method = posting.method;
        body.reference = posting.reference.trim() || undefined;
      }
      const res = await api(path, {
        method: "POST",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.details?.[0]?.message ||
            data?.error ||
            "Failed to post to the folio",
        );
      }
      setFolio(data.folio);
      setPosting((p) => ({
        ...p,
        amount: "",
        description: "",
        code: "",
        reference: "",
      }));
      toast.success(ar ? "تم الترحيل على الحساب" : "Posted to the folio");
      await Promise.all([loadFolios(), loadDay()]);
    } catch (err: any) {
      toast.error(err?.message || "Failed to post to the folio");
    } finally {
      setBusy(false);
    }
  };

  const voidPosting = async (postingId: number) => {
    if (!folio) return;
    setBusy(true);
    try {
      const res = await api(
        `/api/front-office/folios/${folio.id}/postings/${postingId}/void`,
        { method: "POST", body: "{}" },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to void the posting");
      setFolio(data.folio);
      await Promise.all([loadFolios(), loadDay()]);
      toast.success(ar ? "تم إلغاء الحركة" : "Posting voided");
    } catch (err: any) {
      toast.error(err?.message || "Failed to void the posting");
    } finally {
      setBusy(false);
    }
  };

  const closeFolio = async () => {
    if (!folio) return;
    setBusy(true);
    try {
      const res = await api(`/api/front-office/folios/${folio.id}/close`, {
        method: "POST",
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to close the folio");
      toast.success(ar ? "تم إغلاق الحساب" : "Folio closed");
      setFolio(null);
      await Promise.all([loadFolios(), loadDay()]);
    } catch (err: any) {
      toast.error(err?.message || "Failed to close the folio");
    } finally {
      setBusy(false);
    }
  };

  const activePlans = useMemo(() => plans.filter((p) => p.isActive), [plans]);

  if (!propertyId) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {ar
              ? "اختر فرعاً أولاً لإدارة المكتب الأمامي."
              : "Select a property first to use the front office."}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4" dir={ar ? "rtl" : "ltr"}>
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Receipt className="w-6 h-6 text-primary" />
          {ar ? "المكتب الأمامي" : "Front Office"}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {ar
            ? "يوم العمل، الأسعار والحزم، وحساب المقيم — بترتيب Opera"
            : "Business date, rates & packages, and the guest folio — the Opera order of work"}
        </p>
      </div>

      <Tabs defaultValue="business-date" className="w-full">
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="business-date">
            <CalendarClock className="w-4 h-4 me-1.5" />
            {ar ? "يوم العمل" : "Business Date"}
          </TabsTrigger>
          <TabsTrigger value="rates">
            <Coins className="w-4 h-4 me-1.5" />
            {ar ? "الأسعار والحزم" : "Rates & Packages"}
          </TabsTrigger>
          <TabsTrigger value="folios">
            <Receipt className="w-4 h-4 me-1.5" />
            {ar ? "حساب المقيم" : "Folio"}
          </TabsTrigger>
        </TabsList>

        {/* ── Business date ───────────────────────────────────────────────── */}
        <TabsContent value="business-date" className="space-y-4">
          {dayLoading ? (
            <FormSkeleton fields={4} />
          ) : dayError ? (
            <Card>
              <CardContent className="py-10 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-destructive mx-auto" />
                <p className="text-sm">{dayError}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadDay()}
                >
                  <RefreshCw className="w-4 h-4 me-1.5" />
                  {ar ? "إعادة المحاولة" : "Retry"}
                </Button>
              </CardContent>
            </Card>
          ) : day ? (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                <Card className="md:col-span-1 border-primary/30 bg-primary/5">
                  <CardHeader className="pb-2">
                    <CardDescription className="text-xs uppercase tracking-wide">
                      {ar ? "يوم العمل الحالي" : "Current business date"}
                    </CardDescription>
                    <CardTitle className="text-3xl font-bold tabular-nums">
                      {day.businessDate}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs text-muted-foreground">
                    <Badge variant="outline" className="text-[11px]">
                      {day.status === "open"
                        ? ar
                          ? "مفتوح"
                          : "Open"
                        : day.status}
                    </Badge>
                    <p>
                      {day.lastClosedAt
                        ? `${ar ? "آخر إغلاق" : "Last closed"}: ${String(
                            day.lastClosedAt,
                          ).slice(
                            0,
                            10,
                          )} ${day.lastClosedBy ? `· ${day.lastClosedBy}` : ""}`
                        : ar
                          ? "لم يتم إغلاق يوم بعد"
                          : "No day closed yet"}
                    </p>
                  </CardContent>
                </Card>

                <Card className="md:col-span-2">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      <SunMedium className="w-4 h-4 text-primary" />
                      {ar ? "إجماليات اليوم" : "Today's totals"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                      {[
                        {
                          label: ar ? "الإيراد" : "Revenue",
                          value: day.totals.revenue,
                        },
                        {
                          label: ar ? "الضريبة" : "Tax",
                          value: day.totals.tax,
                        },
                        {
                          label: ar ? "المدفوعات" : "Payments",
                          value: day.totals.payments,
                        },
                        {
                          label: ar ? "التسويات" : "Adjustments",
                          value: day.totals.adjustments,
                        },
                      ].map((t) => (
                        <div key={t.label} className="rounded-lg border p-3">
                          <div className="text-[11px] text-muted-foreground">
                            {t.label}
                          </div>
                          <div className="font-semibold tabular-nums mt-1">
                            {money(t.value)}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-3 text-[11px] text-muted-foreground">
                      {Object.entries(day.totals.byMethod ?? {}).map(
                        ([m, v]) => (
                          <Badge
                            key={m}
                            variant="secondary"
                            className="text-[11px]"
                          >
                            {m}: {money(Number(v))}
                          </Badge>
                        ),
                      )}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader className="pb-2 flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-base">
                      {ar ? "استثناءات الإغلاق" : "Close exceptions"}
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {ar
                        ? "ما يجب أن يراه المكتب قبل ترحيل اليوم"
                        : "What the desk must see before rolling the day"}
                    </CardDescription>
                  </div>
                  <Badge
                    variant={day.exceptions.length ? "destructive" : "outline"}
                  >
                    {day.exceptions.length}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2">
                  {day.exceptions.length === 0 ? (
                    <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      {ar
                        ? "لا توجد استثناءات — اليوم نظيف"
                        : "No exceptions — the day is clean"}
                    </div>
                  ) : (
                    day.exceptions.map((e, i) => (
                      <div
                        key={`${e.code}-${i}`}
                        className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                          e.severity === "error"
                            ? "border-red-200 bg-red-50 text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
                            : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>
                          <span className="font-mono text-[10px] opacity-70 me-1.5">
                            {e.code}
                          </span>
                          {e.message}
                        </span>
                      </div>
                    ))
                  )}

                  <div className="flex items-center justify-between gap-3 pt-2 border-t">
                    <p className="text-[11px] text-muted-foreground">
                      {ar
                        ? "الإغلاق يرحّل ليلة جديدة لكل حساب مفتوح ويزيد يوم العمل يوماً واحداً."
                        : "Closing posts the next night to every open folio and moves the business date one day forward."}
                    </p>
                    <PermissionGate
                      anyPermission={[["front_office", "close_day"]]}
                    >
                      <Button
                        onClick={() => void closeDay()}
                        disabled={closing || !canCloseDay}
                        className="gap-2 shrink-0"
                      >
                        {closing ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <CalendarClock className="w-4 h-4" />
                        )}
                        {ar ? "إغلاق اليوم" : "Close the day"}
                      </Button>
                    </PermissionGate>
                  </div>
                </CardContent>
              </Card>

              {lastClose && (
                <Card className="border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <CardContent className="py-3 text-xs space-y-1">
                    <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                      {ar
                        ? `تم إغلاق ${lastClose.closedDate} — يوم العمل الآن ${lastClose.businessDate}`
                        : `Closed ${lastClose.closedDate} — business date is now ${lastClose.businessDate}`}
                    </p>
                    <p className="text-muted-foreground">
                      {ar
                        ? `تم ترحيل ${lastClose.nightsPosted} حركة ليلة · ${lastClose.exceptions.length} استثناء مسجّل`
                        : `${lastClose.nightsPosted} night charge(s) posted · ${lastClose.exceptions.length} exception(s) recorded`}
                    </p>
                  </CardContent>
                </Card>
              )}
            </>
          ) : null}
        </TabsContent>

        {/* ── Rates ───────────────────────────────────────────────────────── */}
        <TabsContent value="rates" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {ar ? "خطط الأسعار" : "Rate plans"}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar
                    ? "سعر الليلة، سعر نوع الغرفة، ومواسم الزيادة"
                    : "Nightly rate, per-room-type price, and season multipliers"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {plansLoading ? (
                  <FormSkeleton fields={3} />
                ) : plans.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">
                    {ar ? "لا توجد خطط أسعار بعد" : "No rate plans yet"}
                  </p>
                ) : (
                  plans.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-lg border p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-sm">
                            {ar && p.nameAr ? p.nameAr : p.nameEn}{" "}
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {p.code}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {p.pricingMode} · {money(p.baseAmount, p.currency)}{" "}
                            · {ar ? "ضريبة" : "tax"} {p.taxPercent}%
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void runPreview(p.id)}
                        >
                          {ar ? "معاينة" : "Preview"}
                        </Button>
                      </div>
                      {p.prices.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {p.prices.map((pr) => (
                            <Badge
                              key={pr.roomType}
                              variant="secondary"
                              className="text-[10px]"
                            >
                              {pr.roomType}: {money(pr.amount, p.currency)}
                            </Badge>
                          ))}
                        </div>
                      )}
                      {p.seasons.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {p.seasons.map((s) => (
                            <Badge
                              key={s.name}
                              variant="outline"
                              className="text-[10px]"
                            >
                              {s.name} ×{s.multiplier} ({s.startDate} →{" "}
                              {s.endDate})
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}

                {previewPlanId && (
                  <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <Label className="text-[11px]">
                          {ar ? "من" : "Check-in"}
                        </Label>
                        <Input
                          type="date"
                          value={previewDates.checkIn}
                          onChange={(e) =>
                            setPreviewDates((d) => ({
                              ...d,
                              checkIn: e.target.value,
                            }))
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="flex-1">
                        <Label className="text-[11px]">
                          {ar ? "إلى" : "Check-out"}
                        </Label>
                        <Input
                          type="date"
                          value={previewDates.checkOut}
                          onChange={(e) =>
                            setPreviewDates((d) => ({
                              ...d,
                              checkOut: e.target.value,
                            }))
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void runPreview(previewPlanId)}
                      >
                        {ar ? "احسب" : "Price it"}
                      </Button>
                    </div>
                    {preview && (
                      <div className="text-xs space-y-1">
                        <div className="flex justify-between font-semibold">
                          <span>
                            {preview.nights} {ar ? "ليلة" : "night(s)"}
                          </span>
                          <span className="tabular-nums">
                            {money(preview.total)}
                          </span>
                        </div>
                        {preview.lines.map((l) => (
                          <div
                            key={l.date}
                            className="flex justify-between text-muted-foreground"
                          >
                            <span>
                              {l.date}
                              {l.seasonName ? ` · ${l.seasonName}` : ""}
                            </span>
                            <span className="tabular-nums">
                              {money(l.amount)}
                            </span>
                          </div>
                        ))}
                        <div className="flex justify-between text-muted-foreground pt-1 border-t">
                          <span>{ar ? "ضريبة" : "Tax"}</span>
                          <span className="tabular-nums">
                            {money(preview.tax)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Plus className="w-4 h-4" />
                  {ar ? "خطة سعر جديدة" : "New rate plan"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "الكود" : "Code"}
                    </Label>
                    <Input
                      value={planForm.code}
                      onChange={(e) =>
                        setPlanForm((f) => ({ ...f, code: e.target.value }))
                      }
                      placeholder="BAR"
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "طريقة التسعير" : "Pricing"}
                    </Label>
                    <select
                      value={planForm.pricingMode}
                      onChange={(e) =>
                        setPlanForm((f) => ({
                          ...f,
                          pricingMode: e.target.value,
                        }))
                      }
                      className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="nightly">{ar ? "ليلي" : "Nightly"}</option>
                      <option value="weekly">{ar ? "أسبوعي" : "Weekly"}</option>
                      <option value="monthly">{ar ? "شهري" : "Monthly"}</option>
                    </select>
                  </div>
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "الاسم EN" : "Name (EN)"}
                    </Label>
                    <Input
                      value={planForm.nameEn}
                      onChange={(e) =>
                        setPlanForm((f) => ({ ...f, nameEn: e.target.value }))
                      }
                      placeholder="Best Available Rate"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "الاسم AR" : "Name (AR)"}
                    </Label>
                    <Input
                      value={planForm.nameAr}
                      onChange={(e) =>
                        setPlanForm((f) => ({ ...f, nameAr: e.target.value }))
                      }
                      placeholder="أفضل سعر متاح"
                      className="h-8 text-xs"
                      dir="rtl"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "سعر الليلة" : "Rate"}
                    </Label>
                    <Input
                      type="number"
                      value={planForm.baseAmount}
                      onChange={(e) =>
                        setPlanForm((f) => ({
                          ...f,
                          baseAmount: e.target.value,
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "الضريبة %" : "Tax %"}
                    </Label>
                    <Input
                      type="number"
                      value={planForm.taxPercent}
                      onChange={(e) =>
                        setPlanForm((f) => ({
                          ...f,
                          taxPercent: e.target.value,
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "نوع الغرفة (اختياري)" : "Room type (optional)"}
                    </Label>
                    <Input
                      value={planForm.roomType}
                      onChange={(e) =>
                        setPlanForm((f) => ({ ...f, roomType: e.target.value }))
                      }
                      placeholder="Suite"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px]">
                      {ar ? "سعرها" : "Its rate"}
                    </Label>
                    <Input
                      type="number"
                      value={planForm.roomTypeAmount}
                      onChange={(e) =>
                        setPlanForm((f) => ({
                          ...f,
                          roomTypeAmount: e.target.value,
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <Label className="text-[11px]">
                      {ar ? "موسم (اختياري)" : "Season (optional)"}
                    </Label>
                    <div className="grid grid-cols-4 gap-2 mt-1">
                      <Input
                        value={planForm.seasonName}
                        onChange={(e) =>
                          setPlanForm((f) => ({
                            ...f,
                            seasonName: e.target.value,
                          }))
                        }
                        placeholder={ar ? "الاسم" : "Name"}
                        className="h-8 text-xs"
                      />
                      <Input
                        type="date"
                        value={planForm.seasonStart}
                        onChange={(e) =>
                          setPlanForm((f) => ({
                            ...f,
                            seasonStart: e.target.value,
                          }))
                        }
                        className="h-8 text-xs"
                      />
                      <Input
                        type="date"
                        value={planForm.seasonEnd}
                        onChange={(e) =>
                          setPlanForm((f) => ({
                            ...f,
                            seasonEnd: e.target.value,
                          }))
                        }
                        className="h-8 text-xs"
                      />
                      <Input
                        type="number"
                        step="0.1"
                        value={planForm.seasonMultiplier}
                        onChange={(e) =>
                          setPlanForm((f) => ({
                            ...f,
                            seasonMultiplier: e.target.value,
                          }))
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
                <PermissionGate anyPermission={[["front_office", "edit"]]}>
                  <Button
                    className="w-full gap-2"
                    onClick={() => void createPlan()}
                    disabled={
                      savingPlan ||
                      !canEdit ||
                      !planForm.code ||
                      !planForm.nameEn
                    }
                  >
                    {savingPlan ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    {ar ? "إنشاء الخطة" : "Create rate plan"}
                  </Button>
                </PermissionGate>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ── Folios ──────────────────────────────────────────────────────── */}
        <TabsContent value="folios" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-1">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {ar ? "الحسابات المفتوحة" : "Open folios"}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar ? "حساب لكل إقامة" : "One account per stay"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {foliosLoading ? (
                  <FormSkeleton fields={3} />
                ) : folios.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    {ar ? "لا توجد حسابات مفتوحة" : "No open folios"}
                  </p>
                ) : (
                  folios.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => void openFolio(f.id)}
                      className={`w-full text-start rounded-lg border p-2.5 transition-colors hover:bg-muted/50 ${
                        folio?.id === f.id ? "border-primary bg-primary/5" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          #{f.id} · {f.guestName}
                        </span>
                        <span className="text-xs tabular-nums">
                          {money(f.balance, "EGP")}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        {f.roomType || "—"} · {f.checkInDate} → {f.checkOutDate}
                      </div>
                    </button>
                  ))
                )}

                <div className="pt-3 mt-2 border-t space-y-2">
                  <p className="text-xs font-semibold">
                    {ar ? "فتح حساب جديد" : "Open a folio"}
                  </p>
                  <Input
                    value={newFolio.guestName}
                    onChange={(e) =>
                      setNewFolio((f) => ({ ...f, guestName: e.target.value }))
                    }
                    placeholder={ar ? "اسم المقيم" : "Guest name"}
                    className="h-8 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={newFolio.roomType}
                      onChange={(e) =>
                        setNewFolio((f) => ({ ...f, roomType: e.target.value }))
                      }
                      placeholder={ar ? "نوع الغرفة" : "Room type"}
                      className="h-8 text-xs"
                    />
                    <select
                      value={newFolio.ratePlanId}
                      onChange={(e) =>
                        setNewFolio((f) => ({
                          ...f,
                          ratePlanId: e.target.value,
                        }))
                      }
                      className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                    >
                      <option value="">
                        {ar ? "بدون سعر" : "No rate plan"}
                      </option>
                      {activePlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {money(p.baseAmount, p.currency)}
                        </option>
                      ))}
                    </select>
                    <Input
                      type="date"
                      value={newFolio.checkInDate}
                      onChange={(e) =>
                        setNewFolio((f) => ({
                          ...f,
                          checkInDate: e.target.value,
                        }))
                      }
                      className="h-8 text-xs"
                    />
                    <Input
                      type="date"
                      value={newFolio.checkOutDate}
                      onChange={(e) =>
                        setNewFolio((f) => ({
                          ...f,
                          checkOutDate: e.target.value,
                        }))
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <PermissionGate anyPermission={[["front_office", "edit"]]}>
                    <Button
                      size="sm"
                      className="w-full gap-2"
                      onClick={() => void createFolio()}
                      disabled={busy || !canEdit || !newFolio.guestName.trim()}
                    >
                      <Plus className="w-4 h-4" />
                      {ar
                        ? "فتح الحساب وترحيل السعر"
                        : "Open folio & post rate"}
                    </Button>
                  </PermissionGate>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  {folio
                    ? `${ar ? "حساب" : "Folio"} #${folio.id} · ${folio.guestName}`
                    : ar
                      ? "اختر حساباً"
                      : "Select a folio"}
                </CardTitle>
                {folio && (
                  <CardDescription className="text-xs">
                    {folio.roomType || "—"} · {folio.checkInDate} →{" "}
                    {folio.checkOutDate} ·{" "}
                    <Badge variant="outline" className="text-[10px]">
                      {folio.status}
                    </Badge>
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent>
                {!folio ? (
                  <p className="text-sm text-muted-foreground py-10 text-center">
                    {ar
                      ? "اختر حساباً من القائمة لعرض حركاته ورصيده."
                      : "Pick a folio on the left to see its ledger and balance."}
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                      {[
                        {
                          l: ar ? "مدين" : "Charges",
                          v: folio.summary.charges,
                        },
                        {
                          l: ar ? "مدفوع" : "Payments",
                          v: folio.summary.payments,
                        },
                        {
                          l: ar ? "تسويات" : "Adjustments",
                          v: folio.summary.adjustments,
                        },
                        {
                          l: ar ? "الرصيد" : "Balance",
                          v: folio.summary.balance,
                        },
                      ].map((s) => (
                        <div
                          key={s.l}
                          className={`rounded-lg border p-2.5 ${
                            s.l === (ar ? "الرصيد" : "Balance")
                              ? "border-primary/40 bg-primary/5 font-semibold"
                              : ""
                          }`}
                        >
                          <div className="text-[10px] text-muted-foreground">
                            {s.l}
                          </div>
                          <div className="tabular-nums mt-0.5">
                            {money(s.v)}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="overflow-x-auto rounded-lg border">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50">
                          <tr className="text-start">
                            <th className="p-2 text-start">#</th>
                            <th className="p-2 text-start">
                              {ar ? "اليوم" : "Business date"}
                            </th>
                            <th className="p-2 text-start">
                              {ar ? "النوع" : "Kind"}
                            </th>
                            <th className="p-2 text-start">
                              {ar ? "البيان" : "Description"}
                            </th>
                            <th className="p-2 text-end">
                              {ar ? "المبلغ" : "Amount"}
                            </th>
                            <th className="p-2 text-end">
                              {ar ? "الرصيد" : "Balance"}
                            </th>
                            <th className="p-2" />
                          </tr>
                        </thead>
                        <tbody>
                          {folio.postings.map((p) => (
                            <tr
                              key={p.id}
                              className={`border-t ${p.voided ? "opacity-40 line-through" : ""}`}
                            >
                              <td className="p-2 font-mono text-[10px]">
                                {p.id}
                              </td>
                              <td className="p-2 tabular-nums">
                                {p.businessDate}
                              </td>
                              <td className="p-2">
                                <Badge
                                  variant="outline"
                                  className="text-[10px]"
                                >
                                  {p.kind}
                                </Badge>
                              </td>
                              <td className="p-2">
                                {p.description || p.code}
                                {p.method ? ` · ${p.method}` : ""}
                              </td>
                              <td className="p-2 text-end tabular-nums">
                                {money(p.amount)}
                              </td>
                              <td className="p-2 text-end tabular-nums">
                                {money(p.runningBalance)}
                              </td>
                              <td className="p-2 text-end">
                                {!p.voided && folio.status === "open" && (
                                  <button
                                    type="button"
                                    className="text-[10px] text-destructive underline"
                                    onClick={() => void voidPosting(p.id)}
                                    disabled={busy}
                                  >
                                    {ar ? "إلغاء" : "void"}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                          {folio.postings.length === 0 && (
                            <tr>
                              <td
                                colSpan={7}
                                className="p-6 text-center text-muted-foreground"
                              >
                                {ar ? "لا توجد حركات بعد" : "No postings yet"}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="rounded-lg border p-3 space-y-2">
                      <p className="text-xs font-semibold">
                        {ar ? "ترحيل حركة" : "Post to the folio"}
                      </p>
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                        <select
                          value={posting.kind}
                          onChange={(e) =>
                            setPosting((p) => ({ ...p, kind: e.target.value }))
                          }
                          className="h-8 rounded-md border bg-background px-2 text-xs"
                        >
                          <option value="charge">
                            {ar ? "مصروف" : "Charge"}
                          </option>
                          <option value="payment">
                            {ar ? "دفعة" : "Payment"}
                          </option>
                          <option value="adjustment">
                            {ar ? "تسوية" : "Adjustment"}
                          </option>
                        </select>
                        <Input
                          value={posting.code}
                          onChange={(e) =>
                            setPosting((p) => ({ ...p, code: e.target.value }))
                          }
                          placeholder={ar ? "الكود" : "Code"}
                          className="h-8 text-xs font-mono"
                        />
                        <Input
                          value={posting.description}
                          onChange={(e) =>
                            setPosting((p) => ({
                              ...p,
                              description: e.target.value,
                            }))
                          }
                          placeholder={ar ? "البيان" : "Description"}
                          className="h-8 text-xs"
                        />
                        <Input
                          type="number"
                          value={posting.amount}
                          onChange={(e) =>
                            setPosting((p) => ({
                              ...p,
                              amount: e.target.value,
                            }))
                          }
                          placeholder={ar ? "المبلغ" : "Amount"}
                          className="h-8 text-xs"
                        />
                        {posting.kind === "payment" ? (
                          <select
                            value={posting.method}
                            onChange={(e) =>
                              setPosting((p) => ({
                                ...p,
                                method: e.target.value,
                              }))
                            }
                            className="h-8 rounded-md border bg-background px-2 text-xs"
                          >
                            <option value="cash">{ar ? "نقدي" : "Cash"}</option>
                            <option value="card">
                              {ar ? "بطاقة" : "Card"}
                            </option>
                            <option value="transfer">
                              {ar ? "تحويل" : "Transfer"}
                            </option>
                            <option value="ota">OTA</option>
                          </select>
                        ) : (
                          <div />
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 justify-end">
                        <PermissionGate
                          anyPermission={[["front_office", "edit"]]}
                        >
                          <Button
                            size="sm"
                            onClick={() => void postToFolio()}
                            disabled={busy || !canEdit || !posting.amount}
                            className="gap-2"
                          >
                            <Plus className="w-4 h-4" />
                            {ar ? "ترحيل" : "Post"}
                          </Button>
                        </PermissionGate>
                        <PermissionGate
                          anyPermission={[["front_office", "edit"]]}
                        >
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void closeFolio()}
                            disabled={
                              busy || !canEdit || folio.summary.balance !== 0
                            }
                          >
                            {ar ? "إغلاق الحساب" : "Close folio"}
                          </Button>
                        </PermissionGate>
                      </div>
                      {folio.summary.balance !== 0 && (
                        <p className="text-[11px] text-muted-foreground">
                          {ar
                            ? "لا يمكن إغلاق الحساب إلا برصيد صفر — سجّل الدفعة أو التسوية أولاً."
                            : "A folio can only be closed at a zero balance — post the payment or adjustment first."}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
