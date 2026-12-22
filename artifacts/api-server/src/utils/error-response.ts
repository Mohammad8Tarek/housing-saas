import { ZodError } from "zod";

const FIELD_LABELS: Record<string, { en: string; ar: string }> = {
  username: { en: "Username", ar: "اسم المستخدم" },
  password: { en: "Password", ar: "كلمة المرور" },
  email: { en: "Email", ar: "البريد الإلكتروني" },
  phone: { en: "Phone", ar: "الهاتف" },
  nationalId: { en: "National ID", ar: "الرقم القومي" },
  firstName: { en: "First name", ar: "الاسم الأول" },
  lastName: { en: "Last name", ar: "اسم العائلة" },
  name: { en: "Name", ar: "الاسم" },
  role: { en: "Role", ar: "الدور" },
  roomId: { en: "Room", ar: "الغرفة" },
  buildingId: { en: "Building", ar: "المبنى" },
  floorId: { en: "Floor", ar: "الدور" },
  propertyId: { en: "Property", ar: "الفندق" },
  profileId: { en: "Profile", ar: "الساكن" },
  status: { en: "Status", ar: "الحالة" },
  date: { en: "Date", ar: "التاريخ" },
  startDate: { en: "Start date", ar: "تاريخ البداية" },
  endDate: { en: "End date", ar: "تاريخ النهاية" },
  description: { en: "Description", ar: "الوصف" },
  title: { en: "Title", ar: "العنوان" },
  content: { en: "Content", ar: "المحتوى" },
};

export function fieldLabel(field: string, ar: boolean): string {
  return FIELD_LABELS[field]?.[ar ? "ar" : "en"] ?? field;
}

export function formatZodError(error: ZodError, ar: boolean): string {
  const first = error.issues[0];
  if (!first) return ar ? "بيانات غير صالحة" : "Invalid input";

  const label = fieldLabel(first.path.join("."), ar);

  // Zod 4 issue shape: invalid_type carries `input`, too_small carries
  // `origin`, string-format failures are `invalid_format` with `format`,
  // and enum failures are `invalid_value` with `values`.
  switch (first.code) {
    case "invalid_type":
      if ((first as any).input === undefined) {
        return ar ? `${label} مطلوب` : `${label} is required`;
      }
      return ar ? `${label} غير صالح` : `Invalid ${label}`;
    case "too_small":
      if ((first as any).origin === "string") {
        return ar
          ? `${label} يجب أن يكون ${(first as any).minimum} أحرف على الأقل`
          : `${label} must be at least ${(first as any).minimum} characters`;
      }
      return ar ? `قيمة ${label} صغيرة جداً` : `${label} value is too small`;
    case "too_big":
      return ar
        ? `${label} يجب أن يكون ${(first as any).maximum} أحرف كحد أقصى`
        : `${label} must be at most ${(first as any).maximum} characters`;
    case "invalid_format":
      if ((first as any).format === "email") {
        return ar ? "البريد الإلكتروني غير صالح" : "Invalid email address";
      }
      return ar ? `${label} غير صالح` : `Invalid ${label}`;
    case "invalid_value":
      return ar ? `${label} غير مسموح به` : `Invalid ${label} value`;
    default:
      return first.message || (ar ? `خطأ في ${label}` : `Error in ${label}`);
  }
}
