/**
 * Inventory · one store item.
 *
 * The item's own page: what it is, where its stock sits across the stores, and
 * every movement that touched it, newest first, each row naming the store and
 * the document it came from. Before this the item existed only as a row in a
 * list, and its ledger could only be read by scrolling the whole store's moves.
 *
 * Both the balances and the movements are asked for by item on the server, so a
 * busy item's history is not cut short by a page of results.
 */
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  categoryLabel,
  kindLabel,
  money,
  unitLabel,
  useActivePropertyId,
  type StockMove,
  type StockRow,
  type StoreItem,
} from "./shared";

export default function StoreItemDetailPage() {
  const { id } = useParams<{ id: string }>();
  const itemId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const backHref = `/${propertySlug || "all"}/inventory/items`;
  const enabled = Number.isFinite(itemId) && itemId > 0;

  const itemQuery = useQuery({
    queryKey: ["/api/inventory/items", itemId, propertyId],
    queryFn: () =>
      apiGet<{ data: StoreItem }>(`/api/inventory/items/${itemId}`, propertyId),
    enabled,
    retry: false,
  });

  const stockQuery = useQuery({
    queryKey: ["/api/inventory/stock", itemId, propertyId],
    queryFn: () =>
      apiGet<{ data: StockRow[] }>(
        `/api/inventory/stock?itemId=${itemId}`,
        propertyId,
      ),
    enabled,
    retry: false,
  });

  const movesQuery = useQuery({
    queryKey: ["/api/inventory/moves", itemId, propertyId],
    queryFn: () =>
      apiGet<{ data: StockMove[] }>(
        `/api/inventory/moves?itemId=${itemId}&limit=100`,
        propertyId,
      ),
    enabled,
    retry: false,
  });

  if (itemQuery.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const item = itemQuery.data?.data;
  if (!item) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar ? "لم يتم العثور على هذا الصنف." : "This item was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "أصناف المخزن" : "Store items"}
          </Button>
        </Link>
      </div>
    );
  }

  const balances = stockQuery.data?.data ?? [];
  const moves = movesQuery.data?.data ?? [];
  const onHand = balances.reduce(
    (sum, row) => sum + Number(row.onHand ?? 0),
    0,
  );
  const value = balances.reduce((sum, row) => sum + Number(row.value ?? 0), 0);
  const belowMin = balances.some((row) => row.belowMin);
  const name =
    (ar ? item.nameAr : item.name) || item.name || item.nameAr || "—";
  const refreshing =
    itemQuery.isFetching || stockQuery.isFetching || movesQuery.isFetching;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "المخزون / الأصناف / صنف" : "Inventory / Items / Item"}
        title={name}
        subtitle={[
          item.code,
          categoryLabel(item.category, ar),
          unitLabel(item.unit, ar),
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "أصناف المخزن" : "Store items"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void itemQuery.refetch();
                void stockQuery.refetch();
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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "الرصيد" : "On hand"}
          </p>
          <p
            className={`text-lg font-semibold ${belowMin ? "text-amber-600" : ""}`}
          >
            {onHand.toLocaleString(ar ? "ar-EG" : "en-GB")}{" "}
            {unitLabel(item.unit, ar)}
          </p>
          {belowMin && (
            <p className="text-xs text-amber-600">
              {ar ? "أقل من الحد الأدنى" : "below the minimum"}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "القيمة" : "Value"}
          </p>
          <p className="text-lg font-semibold">{money(value)}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "الحد الأدنى" : "Minimum"}
          </p>
          <p className="text-lg font-semibold">
            {Number(item.minLevel ?? 0).toLocaleString(ar ? "ar-EG" : "en-GB")}
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "تكلفة الوحدة" : "Unit cost"}
          </p>
          <p className="text-lg font-semibold">{money(item.unitCost)}</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-xs text-muted-foreground">
          {ar ? "الحالة" : "Status"}
        </span>
        <StatusChip
          status={item.status}
          label={
            item.status === "active"
              ? ar
                ? "نشط"
                : "Active"
              : ar
                ? "موقوف"
                : "Inactive"
          }
        />
      </div>

      {item.notes ? (
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "ملاحظات" : "Notes"}
          </p>
          <p className="text-sm whitespace-pre-wrap">{item.notes}</p>
        </div>
      ) : null}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "الرصيد في المخازن" : "Balance by store"}
        </h2>
        {balances.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا يوجد رصيد مسجَّل لهذا الصنف في أي مخزن."
              : "This item holds no stock in any store yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "المخزن" : "Store"}</th>
                  <th className="p-3 text-start">
                    {ar ? "الرصيد" : "On hand"}
                  </th>
                  <th className="p-3 text-start">{ar ? "القيمة" : "Value"}</th>
                  <th className="p-3 text-start">
                    {ar ? "آخر حركة" : "Last movement"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {balances.map((row) => (
                  <tr
                    key={row.locationId}
                    className="border-t border-border/70"
                  >
                    <td className="p-3">
                      {(ar ? row.locationNameAr : row.locationName) ||
                        row.locationName ||
                        "—"}
                    </td>
                    <td
                      className={`p-3 text-xs ${row.belowMin ? "text-amber-600" : ""}`}
                    >
                      {Number(row.onHand).toLocaleString(
                        ar ? "ar-EG" : "en-GB",
                      )}{" "}
                      {unitLabel(item.unit, ar)}
                    </td>
                    <td className="p-3 text-xs">{money(row.value)}</td>
                    <td className="p-3 text-xs">
                      {row.lastMoveAt ? formatDate(row.lastMoveAt) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "حركة الصنف" : "Movement history"}
        </h2>
        {moves.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا توجد حركات على هذا الصنف."
              : "No movements on this item yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "التاريخ" : "Date"}</th>
                  <th className="p-3 text-start">{ar ? "النوع" : "Kind"}</th>
                  <th className="p-3 text-start">{ar ? "المخزن" : "Store"}</th>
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
                {moves.map((move) => {
                  const qty = Number(move.quantity);
                  return (
                    <tr key={move.id} className="border-t border-border/70">
                      <td className="p-3 text-xs">
                        {formatDate(move.movedAt)}
                      </td>
                      <td className="p-3 text-xs">
                        {kindLabel(move.kind, ar)}
                      </td>
                      <td className="p-3 text-xs">
                        {(ar ? move.locationNameAr : move.locationName) ||
                          move.locationName ||
                          "—"}
                      </td>
                      <td
                        className={`p-3 text-xs ${qty < 0 ? "text-red-600" : "text-emerald-700"}`}
                      >
                        {qty > 0 ? "+" : ""}
                        {qty.toLocaleString(ar ? "ar-EG" : "en-GB")}
                      </td>
                      <td className="p-3 text-xs">
                        {Number(move.balanceAfter).toLocaleString(
                          ar ? "ar-EG" : "en-GB",
                        )}
                      </td>
                      <td className="p-3 text-xs">
                        {move.referenceNumber || move.moveNumber || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {moves.length >= 100 && (
          <p className="text-[11px] text-muted-foreground">
            {ar
              ? "تظهر آخر ١٠٠ حركة. استخدم سجل الحركات للفترة الكاملة."
              : "Showing the latest 100 movements. Use the movement ledger for the full period."}
          </p>
        )}
      </section>
    </div>
  );
}
