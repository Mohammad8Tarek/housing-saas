import { pageName } from "@/config/page-names";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PermissionGate } from "@/components/ui/permission-gate";
import { TableSkeleton } from "@/components/ui/page-states";
import { usePermission } from "@/hooks/use-permission";
import { toast } from "sonner";
import {
  Calculator,
  Coins,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { LOOKUP_CATEGORIES, useLookupValues } from "@/hooks/use-lookup-values";
import {
  NoPropertyCard,
  ScreenHeader,
  isoInDays,
  money,
  refusalText,
  todayIso,
  useFrontOffice,
} from "./shared";
import type { RatePlan } from "./shared";
import { formatDate } from "@/lib/date-utils";

import { showApiError } from "@/lib/api-error";
import { CsvTransfer } from "@/components/shared/csv-transfer";
/**
 * Rates & Packages — the Opera rate screen.
 *
 * A search panel and the rate plan grid on top; the selected plan opens below
 * with its Prices, Seasons and "price a stay" tabs. Creating a plan is a dialog,
 * the way Opera opens Rate Details rather than parking a form on the page.
 */

type Preview = {
  nights: number;
  subtotal: number;
  tax: number;
  total: number;
  lines: Array<{ date: string; amount: number; seasonName: string | null }>;
};

export default function Rates() {
  const { ar, propertyId, api } = useFrontOffice();
  const { can } = usePermission();
  const canEdit = can("front_office", "manage_rates");

  const [plans, setPlans] = useState<RatePlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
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

  // The price being typed for one room type of the selected plan.
  const [priceForm, setPriceForm] = useState({ roomType: "", amount: "" });
  const [savingPrice, setSavingPrice] = useState(false);
  const roomTypes = useLookupValues(
    propertyId ?? undefined,
    LOOKUP_CATEGORIES.ROOM_TYPE,
  );

  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDates, setPreviewDates] = useState({
    checkIn: todayIso(),
    checkOut: isoInDays(1),
  });

  // A refused load is not an empty list of rate plans: say so.
  const [plansError, setPlansError] = useState(false);

  const loadPlans = useCallback(async () => {
    if (!propertyId) return;
    setLoading(true);
    setPlansError(false);
    try {
      const res = await api("/api/front-office/rate-plans");
      if (!res.ok) throw new Error("Failed to load rate plans");
      const data = await res.json();
      setPlans(data.ratePlans ?? []);
    } catch {
      setPlans([]);
      setPlansError(true);
    } finally {
      setLoading(false);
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
      setNewOpen(false);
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
      showApiError(err, "Failed to create the rate plan");
    } finally {
      setSavingPlan(false);
    }
  };

  /** Add or change one room type's price, or take it off the plan. */
  const changePrice = async (roomType: string, amount: number | null) => {
    if (!selected) return;
    setSavingPrice(true);
    try {
      const path = `/api/front-office/rate-plans/${selected.id}/prices`;
      const res =
        amount === null
          ? await api(`${path}/${encodeURIComponent(roomType)}`, {
              method: "DELETE",
            })
          : await api(path, {
              method: "PUT",
              body: JSON.stringify({ prices: [{ roomType, amount }] }),
            });
      if (!res.ok)
        throw new Error(
          refusalText(
            await res.json().catch(() => null),
            ar,
            ar ? "تعذر حفظ السعر" : "Could not save the price",
          ),
        );
      toast.success(
        amount === null
          ? ar
            ? "تم حذف السعر، ويُستخدم السعر الأساسي"
            : "Price removed; the base rate applies"
          : ar
            ? "تم حفظ السعر"
            : "Price saved",
      );
      setPriceForm({ roomType: "", amount: "" });
      await loadPlans();
    } catch (err: any) {
      toast.error(err?.message);
    } finally {
      setSavingPrice(false);
    }
  };

  const runPreview = async (planId: number) => {
    setSelectedId(planId);
    setPreviewLoading(true);
    setPreview(null);
    try {
      const res = await api(
        `/api/front-office/rate-plans/${planId}/preview?checkIn=${previewDates.checkIn}&checkOut=${previewDates.checkOut}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to price the stay");
      setPreview(data);
    } catch (err: any) {
      showApiError(err, "Failed to price the stay");
    } finally {
      setPreviewLoading(false);
    }
  };

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return plans;
    return plans.filter(
      (p) =>
        p.code.toLowerCase().includes(needle) ||
        p.nameEn.toLowerCase().includes(needle) ||
        (p.nameAr || "").toLowerCase().includes(needle),
    );
  }, [plans, query]);

  const selected = useMemo(
    () => plans.find((p) => p.id === selectedId) ?? null,
    [plans, selectedId],
  );

  if (!propertyId) return <NoPropertyCard ar={ar} />;

  return (
    <div className="p-4 md:p-6 space-y-4" dir={ar ? "rtl" : "ltr"}>
      <ScreenHeader
        icon={<Coins className="w-6 h-6 text-primary" />}
        eyebrow={ar ? "المكتب الأمامي › الأسعار" : "Front Office › Rates"}
        title={pageName("rates", ar)}
        description={
          ar
            ? "خطط الأسعار، سعر كل نوع غرفة، مواسم الزيادة، ومعاينة سعر إقامة."
            : "Rate plans, per-room-type prices, season multipliers, and a stay quote."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => void loadPlans()}
              disabled={loading}
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            <CsvTransfer
              ar={ar}
              propertyId={propertyId}
              module="front_office"
              importAction="manage_rates"
              exportPath="/api/front-office/rate-plans/export.csv"
              exportFileName="rate-plans"
              templatePath="/api/front-office/rate-plans/import-template.csv"
              templateFileName="rate-plans-template.csv"
              importPath="/api/front-office/rate-plans/import"
              entityAr="خطط الأسعار"
              entityEn="rate plans"
              onImported={() => void loadPlans()}
            />
            <PermissionGate anyPermission={[["front_office", "manage_rates"]]}>
              <Button
                size="sm"
                className="gap-2"
                onClick={() => setNewOpen(true)}
                disabled={!canEdit}
              >
                <Plus className="w-4 h-4" />
                {ar ? "خطة سعر جديدة" : "New rate plan"}
              </Button>
            </PermissionGate>
          </>
        }
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {ar ? "بحث خطط الأسعار" : "Rate plan search"}
          </CardTitle>
          <CardDescription className="text-xs">
            {ar ? "بالكود أو الاسم" : "By rate code or name"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[220px]">
              <Label className="text-xs">{ar ? "بحث" : "Search"}</Label>
              <div className="relative mt-1">
                <Search className="w-3.5 h-3.5 absolute top-2.5 start-2 text-muted-foreground" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="BAR"
                  className="h-8 text-xs ps-7"
                />
              </div>
            </div>
            <Badge variant="secondary" className="mb-1.5 text-xs">
              {visible.length} {ar ? "خطة" : "plan(s)"}
            </Badge>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            {ar ? "خطط الأسعار" : "Rate plans"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <TableSkeleton rows={5} columns={6} />
          ) : plansError ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
              {ar
                ? "تعذّر تحميل خطط الأسعار. القائمة الفارغة ليست قراءة."
                : "Could not load the rate plans. An empty list here is not a reading."}
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadPlans()}
              >
                {ar ? "إعادة المحاولة" : "Try again"}
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">
                    {ar ? "الكود" : "Code"}
                  </TableHead>
                  <TableHead>{ar ? "الاسم" : "Name"}</TableHead>
                  <TableHead>{ar ? "التسعير" : "Pricing"}</TableHead>
                  <TableHead className="text-end">
                    {ar ? "سعر الليلة" : "Base"}
                  </TableHead>
                  <TableHead className="text-end">
                    {ar ? "الضريبة" : "Tax"}
                  </TableHead>
                  <TableHead className="text-center">
                    {ar ? "أنواع الغرف" : "Room types"}
                  </TableHead>
                  <TableHead className="text-center">
                    {ar ? "المواسم" : "Seasons"}
                  </TableHead>
                  <TableHead className="text-end">
                    {ar ? "معاينة" : "Quote"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      {ar ? "لا توجد خطط أسعار" : "No rate plans"}
                    </TableCell>
                  </TableRow>
                ) : (
                  visible.map((p) => (
                    <TableRow
                      key={p.id}
                      onClick={() => setSelectedId(p.id)}
                      className={`cursor-pointer ${
                        selectedId === p.id ? "bg-primary/5" : ""
                      }`}
                    >
                      <TableCell className="font-mono text-xs">
                        {p.code}
                      </TableCell>
                      <TableCell className="font-medium">
                        {ar && p.nameAr ? p.nameAr : p.nameEn}
                        {!p.isActive && (
                          <Badge variant="outline" className="text-xs ms-2">
                            {ar ? "موقوفة" : "inactive"}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{p.pricingMode}</TableCell>
                      <TableCell className="text-end tabular-nums">
                        {money(p.baseAmount, p.currency)}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {p.taxPercent}%
                      </TableCell>
                      <TableCell className="text-center tabular-nums">
                        {p.prices.length}
                      </TableCell>
                      <TableCell className="text-center tabular-nums">
                        {p.seasons.length}
                      </TableCell>
                      <TableCell className="text-end">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            void runPreview(p.id);
                          }}
                        >
                          {ar ? "احسب" : "Price"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {selected
              ? `${selected.code} · ${ar && selected.nameAr ? selected.nameAr : selected.nameEn}`
              : ar
                ? "تفاصيل الخطة"
                : "Rate plan detail"}
          </CardTitle>
          <CardDescription className="text-xs">
            {selected
              ? `${selected.pricingMode} · ${money(selected.baseAmount, selected.currency)} · ${ar ? "ضريبة" : "tax"} ${selected.taxPercent}%`
              : ar
                ? "اختر خطة من الشبكة أعلاه."
                : "Pick a plan in the grid above."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!selected ? (
            <p className="text-sm text-muted-foreground py-8 text-center">
              {ar
                ? "اختر خطة سعر لعرض أسعار أنواع الغرف والمواسم."
                : "Select a rate plan to see its room-type prices and seasons."}
            </p>
          ) : (
            <Tabs defaultValue="prices" className="w-full">
              <TabsList>
                <TabsTrigger value="prices">
                  {ar ? "أسعار أنواع الغرف" : "Prices"} (
                  {selected.prices.length})
                </TabsTrigger>
                <TabsTrigger value="seasons">
                  {ar ? "المواسم" : "Seasons"} ({selected.seasons.length})
                </TabsTrigger>
                <TabsTrigger value="quote">
                  {ar ? "تسعير إقامة" : "Price a stay"}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="prices">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{ar ? "نوع الغرفة" : "Room type"}</TableHead>
                      <TableHead className="text-end">
                        {ar ? "السعر" : "Rate"}
                      </TableHead>
                      {canEdit && <TableHead className="w-40" />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.prices.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={canEdit ? 3 : 2}
                          className="py-6 text-center text-sm text-muted-foreground"
                        >
                          {ar
                            ? "لا أسعار خاصة بنوع غرفة — السعر الأساسي يُستخدم"
                            : "No room-type prices — the base rate applies"}
                        </TableCell>
                      </TableRow>
                    ) : (
                      selected.prices.map((pr) => (
                        <TableRow key={pr.roomType}>
                          <TableCell>{pr.roomType}</TableCell>
                          <TableCell className="text-end tabular-nums">
                            {money(pr.amount, selected.currency)}
                          </TableCell>
                          {canEdit && (
                            <TableCell className="text-end">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setPriceForm({
                                    roomType: pr.roomType,
                                    amount: String(pr.amount),
                                  })
                                }
                              >
                                {ar ? "تعديل" : "Edit"}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={
                                  ar
                                    ? `حذف سعر ${pr.roomType}`
                                    : `Remove the ${pr.roomType} price`
                                }
                                disabled={savingPrice}
                                onClick={() =>
                                  void changePrice(pr.roomType, null)
                                }
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
                {canEdit && (
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <div>
                      <Label htmlFor="price-room-type" className="text-xs">
                        {ar ? "نوع الغرفة" : "Room type"}
                      </Label>
                      <Input
                        id="price-room-type"
                        list="price-room-types"
                        value={priceForm.roomType}
                        onChange={(e) =>
                          setPriceForm((f) => ({
                            ...f,
                            roomType: e.target.value,
                          }))
                        }
                        className="h-8 text-xs mt-1"
                      />
                      <datalist id="price-room-types">
                        {(roomTypes.data ?? []).map((type) => (
                          <option key={type.id} value={type.value}>
                            {type.valueAr ?? ""}
                          </option>
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <Label htmlFor="price-amount" className="text-xs">
                        {ar ? "السعر" : "Rate"} ({selected.currency})
                      </Label>
                      <Input
                        id="price-amount"
                        type="number"
                        min="0"
                        step="0.01"
                        value={priceForm.amount}
                        onChange={(e) =>
                          setPriceForm((f) => ({
                            ...f,
                            amount: e.target.value,
                          }))
                        }
                        className="h-8 text-xs mt-1"
                      />
                    </div>
                    <Button
                      size="sm"
                      disabled={
                        savingPrice ||
                        !priceForm.roomType.trim() ||
                        !(Number(priceForm.amount) > 0)
                      }
                      onClick={() =>
                        void changePrice(
                          priceForm.roomType.trim(),
                          Number(priceForm.amount),
                        )
                      }
                    >
                      {ar ? "حفظ السعر" : "Save price"}
                    </Button>
                    <p className="basis-full text-xs text-muted-foreground">
                      {ar
                        ? "السعر الجديد يطبق على الليالي التي لم تُرحّل بعد، حتى للنزلاء الحاليين على هذه الخطة."
                        : "A new price applies to every night not posted yet, including guests already on this plan."}
                    </p>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="seasons">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{ar ? "الموسم" : "Season"}</TableHead>
                      <TableHead>{ar ? "من" : "From"}</TableHead>
                      <TableHead>{ar ? "إلى" : "To"}</TableHead>
                      <TableHead className="text-end">
                        {ar ? "المعامل" : "Multiplier"}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.seasons.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={4}
                          className="py-6 text-center text-sm text-muted-foreground"
                        >
                          {ar ? "لا مواسم" : "No seasons"}
                        </TableCell>
                      </TableRow>
                    ) : (
                      selected.seasons.map((s) => (
                        <TableRow key={s.name}>
                          <TableCell>{s.name}</TableCell>
                          <TableCell className="tabular-nums">
                            {formatDate(s.startDate)}
                          </TableCell>
                          <TableCell className="tabular-nums">
                            {formatDate(s.endDate)}
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            ×{s.multiplier}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TabsContent>

              <TabsContent value="quote">
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <Label className="text-xs">
                      {ar ? "الوصول" : "Check-in"}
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
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">
                      {ar ? "المغادرة" : "Check-out"}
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
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="gap-2"
                    onClick={() => void runPreview(selected.id)}
                    disabled={previewLoading}
                  >
                    <Calculator className="w-4 h-4" />
                    {ar ? "احسب السعر" : "Price it"}
                  </Button>
                </div>

                {preview && (
                  <div className="mt-3 rounded-lg border bg-muted/30 p-3 text-xs space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span>
                        {preview.nights} {ar ? "ليلة" : "night(s)"}
                      </span>
                      <span className="tabular-nums">
                        {money(preview.total, selected.currency)}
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
                          {money(l.amount, selected.currency)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between text-muted-foreground pt-1 border-t">
                      <span>{ar ? "ضريبة" : "Tax"}</span>
                      <span className="tabular-nums">
                        {money(preview.tax, selected.currency)}
                      </span>
                    </div>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          )}
        </CardContent>
      </Card>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{ar ? "خطة سعر جديدة" : "New rate plan"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "سعر الليلة، سعر نوع غرفة اختياري، وموسم اختياري."
                : "A nightly rate, an optional room-type price, and an optional season."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">{ar ? "الكود" : "Code"}</Label>
              <Input
                value={planForm.code}
                onChange={(e) =>
                  setPlanForm((f) => ({ ...f, code: e.target.value }))
                }
                placeholder="BAR"
                className="h-8 text-xs mt-1 font-mono"
              />
            </div>
            <div>
              <Label className="text-xs">
                {ar ? "طريقة التسعير" : "Pricing"}
              </Label>
              <select
                value={planForm.pricingMode}
                onChange={(e) =>
                  setPlanForm((f) => ({ ...f, pricingMode: e.target.value }))
                }
                className="h-8 mt-1 w-full rounded-md border bg-background px-2 text-xs"
              >
                <option value="nightly">{ar ? "ليلي" : "Nightly"}</option>
                <option value="weekly">{ar ? "أسبوعي" : "Weekly"}</option>
                <option value="monthly">{ar ? "شهري" : "Monthly"}</option>
              </select>
            </div>
            <div>
              <Label className="text-xs">{ar ? "الاسم EN" : "Name (EN)"}</Label>
              <Input
                value={planForm.nameEn}
                onChange={(e) =>
                  setPlanForm((f) => ({ ...f, nameEn: e.target.value }))
                }
                placeholder="Best Available Rate"
                className="h-8 text-xs mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{ar ? "الاسم AR" : "Name (AR)"}</Label>
              <Input
                value={planForm.nameAr}
                onChange={(e) =>
                  setPlanForm((f) => ({ ...f, nameAr: e.target.value }))
                }
                placeholder="أفضل سعر متاح"
                className="h-8 text-xs mt-1"
                dir="rtl"
              />
            </div>
            <div>
              <Label className="text-xs">{ar ? "سعر الليلة" : "Rate"}</Label>
              <Input
                type="number"
                value={planForm.baseAmount}
                onChange={(e) =>
                  setPlanForm((f) => ({ ...f, baseAmount: e.target.value }))
                }
                className="h-8 text-xs mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{ar ? "الضريبة %" : "Tax %"}</Label>
              <Input
                type="number"
                value={planForm.taxPercent}
                onChange={(e) =>
                  setPlanForm((f) => ({ ...f, taxPercent: e.target.value }))
                }
                className="h-8 text-xs mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">
                {ar ? "نوع الغرفة (اختياري)" : "Room type (optional)"}
              </Label>
              <Input
                value={planForm.roomType}
                onChange={(e) =>
                  setPlanForm((f) => ({ ...f, roomType: e.target.value }))
                }
                placeholder="Suite"
                className="h-8 text-xs mt-1"
              />
            </div>
            <div>
              <Label className="text-xs">{ar ? "سعرها" : "Its rate"}</Label>
              <Input
                type="number"
                value={planForm.roomTypeAmount}
                onChange={(e) =>
                  setPlanForm((f) => ({
                    ...f,
                    roomTypeAmount: e.target.value,
                  }))
                }
                className="h-8 text-xs mt-1"
              />
            </div>
            <div className="col-span-2">
              <Label className="text-xs">
                {ar ? "موسم (اختياري)" : "Season (optional)"}
              </Label>
              <div className="grid grid-cols-4 gap-2 mt-1">
                <Input
                  value={planForm.seasonName}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, seasonName: e.target.value }))
                  }
                  placeholder={ar ? "الاسم" : "Name"}
                  className="h-8 text-xs"
                />
                <Input
                  type="date"
                  value={planForm.seasonStart}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, seasonStart: e.target.value }))
                  }
                  className="h-8 text-xs"
                />
                <Input
                  type="date"
                  value={planForm.seasonEnd}
                  onChange={(e) =>
                    setPlanForm((f) => ({ ...f, seasonEnd: e.target.value }))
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
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setNewOpen(false)}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <PermissionGate anyPermission={[["front_office", "manage_rates"]]}>
              <Button
                size="sm"
                className="gap-2"
                onClick={() => void createPlan()}
                disabled={
                  savingPlan || !canEdit || !planForm.code || !planForm.nameEn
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
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
