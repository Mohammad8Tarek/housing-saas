/**
 * One name for every page, in both languages.
 *
 * The sidebar, the page heading and the quick search all read from here, so a
 * page can no longer be called one thing in the menu and another once it opens.
 * No two pages may share a name in either language: the unit test checks it.
 */
export const PAGE_NAMES = {
  dashboard: { ar: "لوحة القيادة", en: "Dashboard" },

  arrivals: { ar: "الوصول", en: "Arrivals" },
  departures: { ar: "المغادرة", en: "Departures" },
  guestsInHouse: { ar: "النزلاء الحاليون", en: "In-House Guests" },
  roomAssignment: { ar: "تعيين الغرف", en: "Room Assignment" },
  manageReservations: { ar: "إدارة الحجوزات", en: "Manage Reservations" },
  guestBilling: { ar: "حسابات النزلاء", en: "Guest Billing" },
  availability: { ar: "المتاح والأسعار", en: "Availability & Prices" },
  rates: { ar: "الأسعار والباقات", en: "Rates & Packages" },
  endOfDay: { ar: "إدارة نهاية اليوم", en: "End of Day" },
  businessDate: { ar: "يوم العمل والإغلاق", en: "Business Date" },
  endOfDayReports: { ar: "تقارير نهاية اليوم", en: "End of Day Reports" },

  housing: { ar: "إدارة السكن", en: "Housing Management" },
  residents: { ar: "دليل السكان", en: "Residents" },
  reservations: { ar: "الحجوزات والتسكين", en: "Reservations & Housing" },
  residentsInHouse: { ar: "المقيمون بالسكن", en: "Residents In House" },
  assignRoom: { ar: "تسكين في غرفة", en: "Assign a Room" },
  housingHistory: { ar: "سجل التسكين", en: "Housing History" },
  hostingRequests: { ar: "طلبات الاستضافة", en: "Hosting Requests" },
  guestHosting: { ar: "تسكين الضيوف", en: "Guest Hosting" },
  gate: { ar: "بوابة السكن", en: "Housing Gate" },

  housekeeping: { ar: "التدبير المنزلي", en: "Housekeeping" },
  maintenance: { ar: "الصيانة والبلاغات", en: "Maintenance & Tickets" },
  housekeepingOrders: { ar: "طلبات النظافة", en: "Housekeeping Orders" },

  suppliers: { ar: "دليل الموردين", en: "Supplier Directory" },
  costCentres: { ar: "مراكز التكلفة", en: "Cost Centres" },
  purchaseRequests: { ar: "طلبات الشراء", en: "Purchase Requests" },
  purchaseOrders: { ar: "أوامر الشراء", en: "Purchase Orders" },
  supplierInvoices: { ar: "فواتير الموردين", en: "Supplier Invoices" },
  threeWayMatch: { ar: "المطابقة الثلاثية", en: "Three-Way Match" },
  inventory: { ar: "نظرة على المخزون", en: "Inventory Overview" },
  inventoryItems: { ar: "أصناف المخزون", en: "Inventory Items" },
  stores: { ar: "المخازن", en: "Stores" },
  storeRequisitions: { ar: "طلبات الصرف", en: "Store Requisitions" },
  reorder: { ar: "أصناف تحتاج شراء", en: "Items to Reorder" },
  stockLedger: { ar: "سجل حركة المخزون", en: "Stock Ledger" },

  members: { ar: "المشتركون", en: "Members" },
  departments: { ar: "الإدارات", en: "Departments" },
  attendance: { ar: "الحضور والانصراف", en: "Attendance" },
  payroll: { ar: "الرواتب", en: "Payroll" },

  sports: { ar: "الأنشطة الرياضية", en: "Sports Activities" },
  clubMembers: { ar: "أعضاء النادي", en: "Club Members" },
  membershipTiers: { ar: "أنواع العضوية", en: "Membership Tiers" },

  posBoard: { ar: "لوحة الصالة", en: "POS Board" },
  menus: { ar: "المنافذ والقوائم", en: "Outlets & Menus" },

  accounting: {
    ar: "القيود والتقارير المالية",
    en: "Entries & Financial Reports",
  },
  companyAccounts: { ar: "حسابات الشركات والوكلاء", en: "Company Accounts" },
  bankReconciliation: { ar: "مطابقة البنك", en: "Bank Reconciliation" },
  currencies: { ar: "العملات وأسعار الصرف", en: "Currencies" },
  cashShifts: { ar: "وردية الخزينة", en: "Cash Shifts" },
  financialStatements: {
    ar: "كشوف الحسابات والإقفال",
    en: "Statements & Year End",
  },
  chartOfAccounts: { ar: "دليل الحسابات", en: "Chart of Accounts" },

  reports: { ar: "مركز التقارير", en: "Reports Centre" },
  customReports: { ar: "التقارير المخصصة", en: "Custom Reports" },
  activityLog: { ar: "سجل النشاط", en: "Activity Log" },

  users: { ar: "المستخدمون والصلاحيات", en: "Users & Permissions" },
  properties: { ar: "الفنادق", en: "Properties" },
  licenses: { ar: "التراخيص والتفعيل", en: "Licences & Activation" },
  portal: { ar: "بوابة المقيمين", en: "Resident Portal" },
  settings: { ar: "الإعدادات", en: "Settings" },
} as const satisfies Record<string, { ar: string; en: string }>;

export type PageKey = keyof typeof PAGE_NAMES;

export function pageName(page: PageKey, ar: boolean): string {
  return PAGE_NAMES[page][ar ? "ar" : "en"];
}
