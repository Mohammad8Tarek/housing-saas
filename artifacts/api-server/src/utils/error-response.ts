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
  propertyId: { en: "Property", ar: "الفرع" },
  profileId: { en: "Profile", ar: "الموظف" },
  status: { en: "Status", ar: "الحالة" },
  date: { en: "Date", ar: "التاريخ" },
  startDate: { en: "Start date", ar: "تاريخ البداية" },
  endDate: { en: "End date", ar: "تاريخ النهاية" },
  description: { en: "Description", ar: "الوصف" },
  title: { en: "Title", ar: "العنوان" },
  content: { en: "Content", ar: "المحتوى" },
  actualCheckIn: { en: "Actual check-in", ar: "تاريخ الدخول الفعلي" },
  actualCheckOut: { en: "Actual check-out", ar: "تاريخ الخروج الفعلي" },
  checkInDate: { en: "Check-in date", ar: "تاريخ الدخول" },
  checkOutDate: { en: "Check-out date", ar: "تاريخ الخروج" },
  checkIn: { en: "Check-in", ar: "الدخول" },
  checkOut: { en: "Check-out", ar: "الخروج" },
  fromDate: { en: "From date", ar: "من تاريخ" },
  toDate: { en: "To date", ar: "إلى تاريخ" },
  roomNumber: { en: "Room number", ar: "رقم الغرفة" },
  bedNumber: { en: "Bed number", ar: "رقم السرير" },
  guestName: { en: "Guest name", ar: "اسم النزيل" },
  profileName: { en: "Profile name", ar: "اسم الملف" },
  capacity: { en: "Capacity", ar: "السعة" },
  amount: { en: "Amount", ar: "المبلغ" },
  quantity: { en: "Quantity", ar: "الكمية" },
  unitPrice: { en: "Unit price", ar: "سعر الوحدة" },
  kind: { en: "Kind", ar: "النوع" },
  code: { en: "Code", ar: "الكود" },
  type: { en: "Type", ar: "النوع" },
  number: { en: "Number", ar: "الرقم" },
  notes: { en: "Notes", ar: "الملاحظات" },
  reason: { en: "Reason", ar: "السبب" },
  comment: { en: "Comment", ar: "التعليق" },
  currentPassword: { en: "Current password", ar: "كلمة المرور الحالية" },
  newPassword: { en: "New password", ar: "كلمة المرور الجديدة" },
  confirmPassword: { en: "Password confirmation", ar: "تأكيد كلمة المرور" },
  page: { en: "Page", ar: "الصفحة" },
  limit: { en: "Page size", ar: "عدد السجلات" },
  titleAr: { en: "Title (Arabic)", ar: "العنوان بالعربية" },
  titleEn: { en: "Title (English)", ar: "العنوان بالإنجليزية" },
  nameAr: { en: "Name (Arabic)", ar: "الاسم بالعربية" },
  nameEn: { en: "Name (English)", ar: "الاسم بالإنجليزية" },
  fullNameAr: { en: "Full name (Arabic)", ar: "الاسم الكامل بالعربية" },
  respondentKey: { en: "Respondent", ar: "بيانات المستجيب" },
  activityId: { en: "Activity", ar: "النشاط" },
  memberId: { en: "Member", ar: "العضو" },
  outletId: { en: "Outlet", ar: "المنفذ" },
  tierId: { en: "Tier", ar: "الشريحة" },
  employeeId: { en: "Employee", ar: "رقم الموظف" },
  clockNumber: { en: "Clock number", ar: "رقم البصمة" },
  fileName: { en: "File name", ar: "اسم الملف" },
  fileType: { en: "File type", ar: "نوع الملف" },
  fileData: { en: "File data", ar: "بيانات الملف" },
  hireDate: { en: "Hire date", ar: "تاريخ التعيين" },
  contractNo: { en: "Contract number", ar: "رقم العقد" },
  expiresAt: { en: "Expiry date", ar: "تاريخ الانتهاء" },
  workDate: { en: "Work date", ar: "تاريخ العمل" },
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

/**
 * The language a response should speak.
 *
 * The web app is bilingual, but a browser's Accept-Language says what the
 * person reads the web in, not what the app is set to, so an Arabic screen in
 * an English browser used to get English refusals. An explicit app language -
 * a `lang` query parameter or an `x-app-language` header - wins over the
 * header, and the header stays the fallback for anything that sends nothing.
 */
export function requestLanguage(req: {
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
}): "ar" | "en" {
  const raw = req.query?.lang ?? req.headers?.["x-app-language"];
  const explicit = (Array.isArray(raw) ? raw[0] : (raw ?? ""))
    .toString()
    .toLowerCase();
  if (explicit.startsWith("ar")) return "ar";
  if (explicit.startsWith("en")) return "en";

  const header = String(req.headers?.["accept-language"] ?? "").toLowerCase();
  return header.startsWith("ar") ? "ar" : "en";
}

export function wantsArabic(req: {
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
}): boolean {
  return requestLanguage(req) === "ar";
}

/**
 * A validation failure as the two things a screen needs: one plain sentence in
 * the app's language, and the same in English. The raw issue list rides along
 * in `details` for anything that wants it, instead of being dumped into the
 * message as a wall of braces.
 */
export function zodErrorFields(
  err: unknown,
  _req: { query?: Record<string, unknown>; headers?: Record<string, unknown> },
  key: "error" | "message" = "error",
): Record<string, unknown> {
  const zodErr = err as ZodError;
  return {
    [key]: formatZodError(zodErr, true),
    [`${key}En`]: formatZodError(zodErr, false),
    details: (err as { issues?: unknown[] })?.issues ?? [],
  };
}
