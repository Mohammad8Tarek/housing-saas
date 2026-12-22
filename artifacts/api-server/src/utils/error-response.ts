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
  floorId: { en: "Floor", ar: "الطابق" },
  propertyId: { en: "Property", ar: "الفندق" },
  profileId: { en: "Resident", ar: "الساكن" },
  billingPeriod: { en: "Billing period", ar: "مدة الاشتراك" },
  employmentType: { en: "Employment type", ar: "نوع التعيين" },
  leaveType: { en: "Leave type", ar: "نوع الإجازة" },
  kind: { en: "Type", ar: "النوع" },
  status: { en: "Status", ar: "الحالة" },
  date: { en: "Date", ar: "التاريخ" },
  startDate: { en: "Start date", ar: "تاريخ البداية" },
  endDate: { en: "End date", ar: "تاريخ النهاية" },
  description: { en: "Description", ar: "الوصف" },
  title: { en: "Title", ar: "العنوان" },
  content: { en: "Content", ar: "المحتوى" },
  capacity: { en: "Capacity", ar: "السعة" },
  floorNumber: { en: "Floor number", ar: "رقم الطابق" },
  roomNumber: { en: "Room number", ar: "رقم الغرفة" },
  roomType: { en: "Room type", ar: "نوع الغرفة" },
  gender: { en: "Gender", ar: "النوع" },
  hireDate: { en: "Hire date", ar: "تاريخ التعيين" },
  dateOfBirth: { en: "Date of birth", ar: "تاريخ الميلاد" },
  contractEndDate: { en: "Contract end date", ar: "تاريخ انتهاء العقد" },
  checkInDate: { en: "Check-in date", ar: "تاريخ الوصول" },
  checkOutDate: { en: "Check-out date", ar: "تاريخ المغادرة" },
  expectedCheckOutDate: {
    en: "Expected check-out date",
    ar: "تاريخ المغادرة المتوقع",
  },
  checkOutReason: { en: "Check-out reason", ar: "سبب المغادرة" },
  transferDate: { en: "Transfer date", ar: "تاريخ النقل" },
  expectedFrom: { en: "From", ar: "من تاريخ" },
  expectedTo: { en: "To", ar: "إلى تاريخ" },
  guestsCount: { en: "Number of guests", ar: "عدد الضيوف" },
  problemType: { en: "Problem type", ar: "نوع المشكلة" },
  priority: { en: "Priority", ar: "الأولوية" },
  dueDate: { en: "Due date", ar: "تاريخ الاستحقاق" },
  amount: { en: "Amount", ar: "المبلغ" },
  fullNameAr: { en: "Arabic name", ar: "الاسم بالعربي" },
  fullNameEn: { en: "English name", ar: "الاسم بالإنجليزي" },
  startTime: { en: "Start time", ar: "وقت البداية" },
  endTime: { en: "End time", ar: "وقت النهاية" },
  workDate: { en: "Day", ar: "اليوم" },
  baseSalary: { en: "Base salary", ar: "المرتب الأساسي" },
  contractNo: { en: "Contract number", ar: "رقم العقد" },
  employeeId: { en: "Member", ar: "المشترك" },
  memberId: { en: "Club member", ar: "عضو النادي" },
  tierId: { en: "Membership tier", ar: "نوع العضوية" },
  outletId: { en: "Outlet", ar: "المنفذ" },
  supplierId: { en: "Supplier", ar: "المورد" },
  itemId: { en: "Item", ar: "الصنف" },
  locationId: { en: "Store", ar: "المخزن" },
  accountId: { en: "Account", ar: "الحساب" },
  items: { en: "Lines", ar: "البنود" },
  lines: { en: "Lines", ar: "البنود" },
  price: { en: "Price", ar: "السعر" },
  unitCost: { en: "Unit cost", ar: "تكلفة الوحدة" },
  unitPrice: { en: "Unit price", ar: "سعر الوحدة" },
  paymentMethod: { en: "Payment method", ar: "طريقة الدفع" },
  period: { en: "Month", ar: "الشهر" },
  entryDate: { en: "Entry date", ar: "تاريخ القيد" },
  reason: { en: "Reason", ar: "السبب" },
  titleAr: { en: "Arabic title", ar: "العنوان بالعربي" },
  titleEn: { en: "English title", ar: "العنوان بالإنجليزي" },
  fullName: { en: "Full name", ar: "الاسم الكامل" },
  invoiceNumber: { en: "Invoice number", ar: "رقم الفاتورة" },
  invoiceDate: { en: "Invoice date", ar: "تاريخ الفاتورة" },
  minLevel: { en: "Minimum level", ar: "الحد الأدنى" },
  maxLevel: { en: "Maximum level", ar: "الحد الأقصى" },
  dayOfWeek: { en: "Day of the week", ar: "يوم الأسبوع" },
  quantity: { en: "Quantity", ar: "الكمية" },
  code: { en: "Code", ar: "الكود" },
  nameAr: { en: "Arabic name", ar: "الاسم بالعربي" },
  nameEn: { en: "English name", ar: "الاسم بالإنجليزي" },
};

export function fieldLabel(field: string, ar: boolean): string {
  return FIELD_LABELS[field]?.[ar ? "ar" : "en"] ?? field;
}

export function formatZodError(error: ZodError, ar: boolean): string {
  const first = error.issues[0];
  if (!first) return ar ? "بيانات غير صالحة" : "Invalid input";

  // A rule of our own (entry-forms.ts) carries its sentence in both languages.
  const own = (first as { params?: { ar?: string } }).params?.ar;
  if (first.code === "custom" && own) return ar ? own : first.message;

  // companions.0.name is still a name: the last word of the path labels it.
  const field = [...first.path].reverse().find((k) => typeof k === "string");
  const label = fieldLabel(String(field ?? ""), ar);

  // Zod 4 issue shape: invalid_type carries `input`, too_small carries
  // `origin`, string-format failures are `invalid_format` with `format`,
  // and enum failures are `invalid_value` with `values`.
  switch (first.code) {
    case "invalid_type":
      // Zod 4 leaves the value out of the issue; only its message names it.
      if (/received (undefined|null|NaN)/.test(first.message)) {
        return ar ? `لازم تملا خانة «${label}»` : `${label} is required`;
      }
      return ar ? `خانة «${label}» مش مظبوطة` : `Invalid ${label}`;
    case "too_small":
      if ((first as any).origin === "string" && (first as any).minimum === 1) {
        return ar ? `لازم تملا خانة «${label}»` : `${label} is required`;
      }
      if ((first as any).origin === "string") {
        return ar
          ? `${label} يجب أن يكون ${(first as any).minimum} أحرف على الأقل`
          : `${label} must be at least ${(first as any).minimum} characters`;
      }
      if ((first as any).inclusive === false) {
        return ar
          ? `${label}: لازم تكون القيمة أكبر من ${(first as any).minimum}`
          : `${label} must be more than ${(first as any).minimum}`;
      }
      return ar
        ? `${label}: أقل قيمة مسموحة ${(first as any).minimum}`
        : `${label}: the lowest allowed value is ${(first as any).minimum}`;
    case "too_big":
      if ((first as any).origin !== "string") {
        return ar
          ? `${label}: أكبر قيمة مسموحة ${(first as any).maximum}`
          : `${label}: the highest allowed value is ${(first as any).maximum}`;
      }
      return ar
        ? `${label} يجب أن يكون ${(first as any).maximum} أحرف كحد أقصى`
        : `${label} must be at most ${(first as any).maximum} characters`;
    case "invalid_format":
      if ((first as any).format === "email") {
        return ar ? "البريد الإلكتروني غير صالح" : "Invalid email address";
      }
      return ar ? `خانة «${label}» مش مظبوطة` : `Invalid ${label}`;
    case "invalid_union":
    case "invalid_value":
      return ar
        ? `القيمة دي مش من اختيارات «${label}»`
        : `Invalid ${label} value`;
    default:
      return first.message || (ar ? `خطأ في ${label}` : `Error in ${label}`);
  }
}

/** The JSON body of every "what you typed is not valid" answer. */
export function badInput(error: ZodError) {
  const messageEn = formatZodError(error, false);
  const messageAr = formatZodError(error, true);
  return { success: false, error: messageEn, messageEn, messageAr };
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
