/**
 * Inventory · Items to reorder.
 *
 * What has fallen below its minimum, how much to buy, and what is already on a
 * purchase request. One press turns the picked items into a draft request, each
 * line still tied to its store item, so receiving it fills the shelf.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  AlertTriangle,
  ClipboardCheck,
  RefreshCw,
  ShoppingCart,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { pageName } from "@/config/page-names";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { KpiCard } from "@/components/ui/kpi-card";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import {
  apiGet,
  apiSend,
  errorText,
  money,
  useActivePropertyId,
  type StoreLocation,
} from "./shared";

type ReorderRow = {
  itemId: number;
  code: string;
  name: string;
  nameAr: string;
  unit: string;
  unitCost: number;
  minLevel: number;
  onHand: number;
  suggestedQuantity: number;
  suggestedValue: number;
  onOpenRequest: boolean;
};

type Suggestions = {
  items: ReorderRow[];
  totals: {
    belowMinimum: number;
    toBuy: number;
    onOpenRequest: number;
    suggestedValue: number;
  };
};

export default function ReorderPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty();
  const { can } = usePermission();
  const canRaise = can("inventory", "edit");

  const [locationId, setLocationId] = useState("");
  // Everything still to buy is ticked; this holds what the person took off.
  const [skipped, setSkipped] = useState<Set<number>>(new Set());

  const suggestions = useQuery({
    queryKey: ["/api/inventory/reorder-suggestions", propertyId, locationId],
    queryFn: () =>
      apiGet<{ data: Suggestions }>(
        `/api/inventory/reorder-suggestions${locationId ? `?locationId=${locationId}` : ""}`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 15_000,
    retry: false,
  });
  const locations = useQuery({
    queryKey: ["/api/inventory/locations", propertyId],
    queryFn: () =>
      apiGet<{ data: StoreLocation[] }>("/api/inventory/locations", propertyId),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });

  const rows = suggestions.data?.data?.items ?? [];
  const totals = suggestions.data?.data?.totals;
  const picked = rows.filter(
    (row) => !row.onOpenRequest && !skipped.has(row.itemId),
  );
  const requestsHref = `/${propertySlug || "all"}/procurement/requests`;

  const raise = useMutation({
    mutationFn: () =>
      apiSend<{ data: { requestNumber: string; lines: number } }>(
        "/api/inventory/reorder",
        "POST",
        {
          itemIds: picked.map((row) => row.itemId),
          ...(locationId && { locationId: Number(locationId) }),
        },
        propertyId,
      ),
    onSuccess: (res) => {
      toast.success(
        ar
          ? `تم إنشاء طلب الشراء ${res.data.requestNumber} كمسودة (${res.data.lines} صنف)`
          : `Purchase request ${res.data.requestNumber} created as a draft (${res.data.lines} items)`,
      );
      setSkipped(new Set());
    },
    onError: (err) =>
      toast.error(
        errorText(
          err,
          ar,
          ar ? "تعذر إنشاء طلب الشراء" : "Could not raise the request",
        ),
      ),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد / المخزن" : "Supply Chain / Inventory"}
        title={pageName("reorder", ar)}
        subtitle={
          ar
            ? "الأصناف التي نزلت عن حدها الأدنى، والكمية المقترحة لكل صنف."
            : "Items below their minimum, and how much of each to buy."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => suggestions.refetch()}
              disabled={suggestions.isFetching}
            >
              <RefreshCw className="me-2 h-4 w-4" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {canRaise && (
              <Button
                size="sm"
                onClick={() => raise.mutate()}
                disabled={raise.isPending || picked.length === 0}
              >
                <ShoppingCart className="me-2 h-4 w-4" />
                {ar
                  ? `إنشاء طلب شراء (${picked.length})`
                  : `Raise a purchase request (${picked.length})`}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard
          label={ar ? "تحت الحد الأدنى" : "Below minimum"}
          value={String(totals?.belowMinimum ?? 0)}
          icon={AlertTriangle}
          tone="alert"
        />
        <KpiCard
          label={ar ? "على طلب شراء مفتوح" : "On an open request"}
          value={String(totals?.onOpenRequest ?? 0)}
          icon={ClipboardCheck}
        />
        <KpiCard
          label={ar ? "قيمة المختار" : "Value picked"}
          value={money(
            picked.reduce((sum, row) => sum + row.suggestedValue, 0),
          )}
          icon={Wallet}
          tone="gold"
        />
      </div>

      <TableShell
        toolbar={
          <div className="flex items-center gap-2">
            <Label htmlFor="reorder-store" className="text-xs">
              {ar ? "المخزن" : "Store"}
            </Label>
            <select
              id="reorder-store"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="h-9 rounded-md border border-border bg-card px-3 text-[12.5px] text-muted-foreground"
            >
              <option value="">{ar ? "كل المخازن" : "All stores"}</option>
              {(locations.data?.data ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {ar && l.nameAr ? l.nameAr : l.name}
                </option>
              ))}
            </select>
          </div>
        }
        loading={suggestions.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={6}
        empty={
          <EmptyState
            title={
              ar ? "لا يوجد صنف تحت حده الأدنى" : "Nothing is below its minimum"
            }
            description={
              ar
                ? "يظهر الصنف هنا عندما ينزل رصيده عن الحد الأدنى المسجل على بطاقته."
                : "An item shows here once its stock falls below the minimum on its card."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="w-10 px-4 py-2" />
              <th className="px-4 py-2 text-start">{ar ? "الصنف" : "Item"}</th>
              <th className="px-4 py-2 text-end">
                {ar ? "الرصيد" : "On hand"}
              </th>
              <th className="px-4 py-2 text-end">
                {ar ? "الحد الأدنى" : "Minimum"}
              </th>
              <th className="px-4 py-2 text-end">
                {ar ? "الكمية المقترحة" : "Suggested"}
              </th>
              <th className="px-4 py-2 text-end">{ar ? "القيمة" : "Value"}</th>
              <th className="px-4 py-2 text-start">
                {ar ? "الحالة" : "Status"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const name = ar && row.nameAr ? row.nameAr : row.name;
              return (
                <tr key={row.itemId} className="border-t">
                  <td className="px-4 py-2">
                    <input
                      type="checkbox"
                      aria-label={ar ? `اختيار ${name}` : `Pick ${name}`}
                      checked={!row.onOpenRequest && !skipped.has(row.itemId)}
                      disabled={row.onOpenRequest || !canRaise}
                      onChange={(e) =>
                        setSkipped((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.delete(row.itemId);
                          else next.add(row.itemId);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td className="px-4 py-2">
                    <div className="font-medium">{name}</div>
                    <div className="text-xs text-muted-foreground">
                      {row.code}
                    </div>
                  </td>
                  <td className="px-4 py-2 text-end tabular-nums text-status-rejected-text">
                    {row.onHand} {row.unit}
                  </td>
                  <td className="px-4 py-2 text-end tabular-nums">
                    {row.minLevel}
                  </td>
                  <td className="px-4 py-2 text-end tabular-nums">
                    {row.suggestedQuantity}
                  </td>
                  <td className="px-4 py-2 text-end tabular-nums">
                    {money(row.suggestedValue)}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {row.onOpenRequest ? (
                      <Link
                        href={requestsHref}
                        className="text-primary hover:underline"
                      >
                        {ar ? "على طلب شراء مفتوح" : "On an open request"}
                      </Link>
                    ) : ar ? (
                      "يحتاج شراء"
                    ) : (
                      "To buy"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}
