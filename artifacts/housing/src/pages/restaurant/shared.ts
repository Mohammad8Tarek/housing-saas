/**
 * Restaurant UI — shared pieces: the property scope, the fetch helpers and the
 * labels for the statuses the POS moves through.
 */
import { customFetch } from "@workspace/api-client-react";
import { useProperty } from "@/context/PropertyContext";

export function useActivePropertyId(): number | undefined {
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
  } as RequestInit);
}

export function money(value: string | number | null | undefined): string {
  return Number(value ?? 0).toLocaleString("en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export type Outlet = {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  kind: string;
  revenueCentre: string;
  serviceChargePercent: string;
  taxPercent: string;
  storeLocationId: number | null;
  isActive: boolean;
};

export type MenuItem = {
  id: number;
  outletId: number;
  categoryId: number | null;
  code: string;
  nameAr: string;
  nameEn: string;
  price: string;
  cost: string;
  /** what the recipe costs today; null without one */
  recipeCost: string | null;
  itemKind: string;
  isAvailable: boolean;
  isActive: boolean;
};

export type MenuCategory = {
  id: number;
  outletId: number;
  nameAr: string;
  nameEn: string;
  sortOrder: number;
};

export type DiningTable = {
  id: number;
  outletId: number;
  code: string;
  seats: number;
  status: string;
  isActive: boolean;
};

export type CheckRow = {
  id: number;
  checkNumber: string | null;
  outletId: number;
  outletNameAr: string;
  outletNameEn: string;
  tableId: number | null;
  tableCode: string | null;
  serviceKind: string;
  guests: number;
  memberId: number | null;
  memberNameAr: string | null;
  memberNameEn: string | null;
  roomLabel: string;
  waiterName: string;
  status: string;
  subtotal: string;
  discountAmount: string;
  serviceCharge: string;
  taxAmount: string;
  total: string;
  paymentMethod: string;
  openedAt: string;
  settledAt: string | null;
  lines: number;
};

export type CheckLine = {
  id: number;
  checkId: number;
  menuItemId: number | null;
  nameAr: string;
  nameEn: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  notes: string;
  status: string;
};

export const CHECK_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  open: { en: "Open", ar: "مفتوحة" },
  settled: { en: "Settled", ar: "مسدَّدة" },
  void: { en: "Void", ar: "ملغاة" },
};

export const TABLE_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  free: { en: "Free", ar: "فارغة" },
  occupied: { en: "Occupied", ar: "مشغولة" },
  reserved: { en: "Reserved", ar: "محجوزة" },
  cleaning: { en: "Cleaning", ar: "تحت التنظيف" },
};

export const OUTLET_KINDS: Record<string, { en: string; ar: string }> = {
  restaurant: { en: "Restaurant", ar: "مطعم" },
  bar: { en: "Bar", ar: "بار" },
  cafe: { en: "Café", ar: "كافيه" },
  room_service: { en: "Room service", ar: "خدمة الغرف" },
  banquet: { en: "Banquet", ar: "قاعات" },
};

export const PAYMENT_METHODS: Record<string, { en: string; ar: string }> = {
  cash: { en: "Cash", ar: "نقدي" },
  card: { en: "Card", ar: "بطاقة" },
  room_charge: { en: "Room charge", ar: "على الغرفة" },
  member_account: { en: "Member account", ar: "حساب عضو" },
  complimentary: { en: "Complimentary", ar: "مجاني" },
};
