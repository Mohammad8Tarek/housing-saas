/**
 * Restaurant · one menu item.
 *
 * A price on a menu is only worth reading beside what the item actually sold.
 * This page carries the item's own terms (price, cost, margin, availability)
 * next to every line it appears on, newest first, each opening the check it was
 * rung on, plus the quantity and revenue those lines add up to. Void lines are
 * shown and marked but kept out of the totals, so the revenue is real money.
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
import { apiGet, money, useActivePropertyId, type MenuItem } from "./shared";

type SaleLine = {
  lineId: number;
  checkId: number;
  checkNumber: string | null;
  checkStatus: string;
  serviceKind: string;
  roomLabel: string;
  openedAt: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  lineStatus: string;
};

type Detail = {
  item: MenuItem;
  outlet: { nameAr: string; nameEn: string };
  category: { nameAr: string; nameEn: string } | null;
  sales: SaleLine[];
  totals: {
    lines: number;
    countedLines: number;
    quantitySold: number;
    revenue: number;
    averageLine: number;
    lastSoldAt: string | null;
    marginPerUnit: number;
    marginPercent: number;
  };
};

const SERVICE_KINDS: Record<string, { ar: string; en: string }> = {
  dine_in: { ar: "داخل المطعم", en: "Dine in" },
  room_service: { ar: "خدمة الغرف", en: "Room service" },
  takeaway: { ar: "تيك أواي", en: "Takeaway" },
  banquet: { ar: "مناسبات", en: "Banquet" },
};

const ITEM_KINDS: Record<string, { ar: string; en: string }> = {
  food: { ar: "طعام", en: "Food" },
  beverage: { ar: "مشروبات", en: "Beverage" },
  service: { ar: "خدمة", en: "Service" },
  other: { ar: "أخرى", en: "Other" },
};

export default function MenuItemPage() {
  const { id } = useParams<{ id: string }>();
  const itemId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const backHref = `/${propertySlug || "all"}/restaurant/menu`;
  const enabled = Number.isFinite(itemId) && itemId > 0;

  const query = useQuery({
    queryKey: ["/api/restaurant/menu/items", itemId, propertyId],
    queryFn: () =>
      apiGet<{ data: Detail }>(
        `/api/restaurant/menu/items/${itemId}`,
        propertyId,
      ),
    enabled,
    retry: false,
  });

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  // "All properties" has no records of its own: say so rather than show the
  // not-found state for a record that exists.
  if (!propertyId) return <PropertyRequired />;

  const detail = query.data?.data;
  if (!detail) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar ? "لم يتم العثور على هذا الصنف." : "This item was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "قائمة الطعام" : "Menu"}
          </Button>
        </Link>
      </div>
    );
  }

  const item = detail.item;
  const totals = detail.totals;
  const name =
    (ar ? item.nameAr : item.nameEn) || item.nameEn || item.nameAr || "—";
  const outletName = ar
    ? detail.outlet.nameAr || detail.outlet.nameEn
    : detail.outlet.nameEn || detail.outlet.nameAr;
  const categoryName = detail.category
    ? ar
      ? detail.category.nameAr || detail.category.nameEn
      : detail.category.nameEn || detail.category.nameAr
    : null;
  const refreshing = query.isFetching;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "المطعم / القائمة / صنف" : "Restaurant / Menu / Item"}
        title={name}
        subtitle={[
          item.code,
          outletName,
          categoryName,
          ITEM_KINDS[item.itemKind]
            ? ITEM_KINDS[item.itemKind][ar ? "ar" : "en"]
            : item.itemKind,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "قائمة الطعام" : "Menu"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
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
            {ar ? "السعر" : "Price"}
          </p>
          <p className="text-lg font-semibold">{money(item.price)}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "التكلفة" : "Cost"}
          </p>
          <p className="text-lg font-semibold">{money(item.cost)}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "هامش الوحدة" : "Margin per unit"}
          </p>
          <p
            className={`text-lg font-semibold ${totals.marginPerUnit < 0 ? "text-amber-600" : ""}`}
          >
            {money(totals.marginPerUnit)}
          </p>
          <p className="text-xs text-muted-foreground">
            {totals.marginPercent.toLocaleString(ar ? "ar-EG" : "en-GB", {
              maximumFractionDigits: 1,
            })}
            %
          </p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "المبيعات" : "Sold"}
          </p>
          <p className="text-lg font-semibold">
            {totals.quantitySold.toLocaleString(ar ? "ar-EG" : "en-GB")}
          </p>
          <p className="text-xs text-muted-foreground">
            {money(totals.revenue)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
        <StatusChip
          status={item.isAvailable ? "active" : "pending"}
          label={
            item.isAvailable
              ? ar
                ? "متاح"
                : "Available"
              : ar
                ? "غير متاح"
                : "Unavailable"
          }
        />
        <StatusChip
          status={item.isActive ? "active" : "pending"}
          label={
            item.isActive ? (ar ? "نشط" : "Active") : ar ? "موقوف" : "Inactive"
          }
        />
        <span>
          {ar ? "عدد السطور" : "Lines"}: {totals.lines}
        </span>
        <span>
          {ar ? "متوسط السطر" : "Average line"}: {money(totals.averageLine)}
        </span>
        {totals.lastSoldAt && (
          <span>
            {ar ? "آخر بيع" : "Last sold"}:{" "}
            {String(totals.lastSoldAt).slice(0, 10)}
          </span>
        )}
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "الطلبات التي بيع فيها" : "Checks this item was rung on"}
        </h2>
        {detail.sales.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar ? "لم يُبع هذا الصنف بعد." : "This item has not sold yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "الطلب" : "Check"}</th>
                  <th className="p-3 text-start">{ar ? "التاريخ" : "Date"}</th>
                  <th className="p-3 text-start">{ar ? "النوع" : "Service"}</th>
                  <th className="p-3 text-start">{ar ? "الغرفة" : "Room"}</th>
                  <th className="p-3 text-start">
                    {ar ? "الكمية" : "Quantity"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "سعر الوحدة" : "Unit price"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "الإجمالي" : "Total"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {detail.sales.map((line) => {
                  const voided =
                    line.lineStatus === "void" || line.checkStatus === "void";
                  return (
                    <tr
                      key={line.lineId}
                      className={`border-t border-border/70 hover:bg-muted/40 ${
                        voided ? "text-muted-foreground line-through" : ""
                      }`}
                    >
                      <td className="p-3 font-mono text-xs">
                        <Link
                          href={`/${propertySlug || "all"}/restaurant/check/${line.checkId}`}
                          className="hover:underline"
                        >
                          {line.checkNumber ?? `#${line.checkId}`}
                        </Link>
                      </td>
                      <td className="p-3 tabular-nums text-muted-foreground">
                        {String(line.openedAt).slice(0, 10)}
                      </td>
                      <td className="p-3">
                        {SERVICE_KINDS[line.serviceKind]
                          ? SERVICE_KINDS[line.serviceKind][ar ? "ar" : "en"]
                          : line.serviceKind}
                        {voided && (
                          <span className="ms-2 text-[11px]">
                            {ar ? "(ملغي)" : "(void)"}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-muted-foreground">
                        {line.roomLabel || "—"}
                      </td>
                      <td className="p-3 tabular-nums">
                        {Number(line.quantity).toLocaleString(
                          ar ? "ar-EG" : "en-GB",
                        )}
                      </td>
                      <td className="p-3 tabular-nums">
                        {money(line.unitPrice)}
                      </td>
                      <td className="p-3 tabular-nums">
                        {money(line.lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
