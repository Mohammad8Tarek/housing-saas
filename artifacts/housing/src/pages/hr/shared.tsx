/**
 * HR UI — shared pieces.
 *
 * Every HR screen talks to /api/hr and needs the same things: the active
 * property, a money formatter, the Arabic labels for the fixed vocabularies and
 * the status chip. They live here so the employee list, the employee page, the
 * attendance board and the payroll screens stay about their own work.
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
  return n.toLocaleString("en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const EMPLOYEE_STATUS: Record<string, { ar: string; en: string }> = {
  active: { ar: "نشط", en: "Active" },
  on_leave: { ar: "في إجازة", en: "On leave" },
  suspended: { ar: "موقوف", en: "Suspended" },
  terminated: { ar: "منتهي الخدمة", en: "Terminated" },
};

export const EMPLOYMENT_TYPE: Record<string, { ar: string; en: string }> = {
  full_time: { ar: "دوام كامل", en: "Full time" },
  part_time: { ar: "دوام جزئي", en: "Part time" },
  contract: { ar: "بعقد", en: "Contract" },
  seasonal: { ar: "موسمي", en: "Seasonal" },
};

export const LEAVE_TYPE: Record<string, { ar: string; en: string }> = {
  annual: { ar: "سنوية", en: "Annual" },
  sick: { ar: "مرضية", en: "Sick" },
  unpaid: { ar: "بدون راتب", en: "Unpaid" },
  emergency: { ar: "طارئة", en: "Emergency" },
  maternity: { ar: "وضع", en: "Maternity" },
  hajj: { ar: "حج", en: "Hajj" },
};

export const LEAVE_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: "بانتظار الموافقة", en: "Pending" },
  approved: { ar: "معتمدة", en: "Approved" },
  rejected: { ar: "مرفوضة", en: "Rejected" },
  cancelled: { ar: "ملغاة", en: "Cancelled" },
};

export const ATTENDANCE_STATUS: Record<string, { ar: string; en: string }> = {
  present: { ar: "حاضر", en: "Present" },
  absent: { ar: "غائب", en: "Absent" },
  late: { ar: "متأخر", en: "Late" },
  leave: { ar: "إجازة", en: "Leave" },
  holiday: { ar: "عطلة", en: "Holiday" },
  remote: { ar: "عن بعد", en: "Remote" },
};

export const PAYROLL_STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: "مسودة", en: "Draft" },
  approved: { ar: "معتمد", en: "Approved" },
  paid: { ar: "مدفوع", en: "Paid" },
};

export const CONTRACT_STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: "مسودة", en: "Draft" },
  active: { ar: "ساري", en: "Active" },
  expired: { ar: "منتهي", en: "Expired" },
  terminated: { ar: "ملغي", en: "Terminated" },
};

export type Employee = {
  id: number;
  code: string;
  fullNameAr: string;
  fullNameEn: string;
  phone: string;
  nationalId: string;
  departmentId: number | null;
  departmentNameAr: string | null;
  departmentNameEn: string | null;
  jobTitleAr: string;
  jobTitleEn: string;
  employmentType: string;
  hireDate: string;
  status: string;
  baseSalary: string;
  housingAllowance: string;
  transportAllowance: string;
  insured?: boolean;
  insurableWage?: string | null;
  annualLeaveDays: number;
  email?: string;
  address?: string;
  // the personnel file
  nationalIdExpiry?: string | null;
  birthDate?: string | null;
  gender?: string;
  nationality?: string;
  maritalStatus?: string;
  phoneSecondary?: string;
  personalEmail?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  managerId?: number | null;
  contractStartDate?: string | null;
  contractEndDate?: string | null;
  workPermitNumber?: string;
  workPermitExpiry?: string | null;
  residencyNumber?: string;
  residencyExpiry?: string | null;
  bankName?: string;
  bankAccountNumber?: string;
  bankIban?: string;
};

export type Department = {
  id: number;
  code: string;
  nameAr: string;
  nameEn: string;
  costCenter: string;
  managerEmployeeId: number | null;
  isActive: boolean;
  headcount: number;
};

export type HrSummary = {
  employees: {
    active: number;
    onLeave: number;
    total: number;
    monthlyPayroll: number;
  };
  departments: number;
  leave: { pending: number; approvedThisMonth: number };
  attendance: { presentToday: number; absentToday: number; lateToday: number };
  lastPayrollRun: {
    period: string;
    status: string;
    totalNet: string;
    employeeCount: number;
  } | null;
  byDepartment: {
    departmentId: number;
    nameAr: string;
    nameEn: string;
    headcount: number;
  }[];
};
