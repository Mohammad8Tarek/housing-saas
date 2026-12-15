/**
 * Sports UI — shared pieces.
 *
 * The same property scope, fetch helpers and labels the memberships screens
 * use; kept here so a sports screen does not import from another module's
 * folder.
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
    maximumFractionDigits: 2,
  });
}

export const DAYS = [
  { value: 0, en: "Sunday", ar: "الأحد" },
  { value: 1, en: "Monday", ar: "الاثنين" },
  { value: 2, en: "Tuesday", ar: "الثلاثاء" },
  { value: 3, en: "Wednesday", ar: "الأربعاء" },
  { value: 4, en: "Thursday", ar: "الخميس" },
  { value: 5, en: "Friday", ar: "الجمعة" },
  { value: 6, en: "Saturday", ar: "السبت" },
];

export const CATEGORIES: Record<string, { en: string; ar: string }> = {
  fitness: { en: "Fitness", ar: "لياقة" },
  water: { en: "Water", ar: "مائية" },
  court: { en: "Court", ar: "ملاعب" },
  kids: { en: "Kids", ar: "أطفال" },
  wellness: { en: "Wellness", ar: "استشفاء" },
  other: { en: "Other", ar: "أخرى" },
};

export type SportActivity = {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  category: string;
  coachName: string;
  venue: string;
  capacity: number;
  durationMinutes: number;
  memberPrice: string;
  nonMemberPrice: string;
  includedInTiers: boolean;
  status: string;
  isActive: boolean;
  enrolled?: number;
  sessions?: number;
};

export type SportSession = {
  id: number;
  activityId: number;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  venue: string;
  coachName: string;
  capacity: number;
  isActive: boolean;
};

export type SportEnrollment = {
  id: number;
  memberId: number | null;
  memberNumber: string | null;
  memberNameAr: string | null;
  memberNameEn: string | null;
  guestName: string;
  guestPhone: string;
  participantKind: string;
  status: string;
  price: string;
  paidAmount: string;
  enrolledAt: string;
  notes: string;
};

export type MemberLookup = {
  id: number;
  memberNumber: string | null;
  fullNameAr: string;
  fullNameEn: string;
  phone: string;
  status: string;
};

/** Activity standing, in the words a club manager uses. */
export const ACTIVITY_STATUS_LABELS: Record<
  string,
  { en: string; ar: string }
> = {
  planned: { en: "Planned", ar: "مخطط" },
  running: { en: "Running", ar: "جارٍ" },
  paused: { en: "Paused", ar: "متوقف مؤقتاً" },
  ended: { en: "Ended", ar: "منتهي" },
};

/** Enrolment standing. */
export const ENROLMENT_STATUS_LABELS: Record<
  string,
  { en: string; ar: string }
> = {
  enrolled: { en: "Enrolled", ar: "مسجل" },
  cancelled: { en: "Cancelled", ar: "ملغي" },
  completed: { en: "Completed", ar: "مكتمل" },
};

/** Card standing on the member page. */
export const CARD_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  active: { en: "Active", ar: "سارية" },
  blocked: { en: "Blocked", ar: "موقوفة" },
  lost: { en: "Lost", ar: "مفقودة" },
  replaced: { en: "Replaced", ar: "مستبدلة" },
};

/** Attendance marks on the sheet. */
export const ATTENDANCE_STATUS_LABELS: Record<
  string,
  { en: string; ar: string }
> = {
  present: { en: "Present", ar: "حاضر" },
  late: { en: "Late", ar: "متأخر" },
  absent: { en: "Absent", ar: "غائب" },
  excused: { en: "Excused", ar: "بعذر" },
};
