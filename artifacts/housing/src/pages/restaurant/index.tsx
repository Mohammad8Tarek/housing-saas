/**
 * Restaurant · the POS board.
 *
 * One outlet at a time: its tables on the left (free, occupied, cleaning) and
 * the checks that are still open on the right. A free table opens a check in
 * one click; an occupied one opens the check it is holding. Nothing here edits
 * a menu or a price - that is the menu screen, because a price change must not
 * be one mis-click away from a live bill.
 */
import { pageName } from "@/config/page-names";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Plus, RefreshCw, UtensilsCrossed } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { CsvTransfer } from "@/components/shared/csv-transfer";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import {
  CHECK_STATUS_LABELS,
  TABLE_STATUS_LABELS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type CheckRow,
  type DiningTable,
  type Outlet,
} from "./shared";

import { showApiError } from "@/lib/api-error";
export default function RestaurantBoardPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();

  const [outletId, setOutletId] = useState<string>("");
  const [openDialog, setOpenDialog] = useState(false);
  const [guests, setGuests] = useState("2");
  const [tableId, setTableId] = useState<string>("");
  const [waiter, setWaiter] = useState("");

  const outlets = useQuery({
    queryKey: ["/api/restaurant/outlets", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Outlet[] }>(
        "/api/restaurant/outlets",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });

  const outletRows = outlets.data?.data ?? [];
  const activeOutlet = outletId || String(outletRows[0]?.id ?? "");

  const tables = useQuery({
    queryKey: ["/api/restaurant/tables", propertyId, activeOutlet],
    queryFn: () =>
      apiGet<{ success: boolean; data: DiningTable[] }>(
        `/api/restaurant/tables?outletId=${activeOutlet}`,
        propertyId,
      ),
    enabled: !!propertyId && !!activeOutlet,
    staleTime: 15_000,
    retry: false,
  });

  // The board is the open checks by default; a settled or voided check is a
  // record too, and the API already filters by status.
  const [checkStatus, setCheckStatus] = useState<string>("open");
  const checks = useQuery({
    queryKey: ["/api/restaurant/checks", propertyId, activeOutlet, checkStatus],
    queryFn: () =>
      apiGet<{ success: boolean; data: CheckRow[] }>(
        `/api/restaurant/checks?status=${checkStatus}&outletId=${activeOutlet}`,
        propertyId,
      ),
    enabled: !!propertyId && !!activeOutlet,
    staleTime: 10_000,
    retry: false,
  });

  const summary = useQuery({
    queryKey: ["/api/restaurant/summary", propertyId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          checks: {
            open: number;
            openValue: number;
            settledToday: number;
            coversToday: number;
          };
          tables: { total: number; free: number; occupied: number };
          outlets: { total: number };
        };
      }>("/api/restaurant/summary", propertyId),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const openCheck = useMutation({
    mutationFn: () =>
      apiSend<{ success: boolean; data: { id: number } }>(
        "/api/restaurant/checks",
        "POST",
        {
          outletId: Number(activeOutlet),
          tableId: tableId ? Number(tableId) : null,
          guests: Number(guests || 1),
          waiterName: waiter.trim(),
        },
        propertyId,
      ),
    onSuccess: (result) => {
      toast.success(ar ? "تم فتح الفاتورة" : "Check opened");
      setOpenDialog(false);
      setTableId("");
      setGuests("2");
      setWaiter("");
      queryClient.invalidateQueries({ queryKey: ["/api/restaurant"] });
      if (result?.data?.id)
        navigate(
          `/${propertySlug || "all"}/restaurant/check/${result.data.id}`,
        );
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الفتح" : "Could not open the check"),
  });

  const tableRows = tables.data?.data ?? [];
  const checkRows = checks.data?.data ?? [];
  const s = summary.data?.data;

  const checkByTable = useMemo(() => {
    const map = new Map<number, CheckRow>();
    for (const c of checkRows) if (c.tableId) map.set(c.tableId, c);
    return map;
  }, [checkRows]);

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "المطعم ونقاط البيع" : "Restaurant & POS"}
        title={pageName("posBoard", ar)}
        subtitle={
          ar
            ? "التربيزات والفواتير المفتوحة على المنفذ المختار، من الفتح إلى الحساب."
            : "Tables and open checks for the selected outlet, from opening to settling."
        }
        actions={
          <>
            <Link href={`/${propertySlug || "all"}/restaurant/menu`}>
              <Button variant="outline" size="sm">
                <UtensilsCrossed className="h-4 w-4 me-2" />
                {ar ? "القوائم والأسعار" : "Menu"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                queryClient.invalidateQueries({ queryKey: ["/api/restaurant"] })
              }
            >
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            <div className="flex items-center gap-1 rounded-md border border-border p-0.5">
              {[
                { key: "open", ar: "مفتوحة", en: "Open" },
                { key: "settled", ar: "مغلقة", en: "Settled" },
                { key: "void", ar: "ملغاة", en: "Void" },
                { key: "all", ar: "الكل", en: "All" },
              ].map((option) => (
                <Button
                  key={option.key}
                  size="sm"
                  variant={checkStatus === option.key ? "secondary" : "ghost"}
                  className="h-7 px-2 text-xs"
                  onClick={() => setCheckStatus(option.key)}
                >
                  {ar ? option.ar : option.en}
                </Button>
              ))}
            </div>
            <CsvTransfer
              ar={ar}
              propertyId={propertyId ?? null}
              module="restaurant"
              exportPath="/api/restaurant/checks/export.csv"
              exportFileName="restaurant-checks"
            />
            {can("restaurant", "create") && (
              <Button size="sm" onClick={() => setOpenDialog(true)}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "فاتورة جديدة" : "New check"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label={ar ? "فواتير مفتوحة" : "Open checks"}
          value={String(s?.checks.open ?? 0)}
          tone="gold"
          hint={money(s?.checks.openValue ?? 0)}
        />
        <KpiCard
          label={ar ? "محصّل اليوم" : "Settled today"}
          value={money(s?.checks.settledToday ?? 0)}
        />
        <KpiCard
          label={ar ? "تربيزات فارغة" : "Free tables"}
          value={`${s?.tables.free ?? 0}/${s?.tables.total ?? 0}`}
        />
        <KpiCard
          label={ar ? "أغطية اليوم" : "Covers today"}
          value={String(s?.checks.coversToday ?? 0)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {outletRows.map((outlet) => (
          <Button
            key={outlet.id}
            variant={String(outlet.id) === activeOutlet ? "default" : "outline"}
            size="sm"
            onClick={() => setOutletId(String(outlet.id))}
          >
            {ar ? outlet.nameAr : outlet.nameEn}
          </Button>
        ))}
        {outletRows.length === 0 && !outlets.isLoading && (
          <span className="text-[12.5px] text-muted-foreground">
            {ar
              ? "لا توجد منافذ بعد — أضف منفذاً من صفحة القوائم."
              : "No outlets yet - add one from the menu screen."}
          </span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-[14px] font-semibold">
            {ar ? "التربيزات" : "Tables"}
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {tableRows.map((table) => {
              const check = checkByTable.get(table.id);
              return (
                <button
                  key={table.id}
                  type="button"
                  onClick={() => {
                    if (check) {
                      navigate(
                        `/${propertySlug || "all"}/restaurant/check/${check.id}`,
                      );
                      return;
                    }
                    if (!can("restaurant", "create")) return;
                    setTableId(String(table.id));
                    setOpenDialog(true);
                  }}
                  className={`rounded-lg border p-3 text-start transition-colors ${
                    table.status === "free"
                      ? "border-border bg-background hover:border-primary/40"
                      : table.status === "occupied"
                        ? "border-status-low-text/30 bg-status-low-bg"
                        : "border-border bg-muted"
                  }`}
                >
                  <div className="text-[13px] font-semibold">{table.code}</div>
                  <div className="text-xs text-muted-foreground">
                    {table.seats} {ar ? "كرسي" : "seats"}
                  </div>
                  <div className="mt-1 text-xs">
                    {
                      (TABLE_STATUS_LABELS[table.status] ??
                        TABLE_STATUS_LABELS.free)[ar ? "ar" : "en"]
                    }
                  </div>
                  {check && (
                    <div className="mt-1 text-xs font-medium tabular-nums">
                      {money(check.total)}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          {tableRows.length === 0 && (
            <p className="text-[12.5px] text-muted-foreground">
              {ar
                ? "لا توجد تربيزات لهذا المنفذ."
                : "No tables in this outlet yet."}
            </p>
          )}
        </div>

        <div className="lg:col-span-3">
          <TableShell
            loading={checks.isLoading}
            isEmpty={checkRows.length === 0}
            skeletonRows={4}
            empty={
              <EmptyState
                title={
                  checkStatus === "open"
                    ? ar
                      ? "لا فواتير مفتوحة"
                      : "No open checks"
                    : checkStatus === "settled"
                      ? ar
                        ? "لا فواتير مغلقة"
                        : "No settled checks"
                      : checkStatus === "void"
                        ? ar
                          ? "لا فواتير ملغاة"
                          : "No voided checks"
                        : ar
                          ? "لا فواتير"
                          : "No checks"
                }
                description={
                  checkStatus === "open"
                    ? ar
                      ? "افتح فاتورة من تربيزة أو من الزر بالأعلى."
                      : "Open a check from a table, or from the button above."
                    : ar
                      ? "غيّر التصفية أعلاه لعرض الفواتير المفتوحة."
                      : "Change the filter above to see the open checks."
                }
              />
            }
          >
            <table className="w-full text-[13px]">
              <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="p-3 text-start w-28">
                    {ar ? "الفاتورة" : "Check"}
                  </th>
                  <th className="p-3 text-start w-24">
                    {ar ? "التربيزة" : "Table"}
                  </th>
                  <th className="p-3 text-start w-20">
                    {ar ? "أصناف" : "Lines"}
                  </th>
                  <th className="p-3 text-start w-24">
                    {ar ? "أغطية" : "Covers"}
                  </th>
                  <th className="p-3 text-start w-28">
                    {ar ? "الإجمالي" : "Total"}
                  </th>
                  <th className="p-3 text-start w-28">
                    {ar ? "الحالة" : "Status"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {checkRows.map((check) => (
                  <tr
                    key={check.id}
                    className="border-t border-border hover:bg-muted/40"
                  >
                    <td className="p-3 font-mono text-[12px]">
                      <Link
                        href={`/${propertySlug || "all"}/restaurant/check/${check.id}`}
                        className="text-primary hover:underline"
                      >
                        {check.checkNumber ?? `#${check.id}`}
                      </Link>
                    </td>
                    <td className="p-3">{check.tableCode ?? "—"}</td>
                    <td className="p-3 tabular-nums">{check.lines}</td>
                    <td className="p-3 tabular-nums">{check.guests}</td>
                    <td className="p-3 tabular-nums font-medium">
                      {money(check.total)}
                    </td>
                    <td className="p-3">
                      <StatusChip
                        status="pending"
                        label={
                          (CHECK_STATUS_LABELS[check.status] ??
                            CHECK_STATUS_LABELS.open)[ar ? "ar" : "en"]
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </div>
      </div>

      <Dialog open={openDialog} onOpenChange={setOpenDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{ar ? "فاتورة جديدة" : "New check"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "افتح الفاتورة ثم أضف الأصناف من صفحتها."
                : "Open the check, then add items on its page."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{ar ? "عدد الأغطية" : "Covers"}</Label>
              <Input
                type="number"
                value={guests}
                onChange={(e) => setGuests(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الويتر" : "Waiter"}</Label>
              <Input
                value={waiter}
                onChange={(e) => setWaiter(e.target.value)}
                autoComplete="off"
                placeholder={ar ? "اسم الويتر (اختياري)" : "Waiter (optional)"}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpenDialog(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => openCheck.mutate()}
              disabled={openCheck.isPending || !activeOutlet}
            >
              {ar ? "فتح" : "Open"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
