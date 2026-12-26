/**
 * Procurement UI — shared pieces.
 *
 * Every procurement screen talks to /api/procurement and needs the same three
 * things: the property id the user is looking at, a money formatter, and the
 * status chip. They live here so the requests, orders and invoices screens stay
 * about their own work.
 */
import { customFetch } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { StatusChip } from "@/components/ui/status-chip";
import { useProperty } from "@/context/PropertyContext";

export type PropertyScope = number | undefined;

/** The active property id, as the rest of the app reads it. */
export function useActivePropertyId(): PropertyScope {
  const { activePropertyId } = useProperty() as { activePropertyId?: unknown };
  const numeric = Number(activePropertyId);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function withProperty(path: string, propertyId?: number): string {
  if (!propertyId) return path;
  return path.includes("?")
    ? `${path}&propertyId=${propertyId}`
    : `${path}?propertyId=${propertyId}`;
}

export async function apiGet<T>(path: string, propertyId?: number): Promise<T> {
  return customFetch<T>(withProperty(path, propertyId));
}

export async function apiSend<T>(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  body: unknown,
  propertyId?: number,
): Promise<T> {
  return customFetch<T>(withProperty(path, propertyId), {
    method,
    body: JSON.stringify(body ?? {}),
  });
}

export function money(value: unknown, currency = "EGP"): string {
  const n = Number(value ?? 0);
  const formatted = new Intl.NumberFormat("en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
  return `${formatted} ${currency}`;
}

export function StatusBadge({ status, ar }: { status: string; ar: boolean }) {
  const labels: Record<string, [string, string]> = {
    draft: ["Draft", "مسودة"],
    submitted: ["Awaiting approval", "بانتظار الاعتماد"],
    approved: ["Approved", "معتمد"],
    rejected: ["Rejected", "مرفوض"],
    converted: ["Ordered", "تحول لأمر شراء"],
    cancelled: ["Cancelled", "ملغي"],
    issued: ["Issued", "صادر"],
    partially_received: ["Part received", "استلام جزئي"],
    received: ["Received", "تم الاستلام"],
    recorded: ["Recorded", "مسجلة"],
    partially_paid: ["Part paid", "مدفوعة جزئياً"],
    paid: ["Paid", "مدفوعة"],
    active: ["Active", "نشط"],
    inactive: ["Inactive", "موقوف"],
  };
  const [en, arLabel] = labels[status] ?? [status, status];
  return <StatusChip status={status} label={ar ? arLabel : en} />;
}

export type CostCenter = {
  id: number;
  code: string;
  name: string;
  nameAr: string;
  status: string;
};

export function useCostCenters(propertyId?: number) {
  return useQuery({
    queryKey: ["/api/suppliers/cost-centers", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: CostCenter[] }>(
        "/api/suppliers/cost-centers",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });
}

export type Supplier = {
  id: number;
  code: string;
  name: string;
  nameAr: string;
  category: string;
  contactName: string;
  phone: string;
  email: string;
  currency: string;
  paymentTermsDays: number;
  costCenterId: number | null;
  costCenterName: string | null;
  status: string;
  notes: string;
};

export function useSuppliers(propertyId?: number) {
  return useQuery({
    queryKey: ["/api/suppliers", propertyId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: Supplier[];
        pagination: { total: number };
      }>("/api/suppliers/suppliers?limit=200&status=active", propertyId),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });
}

/** Status words for the procurement lists, so a chip never shows the raw code. */
export const ORDER_STATUS_LABELS: Record<string, { ar: string; en: string }> = {
  draft: { ar: "مسودة", en: "Draft" },
  issued: { ar: "صادر", en: "Issued" },
  partially_received: { ar: "مستلم جزئياً", en: "Part received" },
  received: { ar: "مستلم", en: "Received" },
  cancelled: { ar: "ملغي", en: "Cancelled" },
};

export const REQUEST_STATUS_LABELS: Record<string, { ar: string; en: string }> =
  {
    draft: { ar: "مسودة", en: "Draft" },
    submitted: { ar: "مقدم", en: "Submitted" },
    approved: { ar: "معتمد", en: "Approved" },
    rejected: { ar: "مرفوض", en: "Rejected" },
    converted: { ar: "تحول لأمر شراء", en: "Converted to PO" },
    cancelled: { ar: "ملغي", en: "Cancelled" },
  };

export const INVOICE_STATUS_LABELS: Record<string, { ar: string; en: string }> =
  {
    recorded: { ar: "مسجلة", en: "Recorded" },
    partially_paid: { ar: "مدفوعة جزئياً", en: "Part paid" },
    paid: { ar: "مدفوعة", en: "Paid" },
    void: { ar: "ملغاة", en: "Void" },
  };

export function procurementStatusLabel(
  map: Record<string, { ar: string; en: string }>,
  status: string,
  ar: boolean,
): string {
  const label = map[String(status || "").toLowerCase()];
  if (!label) return status;
  return ar ? label.ar : label.en;
}

export type StoreItemOption = {
  id: number;
  code: string;
  name: string;
  nameAr: string;
  unit: string;
  unitCost: string;
};

/** The store's items, for the lines of a purchase that end up on its shelves. */
export function useStoreItems(enabled: boolean) {
  const propertyId = useActivePropertyId();
  return useQuery({
    queryKey: ["/api/inventory/items", "options", propertyId],
    queryFn: () =>
      apiGet<{ data: StoreItemOption[] }>(
        "/api/inventory/items?status=active",
        propertyId,
      ),
    enabled: enabled && !!propertyId,
    staleTime: 60_000,
    retry: false,
  });
}

export function StoreItemSelect({
  value,
  onChange,
  options,
  ar,
  className = "",
}: {
  value: string;
  onChange: (id: string) => void;
  options: StoreItemOption[];
  ar: boolean;
  className?: string;
}) {
  return (
    <select
      aria-label={ar ? "صنف المخزن" : "Store item"}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`h-9 w-full rounded-md border border-input bg-background px-2 text-xs ${className}`}
    >
      <option value="">
        {ar ? "لا يدخل المخزن" : "Does not go into the store"}
      </option>
      {options.map((item) => (
        <option key={item.id} value={item.id}>
          {item.code} · {ar && item.nameAr ? item.nameAr : item.name}
        </option>
      ))}
    </select>
  );
}
