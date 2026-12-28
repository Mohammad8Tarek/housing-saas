/**
 * Inventory · one store.
 *
 * A store is a place stock sits, so its page answers the two questions the list
 * of stores cannot: what is in it right now, and what moved through it. Every
 * item row opens the item's own page, so a shortage found here is one click
 * from the item's full ledger; every movement names the document behind it.
 *
 * Balances and movements are both asked for by store on the server, so a busy
 * store's history is not cut short by a page of results that starts elsewhere.
 */
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { PropertyRequired } from "@/components/ui/property-required";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import {
  apiGet,
  categoryLabel,
  kindLabel,
  moveKindLabel,
  money,
  unitLabel,
  useActivePropertyId,
  type StockMove,
  type StoreLocation,
} from "./shared";

type StoreStock = {
  itemId: number;
  itemCode: string;
  itemName: string;
  itemNameAr: string;
  category: string;
  unit: string;
  unitCost: number;
  status: string;
  onHand: number;
  minLevel: number;
  belowMin: boolean;
  value: number;
  lastMoveAt: string | null;
};

export default function StoreLocationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const locationId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const backHref = `/${propertySlug || "all"}/inventory/locations`;
  const enabled = Number.isFinite(locationId) && locationId > 0;

  const locationQuery = useQuery({
    queryKey: ["/api/inventory/locations", locationId, propertyId],
    queryFn: () =>
      apiGet<{ data: { location: StoreLocation; stock: StoreStock[] } }>(
        `/api/inventory/locations/${locationId}`,
        propertyId,
      ),
    enabled,
    retry: false,
  });

  const movesQuery = useQuery({
    queryKey: ["/api/inventory/moves", "location", locationId, propertyId],
    queryFn: () =>
      apiGet<{ data: StockMove[] }>(
        `/api/inventory/moves?locationId=${locationId}&limit=100`,
        propertyId,
      ),
    enabled,
    retry: false,
  });

  if (locationQuery.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  // "All properties" has no records of its own: say so rather than show the
  // not-found state for a record that exists.
  if (!propertyId) return <PropertyRequired />;

  const location = locationQuery.data?.data?.location;
  if (!location) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar ? "لم يتم العثور على هذا المخزن." : "This store was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "المخازن" : "Stores"}
          </Button>
        </Link>
      </div>
    );
  }

  const stock = locationQuery.data?.data?.stock ?? [];
  const moves = movesQuery.data?.data ?? [];
  const name =
    (ar ? location.nameAr : location.name) ||
    location.name ||
    location.nameAr ||
    "—";
  const totalValue = stock.reduce((sum, row) => sum + row.value, 0);
  const belowMin = stock.filter((row) => row.belowMin).length;
  const refreshing = locationQuery.isFetching || movesQuery.isFetching;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar ? "المخزون / المخازن / مخزن" : "Inventory / Stores / Store"
        }
        title={name}
        subtitle={[
          location.code,
          kindLabel(location.kind, ar),
          location.department || null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "المخازن" : "Stores"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void locationQuery.refetch();
                void movesQuery.refetch();
              }}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "أصناف في المخزن" : "Items in store"}
          </p>
          <p className="text-lg font-semibold">
            {stock.length.toLocaleString(ar ? "ar-EG" : "en-GB")}
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "قيمة المخزون" : "Stock value"}
          </p>
          <p className="text-lg font-semibold">{money(totalValue)}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "أقل من الحد الأدنى" : "Below minimum"}
          </p>
          <p
            className={`text-lg font-semibold ${belowMin > 0 ? "text-amber-600" : ""}`}
          >
            {belowMin.toLocaleString(ar ? "ar-EG" : "en-GB")}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-xs text-muted-foreground">
          {ar ? "الحالة" : "Status"}
        </span>
        <StatusChip
          status={location.status}
          label={
            location.status === "active"
              ? ar
                ? "نشط"
                : "Active"
              : ar
                ? "موقوف"
                : "Inactive"
          }
        />
      </div>

      {location.notes ? (
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "ملاحظات" : "Notes"}
          </p>
          <p className="text-sm whitespace-pre-wrap">{location.notes}</p>
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "الأصناف في هذا المخزن" : "Items in this store"}
        </h2>
        {stock.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا يوجد رصيد في هذا المخزن بعد."
              : "This store holds no stock yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "الكود" : "Code"}</th>
                  <th className="p-3 text-start">{ar ? "الصنف" : "Item"}</th>
                  <th className="p-3 text-start">
                    {ar ? "التصنيف" : "Category"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "الرصيد" : "On hand"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "الحد الأدنى" : "Minimum"}
                  </th>
                  <th className="p-3 text-start">{ar ? "القيمة" : "Value"}</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((row) => (
                  <tr
                    key={row.itemId}
                    className="border-t border-border/70 hover:bg-muted/40"
                  >
                    <td className="p-3 font-mono text-xs text-muted-foreground">
                      {row.itemCode}
                    </td>
                    <td className="p-3">
                      <Link
                        href={`/${propertySlug || "all"}/inventory/items/${row.itemId}`}
                        className="font-medium hover:underline"
                      >
                        {(ar ? row.itemNameAr : row.itemName) ||
                          row.itemName ||
                          row.itemNameAr ||
                          "—"}
                      </Link>
                    </td>
                    <td className="p-3 text-muted-foreground">
                      {categoryLabel(row.category, ar)}
                    </td>
                    <td
                      className={`p-3 tabular-nums ${row.belowMin ? "text-amber-600" : ""}`}
                    >
                      {row.onHand.toLocaleString(ar ? "ar-EG" : "en-GB")}{" "}
                      {unitLabel(row.unit, ar)}
                      {row.belowMin && (
                        <div className="text-[11px]">
                          {ar ? "أقل من الحد الأدنى" : "below the minimum"}
                        </div>
                      )}
                    </td>
                    <td className="p-3 tabular-nums text-muted-foreground">
                      {row.minLevel
                        ? row.minLevel.toLocaleString(ar ? "ar-EG" : "en-GB")
                        : "—"}
                    </td>
                    <td className="p-3 tabular-nums">{money(row.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "حركة المخزن" : "Movements through this store"}
        </h2>
        {moves.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا توجد حركة على هذا المخزن بعد."
              : "Nothing has moved through this store yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "التاريخ" : "Date"}</th>
                  <th className="p-3 text-start">
                    {ar ? "الحركة" : "Movement"}
                  </th>
                  <th className="p-3 text-start">{ar ? "الصنف" : "Item"}</th>
                  <th className="p-3 text-start">{ar ? "النوع" : "Kind"}</th>
                  <th className="p-3 text-start">
                    {ar ? "الكمية" : "Quantity"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "الرصيد بعدها" : "Balance after"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "المستند" : "Document"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {moves.map((move) => (
                  <tr
                    key={move.id}
                    className="border-t border-border/70 hover:bg-muted/40"
                  >
                    <td className="p-3 tabular-nums text-muted-foreground">
                      {String(move.movedAt).slice(0, 10)}
                    </td>
                    <td className="p-3 font-mono text-xs">
                      {move.moveNumber ?? "—"}
                    </td>
                    <td className="p-3">
                      <Link
                        href={`/${propertySlug || "all"}/inventory/items/${move.itemId ?? ""}`}
                        className="hover:underline"
                      >
                        {(ar ? move.itemNameAr : move.itemName) ||
                          move.itemName ||
                          move.itemNameAr ||
                          "—"}
                      </Link>
                    </td>
                    <td className="p-3 text-muted-foreground">
                      {moveKindLabel(move.kind, ar)}
                    </td>
                    <td className="p-3 tabular-nums">
                      {Number(move.quantity).toLocaleString(
                        ar ? "ar-EG" : "en-GB",
                      )}
                    </td>
                    <td className="p-3 tabular-nums">
                      {Number(move.balanceAfter).toLocaleString(
                        ar ? "ar-EG" : "en-GB",
                      )}
                    </td>
                    <td className="p-3 text-muted-foreground">
                      {move.referenceNumber || move.department || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
