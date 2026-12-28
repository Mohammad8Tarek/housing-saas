/**
 * Inventory · Store overview.
 *
 * The screen a storekeeper opens first: what the store is worth, what has run
 * below its minimum, and what has moved in the last month - then the on-hand
 * list per item and per store. Everything here is read from the ledger, so the
 * numbers can be traced back to individual movements.
 */
import { pageName } from "@/config/page-names";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, ArrowRight, Boxes, PackageSearch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { KpiCard } from "@/components/ui/kpi-card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  apiSend,
  categoryLabel,
  money,
  shortUnit,
  useActivePropertyId,
  type StockRow,
  type StoreSummary,
} from "./shared";

import { showApiError } from "@/lib/api-error";
import { useScopedPath } from "@/lib/scoped-path";
export default function InventoryOverviewPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const scoped = useScopedPath();
  const [search, setSearch] = useState("");
  const [belowMinOnly, setBelowMinOnly] = useState(false);

  const summary = useQuery({
    queryKey: ["/api/inventory/summary", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: StoreSummary }>(
        "/api/inventory/summary",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const stock = useQuery({
    queryKey: ["/api/inventory/stock", propertyId, search, belowMinOnly],
    queryFn: () =>
      apiGet<{ success: boolean; data: StockRow[] }>(
        `/api/inventory/stock?search=${encodeURIComponent(search)}${
          belowMinOnly ? "&belowMin=true" : ""
        }`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const { can } = usePermission();
  const queryClient = useQueryClient();
  const books = useQuery({
    queryKey: ["/api/inventory/books", propertyId],
    queryFn: () =>
      apiGet<{ data: { openingValue: number; refusedMoves: number } }>(
        "/api/inventory/books",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });
  const openingValue = books.data?.data?.openingValue ?? 0;
  const refusedMoves = books.data?.data?.refusedMoves ?? 0;
  const postOpening = useMutation({
    mutationFn: () =>
      apiSend<{ data: { entryNo: string } }>(
        "/api/inventory/books/opening",
        "POST",
        {},
        propertyId,
      ),
    onSuccess: (res) => {
      toast.success(
        ar
          ? `تم تسجيل الرصيد الافتتاحي بالقيد ${res.data.entryNo}`
          : `Opening stock posted as ${res.data.entryNo}`,
      );
      queryClient.invalidateQueries({ queryKey: ["/api/inventory/books"] });
      queryClient.invalidateQueries({ queryKey: ["/api/inventory/moves"] });
    },
    onError: (err: any) =>
      showApiError(
        err,
        ar ? "تعذر تسجيل الرصيد" : "Could not post the opening stock",
      ),
  });

  const data = summary.data?.data;
  const rows = stock.data?.data ?? [];

  const cards = useMemo(
    () => [
      {
        label: ar ? "قيمة المخزون" : "Value on hand",
        value: money(data?.stockValue ?? 0),
        icon: Boxes,
        tone: "gold" as const,
      },
      {
        label: ar ? "أصناف تحت الحد الأدنى" : "Items below minimum",
        value: String(data?.itemsBelowMin ?? 0),
        icon: AlertTriangle,
        tone: "alert" as const,
      },
      {
        label: ar ? "حركات آخر ٣٠ يوم" : "Moves in 30 days",
        value: String(data?.ledger?.movesLast30 ?? 0),
        icon: PackageSearch,
        tone: "default" as const,
      },
      {
        label: ar ? "صرف آخر ٣٠ يوم" : "Issued in 30 days",
        value: money(data?.ledger?.issuedLast30Value ?? 0),
        icon: ArrowRight,
        tone: "default" as const,
      },
    ],
    [ar, data],
  );

  // The quick actions stay inside the property being looked at: without the
  // slug the fallback route resolves them against the active property, which
  // can be a different hotel entirely.
  const quickLinks = [
    {
      href: scoped("/inventory/moves"),
      label: ar ? "سجل الحركة" : "Stock ledger",
    },
    { href: scoped("/inventory/items"), label: ar ? "الأصناف" : "Items" },
    { href: scoped("/inventory/locations"), label: ar ? "المخازن" : "Stores" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد / المخزن" : "Supply Chain / Inventory"}
        title={pageName("inventory", ar)}
        subtitle={
          ar
            ? "المخزون بالحركة: كل استلام وصرف وتحويل وتسوية في سجل واحد."
            : "Stock by movement: every receipt, issue, transfer and count lives in one ledger."
        }
        actions={quickLinks.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="rounded-lg border border-border bg-card px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-muted"
          >
            {link.label}
          </Link>
        ))}
      />

      {openingValue !== 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-sm">
          <p>
            {ar
              ? `مخزون قديم بقيمة ${money(openingValue)} مشترياته اتسجلت مصروفاً وقتها، فلا يظهر في الحسابات كأصل. تسجيله كرصيد افتتاحي يتم مرة واحدة.`
              : `Older stock worth ${money(openingValue)} was expensed when it was bought, so the books do not show it as an asset. Bringing it in as an opening balance happens once.`}
          </p>
          {can("accounting", "post") && (
            <Button
              size="sm"
              onClick={() => postOpening.mutate()}
              disabled={postOpening.isPending}
            >
              {ar ? "تسجيل رصيد افتتاحي" : "Post opening balance"}
            </Button>
          )}
        </div>
      )}
      {refusedMoves > 0 && (
        <p className="rounded-lg border border-border bg-card p-4 text-sm">
          {ar
            ? `حركات لم تُسجَّل في الحسابات: ${refusedMoves}. السبب وإعادة الترحيل من شاشة الحسابات.`
            : `Movements missing from the books: ${refusedMoves}. The reason and the repost button are on the accounting screen.`}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <KpiCard
            key={card.label}
            label={card.label}
            value={card.value}
            icon={card.icon}
            tone={card.tone}
          />
        ))}
      </div>

      <TableShell
        loading={stock.isLoading}
        isEmpty={rows.length === 0}
        empty={
          <EmptyState
            title={ar ? "لا يوجد رصيد بعد" : "No stock yet"}
            description={
              ar
                ? "سجّل صنفاً واستلم بضاعة ليبدأ السجل."
                : "Add an item and receive goods to start the ledger."
            }
          />
        }
        toolbar={
          <>
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={
                ar ? "ابحث بالكود أو الاسم" : "Search by code or name"
              }
              className="max-w-xs"
            />
            <button
              type="button"
              onClick={() => setBelowMinOnly((value) => !value)}
              className={`rounded-lg border px-3 py-2 text-[12.5px] ${
                belowMinOnly
                  ? "border-status-low-text/30 bg-status-low-bg text-status-low-text"
                  : "border-border bg-card text-muted-foreground hover:bg-muted"
              }`}
            >
              {ar ? "تحت الحد الأدنى فقط" : "Below minimum only"}
            </button>
            <span className="ms-auto text-xs text-muted-foreground">
              {rows.length} {ar ? "سطر" : "rows"}
            </span>
          </>
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-start">{ar ? "الصنف" : "Item"}</th>
              <th className="px-4 py-2 text-start">
                {ar ? "المخزن" : "Store"}
              </th>
              <th className="px-4 py-2 text-end">
                {ar ? "الرصيد" : "On hand"}
              </th>
              <th className="px-4 py-2 text-end">
                {ar ? "الحد الأدنى" : "Min"}
              </th>
              <th className="px-4 py-2 text-end">{ar ? "القيمة" : "Value"}</th>
              <th className="px-4 py-2 text-start">
                {ar ? "آخر حركة" : "Last move"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={`${row.itemId}-${row.locationId}`}
                className="border-t border-border/70 hover:bg-muted/40"
              >
                <td className="px-4 py-2">
                  <div className="font-medium text-foreground">
                    {ar && row.itemNameAr ? row.itemNameAr : row.itemName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {row.itemCode} · {categoryLabel(row.category, ar)}
                  </div>
                </td>
                <td className="px-4 py-2 text-muted-foreground">
                  {(ar && row.locationNameAr) || row.locationName}
                </td>
                <td className="px-4 py-2 text-end font-medium tabular-nums">
                  {row.onHand} {shortUnit(row.unit, ar)}
                  {row.belowMin && (
                    <StatusChip
                      status="low"
                      label={ar ? "تحت الحد" : "low"}
                      className="ms-2"
                    />
                  )}
                </td>
                <td className="px-4 py-2 text-end tabular-nums text-muted-foreground">
                  {row.minLevel || "-"}
                </td>
                <td className="px-4 py-2 text-end tabular-nums">
                  {money(row.value)}
                </td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {row.lastMoveAt ? formatDate(row.lastMoveAt) : "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}
