/**
 * Inventory · Store overview.
 *
 * The screen a storekeeper opens first: what the store is worth, what has run
 * below its minimum, and what has moved in the last month - then the on-hand
 * list per item and per store. Everything here is read from the ledger, so the
 * numbers can be traced back to individual movements.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, ArrowRight, Boxes, PackageSearch } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { TableSkeleton } from "@/components/ui/page-states";
import { useLanguage } from "@/context/LanguageContext";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  money,
  useActivePropertyId,
  type StockRow,
  type StoreSummary,
} from "./shared";

export default function InventoryOverviewPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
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

  const data = summary.data?.data;
  const rows = stock.data?.data ?? [];

  const cards = useMemo(
    () => [
      {
        label: ar ? "قيمة المخزون" : "Value on hand",
        value: money(data?.stockValue ?? 0),
        icon: Boxes,
      },
      {
        label: ar ? "أصناف تحت الحد الأدنى" : "Items below minimum",
        value: String(data?.itemsBelowMin ?? 0),
        icon: AlertTriangle,
      },
      {
        label: ar ? "حركات آخر ٣٠ يوم" : "Moves in 30 days",
        value: String(data?.ledger?.movesLast30 ?? 0),
        icon: PackageSearch,
      },
      {
        label: ar ? "صرف آخر ٣٠ يوم" : "Issued in 30 days",
        value: money(data?.ledger?.issuedLast30Value ?? 0),
        icon: ArrowRight,
      },
    ],
    [ar, data],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {ar ? "مخزن الفندق" : "Hotel store"}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {ar
              ? "المخزون بالحركة: كل استلام وصرف وتحويل وتسوية في سجل واحد."
              : "Stock by movement: every receipt, issue, transfer and count lives in one ledger."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/inventory/moves"
            className="text-sm rounded-md border px-3 py-2 hover:bg-muted"
          >
            {ar ? "سجل الحركة" : "Stock ledger"}
          </Link>
          <Link
            href="/inventory/items"
            className="text-sm rounded-md border px-3 py-2 hover:bg-muted"
          >
            {ar ? "الأصناف" : "Items"}
          </Link>
          <Link
            href="/inventory/locations"
            className="text-sm rounded-md border px-3 py-2 hover:bg-muted"
          >
            {ar ? "المخازن" : "Stores"}
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border bg-card p-4 flex items-start gap-3"
          >
            <div className="rounded-lg bg-primary/10 p-2">
              <card.icon className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground truncate">
                {card.label}
              </p>
              <p className="text-xl font-semibold mt-1">{card.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border bg-card">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={ar ? "ابحث بالكود أو الاسم" : "Search by code or name"}
            className="max-w-xs"
          />
          <button
            type="button"
            onClick={() => setBelowMinOnly((v) => !v)}
            className={`text-sm rounded-md border px-3 py-2 ${
              belowMinOnly ? "bg-amber-50 border-amber-300 text-amber-800" : ""
            }`}
          >
            {ar ? "تحت الحد الأدنى فقط" : "Below minimum only"}
          </button>
          <span className="text-xs text-muted-foreground ms-auto">
            {rows.length} {ar ? "سطر" : "rows"}
          </span>
        </div>

        {stock.isLoading ? (
          <div className="p-4">
            <TableSkeleton rows={6} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {ar
              ? "لا يوجد رصيد بعد. سجّل صنفاً واستلم بضاعة ليبدأ السجل."
              : "No stock yet. Add an item and receive goods to start the ledger."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="text-start px-4 py-2">
                    {ar ? "الصنف" : "Item"}
                  </th>
                  <th className="text-start px-4 py-2">
                    {ar ? "المخزن" : "Store"}
                  </th>
                  <th className="text-end px-4 py-2">
                    {ar ? "الرصيد" : "On hand"}
                  </th>
                  <th className="text-end px-4 py-2">
                    {ar ? "الحد الأدنى" : "Min"}
                  </th>
                  <th className="text-end px-4 py-2">
                    {ar ? "القيمة" : "Value"}
                  </th>
                  <th className="text-start px-4 py-2">
                    {ar ? "آخر حركة" : "Last move"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={`${row.itemId}-${row.locationId}`}
                    className="border-t"
                  >
                    <td className="px-4 py-2">
                      <div className="font-medium">
                        {ar && row.itemNameAr ? row.itemNameAr : row.itemName}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {row.itemCode} · {row.category}
                      </div>
                    </td>
                    <td className="px-4 py-2">{row.locationName}</td>
                    <td className="px-4 py-2 text-end font-mono">
                      {row.onHand} {row.unit}
                      {row.belowMin && (
                        <Badge
                          variant="outline"
                          className="ms-2 border-amber-300 bg-amber-50 text-amber-800"
                        >
                          {ar ? "تحت الحد" : "low"}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2 text-end font-mono">
                      {row.minLevel || "-"}
                    </td>
                    <td className="px-4 py-2 text-end font-mono">
                      {money(row.value)}
                    </td>
                    <td className="px-4 py-2 text-xs text-muted-foreground">
                      {row.lastMoveAt ? formatDate(row.lastMoveAt) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
