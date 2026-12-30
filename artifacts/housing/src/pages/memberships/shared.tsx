/**
 * Memberships UI — shared pieces.
 *
 * Every memberships screen talks to /api/memberships and needs the same three
 * things: the active property, a money formatter and the status chip. They live
 * here so the member list, the member page and the tiers screen stay about
 * their own work.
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
  const n = Number(value ?? 0);
  return n.toLocaleString("en-EG", { maximumFractionDigits: 2 });
}

export type Tier = {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  kind: string;
  price: string;
  billingPeriod: string;
  maxFamilyMembers: number;
  includesActivities: boolean;
  discountPercent: string;
  freezeDaysPerYear: number;
  isActive: boolean;
  sortOrder: number;
};

export type Subscription = {
  id: number;
  subscriptionNumber: string | null;
  tierId: number;
  tierNameEn: string;
  tierNameAr: string;
  startDate: string;
  endDate: string;
  price: string;
  paidAmount: string;
  status: string;
  freezeStart: string | null;
  freezeEnd: string | null;
  freezeReason: string;
  frozenDaysUsed: number;
  renewedFromId: number | null;
};

export type Card = {
  id: number;
  cardNumber: string;
  memberId: number;
  subscriptionId: number | null;
  issuedAt: string;
  expiresAt: string;
  status: string;
  notes: string;
};

export type Member = {
  id: number;
  memberNumber: string | null;
  fullNameAr: string;
  fullNameEn: string;
  memberKind: string;
  phone: string;
  email: string;
  nationalId: string;
  address: string;
  companyName: string;
  joinDate: string;
  status: string;
  notes: string;
  /** The live subscription, the only one whose tier and end date may show. */
  subscription: Subscription | null;
  /** The newest subscription of any status, so a lapsed one is not lost. */
  lastSubscription?: Subscription | null;
};

export type FamilyMember = {
  id: number;
  memberId: number;
  fullNameAr: string;
  fullNameEn: string;
  relation: string;
  birthDate: string | null;
  nationalId: string;
  isActive: boolean;
};

export type MemberDetail = {
  member: Member;
  family: FamilyMember[];
  subscriptions: Subscription[];
  cards: Card[];
};

export const KIND_LABELS: Record<string, { en: string; ar: string }> = {
  individual: { en: "Individual", ar: "فردي" },
  family: { en: "Family", ar: "عائلي" },
  corporate: { en: "Corporate", ar: "شركات" },
};

export const PERIOD_LABELS: Record<string, { en: string; ar: string }> = {
  monthly: { en: "Monthly", ar: "شهري" },
  quarterly: { en: "Quarterly", ar: "ربع سنوي" },
  semi_annual: { en: "Semi-annual", ar: "نصف سنوي" },
  annual: { en: "Annual", ar: "سنوي" },
};

export const MEMBER_STATUS_LABELS: Record<string, { en: string; ar: string }> =
  {
    active: { en: "Active", ar: "نشط" },
    frozen: { en: "Frozen", ar: "مجمّد" },
    expired: { en: "Expired", ar: "منتهي" },
    cancelled: { en: "Cancelled", ar: "ملغي" },
  };

/** Card standing, in the words the front desk uses. */
export const CARD_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  active: { en: "Active", ar: "سارية" },
  blocked: { en: "Blocked", ar: "موقوفة" },
  lost: { en: "Lost", ar: "مفقودة" },
  replaced: { en: "Replaced", ar: "مستبدلة" },
};
