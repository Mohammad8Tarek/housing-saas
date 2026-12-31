export const MODULES = [
  "dashboard",
  "housing",
  "housekeeping",
  "profiles",
  "accommodation",
  "reservations",
  "hosting_requests",
  "guest_hosting",
  "maintenance",
  "reports",
  "users",
  "settings",
  "activity_log",
  "properties",
  "documents",
  "evaluations",
  "portal_content",
  "activities",
  "smart_locks",
  "whatsapp",
  "inventory",
  "workers",
  "hr_sync",
  "portal_notifications",
  "gate",
  "front_office",
  "suppliers",
  "procurement",
  "memberships",
  "sports",
  "restaurant",
  "hr",
  "accounting",
] as const;

export type Module = (typeof MODULES)[number];

export type Action =
  | "view"
  | "create"
  | "edit"
  | "delete"
  | "export"
  | "checkin"
  | "checkout"
  | "approve"
  | "transfer"
  | "reset_password"
  | "manage_permissions"
  | "view_sensitive"
  | "unlock"
  | "override_single_occupancy"
  | "override_vacation"
  | "approve_policy_exception"
  | "view_maintenance"
  | "view_housekeeping"
  | "manage_policies"
  | "manage_organization"
  | "manage_room_types"
  | "manage_security"
  | "manage_email"
  | "config"
  | "assign"
  | "close_day"
  | "receive"
  | "settle"
  | "post"
  | "reverse"
  | "manage_accounts"
  | "close_period"
  | "reopen_period"
  | "repost"
  | "view_salary"
  | "run_payroll"
  | "approve_payroll"
  | "pay_payroll"
  | "issue"
  | "record_invoice"
  | "pay"
  | "void_invoice"
  | "complimentary"
  | "void_item"
  | "void_check"
  | "manage_menu"
  | "post_charge"
  | "collect"
  | "discount"
  | "refund"
  | "void_charge"
  | "close_folio"
  | "manage_rates"
  | "cancel"
  | "manage_tiers"
  | "adjust"
  | "issue_key"
  | "revoke_key";

export const ACTIONS: Action[] = [
  "view",
  "create",
  "edit",
  "delete",
  "export",
  "checkin",
  "checkout",
  "approve",
  "transfer",
  "reset_password",
  "manage_permissions",
  "view_sensitive",
  "unlock",
  "override_single_occupancy",
  "override_vacation",
  "approve_policy_exception",
  "view_maintenance",
  "view_housekeeping",
  "manage_policies",
  "manage_organization",
  "manage_room_types",
  "manage_security",
  "manage_email",
  "config",
  "assign",
  "close_day",
  "receive",
  "settle",
  "post",
  "reverse",
  "manage_accounts",
  "close_period",
  "reopen_period",
  "repost",
  "view_salary",
  "run_payroll",
  "approve_payroll",
  "pay_payroll",
  "issue",
  "record_invoice",
  "pay",
  "void_invoice",
  "complimentary",
  "void_item",
  "void_check",
  "manage_menu",
  "post_charge",
  "collect",
  "discount",
  "refund",
  "void_charge",
  "close_folio",
  "manage_rates",
  "cancel",
  "manage_tiers",
  "adjust",
  "issue_key",
  "revoke_key",
];

export const MODULE_ACTIONS: Record<Module, Action[]> = {
  dashboard: ["view"],
  front_office: [
    "view",
    "edit",
    "post_charge",
    "collect",
    "discount",
    "refund",
    "void_charge",
    "close_folio",
    "manage_rates",
    "close_day",
    "export",
  ],
  suppliers: ["view", "create", "edit", "delete", "export"],
  procurement: [
    "view",
    "create",
    "edit",
    "approve",
    "issue",
    "receive",
    "record_invoice",
    "pay",
    "void_invoice",
    "export",
  ],
  memberships: [
    "view",
    "create",
    "edit",
    "collect",
    "refund",
    "cancel",
    "manage_tiers",
    "delete",
    "export",
  ],
  sports: [
    "view",
    "create",
    "edit",
    "collect",
    "refund",
    "delete",
    "export",
    "assign",
  ],
  restaurant: [
    "view",
    "create",
    "edit",
    "settle",
    "complimentary",
    "void_item",
    "void_check",
    "manage_menu",
    "export",
  ],
  hr: [
    "view",
    "view_salary",
    "create",
    "edit",
    "delete",
    "approve",
    "run_payroll",
    "approve_payroll",
    "pay_payroll",
    "export",
  ],
  accounting: [
    "view",
    "create",
    "delete",
    "post",
    "reverse",
    "manage_accounts",
    "close_period",
    "reopen_period",
    "repost",
    "export",
  ],
  housing: ["view", "create", "edit", "delete", "export"],
  housekeeping: ["view", "create", "edit", "assign", "delete", "export"],
  profiles: [
    "view",
    "create",
    "edit",
    "delete",
    "export",
    "reset_password",
    "view_sensitive",
  ],
  accommodation: [
    "view",
    "create",
    "edit",
    "delete",
    "checkout",
    "transfer",
    "export",
    "override_single_occupancy",
    "override_vacation",
    "approve_policy_exception",
  ],
  reservations: [
    "view",
    "create",
    "edit",
    "checkin",
    "checkout",
    "delete",
    "export",
    "override_single_occupancy",
  ],
  hosting_requests: ["view", "create", "edit", "delete", "approve", "export"],
  guest_hosting: [
    "view",
    "create",
    "edit",
    "approve",
    "checkin",
    "checkout",
    "delete",
    "export",
  ],
  maintenance: [
    "view",
    "view_maintenance",
    "view_housekeeping",
    "create",
    "edit",
    "assign",
    "delete",
    "export",
  ],
  reports: ["view", "export", "create", "edit", "delete", "config"],
  users: [
    "view",
    "create",
    "edit",
    "delete",
    "export",
    "manage_permissions",
    "reset_password",
    "unlock",
  ],
  settings: [
    "view",
    "create",
    "edit",
    "export",
    "manage_policies",
    "manage_organization",
    "manage_room_types",
    "manage_security",
    "manage_email",
    "delete",
  ],
  activity_log: ["view", "export"],
  properties: ["view", "create", "edit", "delete"],
  documents: ["view", "create", "delete", "export"],
  evaluations: ["view", "create", "edit", "delete", "export"],
  portal_content: ["view", "create", "edit", "delete"],
  activities: ["view", "create", "edit", "delete", "export"],
  smart_locks: ["view", "create", "edit", "delete", "issue_key", "revoke_key"],
  whatsapp: ["view", "create", "edit", "export"],
  inventory: [
    "view",
    "create",
    "edit",
    "delete",
    "receive",
    "issue",
    "adjust",
    "transfer",
    "export",
  ],
  workers: ["view", "create", "edit", "delete"],
  hr_sync: ["view", "edit"],
  portal_notifications: ["view", "create", "delete"],
  gate: ["view", "create", "export"],
};

export const permKey = (module: Module, action: Action) =>
  `${module}.${action}`;

export const getPermissionsForRoles = (
  roles: Array<string | undefined | null>,
): string[] => {
  const normalized = (roles ?? [])
    .map((role) =>
      String(role ?? "")
        .trim()
        .toLowerCase(),
    )
    .filter(Boolean);

  const merged = new Set<string>();
  for (const role of normalized) {
    for (const permission of ROLE_DEFAULT_PERMISSIONS[role] ?? []) {
      merged.add(permission);
    }
  }

  return Array.from(merged);
};

export const allModulePerms = (module: Module): string[] =>
  (MODULE_ACTIONS[module] ?? []).map((action) => permKey(module, action));

// ── Elevated roles ───────────────────────────────────────────────────────────
// Some roles are granted their access by the role itself, so any stored
// permission list on them is ignored (mirrors the API's effectivePermissions).
export const ELEVATED_ROLE_SCOPE: Record<
  string,
  "full" | "all_except_properties"
> = {
  super_admin: "full",
  system_admin: "full",
  admin: "all_except_properties",
};

const normRole = (r: unknown) =>
  String(r ?? "")
    .trim()
    .toLowerCase();

/** The elevation scope of a user's roles, or null for an ordinary role. */
export const elevatedScope = (
  roles: Array<string | null | undefined> | null | undefined,
): "full" | "all_except_properties" | null => {
  const list = (roles ?? []).map(normRole);
  if (list.some((r) => ELEVATED_ROLE_SCOPE[r] === "full")) return "full";
  if (list.some((r) => ELEVATED_ROLE_SCOPE[r] === "all_except_properties"))
    return "all_except_properties";
  return null;
};

/** Whether the user's role already grants access regardless of the stored list. */
export const isElevatedRole = (
  roles: Array<string | null | undefined> | null | undefined,
): boolean => elevatedScope(roles) !== null;

/**
 * The permission keys a user effectively has, mirroring the API: an elevated
 * role grants its whole scope regardless of the stored list; otherwise the
 * stored list is the source of truth.
 */
export const effectivePermissionKeys = (
  roles: Array<string | null | undefined> | null | undefined,
  storedPerms: string[] | null | undefined,
): Set<string> => {
  const scope = elevatedScope(roles);
  if (scope === "full") {
    return new Set(MODULES.flatMap((m) => allModulePerms(m)));
  }
  const keys = new Set<string>();
  if (scope === "all_except_properties") {
    for (const m of MODULES) {
      if (m === "properties") continue;
      for (const k of allModulePerms(m)) keys.add(k);
    }
  }
  for (const p of storedPerms ?? []) {
    const n = normRole(p);
    if (n && n !== "none") keys.add(n.replace(":", "."));
  }
  return keys;
};

export const ROLE_DEFAULT_PERMISSIONS: Record<string, string[]> = {
  // A look-only account: every ordinary read the system has, and nothing that
  // writes, approves, deletes or exports. Salary and sensitive personal fields
  // are left out on purpose, the same way exports are: a hotel grants those
  // separately when it means to. Mirrors the API's list exactly.
  read_only: MODULES.flatMap((module) =>
    (MODULE_ACTIONS[module] ?? [])
      .filter(
        (action) =>
          action.startsWith("view") &&
          action !== "view_sensitive" &&
          action !== "view_salary",
      )
      .map((action) => permKey(module, action)),
  ),
  super_admin: MODULES.flatMap((module) => allModulePerms(module)),
  system_admin: MODULES.flatMap((module) => allModulePerms(module)),
  admin: MODULES.filter((module) => module !== "properties").flatMap((module) =>
    allModulePerms(module),
  ),
  manager: [
    // Dashboard
    "dashboard.view",
    // Housing
    ...allModulePerms("housing"),
    // Housekeeping
    ...allModulePerms("housekeeping"),
    // Profiles
    ...allModulePerms("profiles"),
    // Accommodation
    ...allModulePerms("accommodation"),
    // Reservations
    ...allModulePerms("reservations"),
    // Hosting Requests
    ...allModulePerms("hosting_requests"),
    // Guest Hosting
    ...allModulePerms("guest_hosting"),
    // Front Office (rates, folios, end of day)
    ...allModulePerms("front_office"),
    // Maintenance
    ...allModulePerms("maintenance"),
    // Reports
    ...allModulePerms("reports"),
    // Users
    "users.view",
    "users.edit",
    "users.export",
    "users.manage_permissions",
    "users.unlock",
    // Settings
    ...allModulePerms("settings"),
    // Activity Log
    ...allModulePerms("activity_log"),
    // Documents
    ...allModulePerms("documents"),
    // Evaluations
    ...allModulePerms("evaluations"),
    // Portal Content
    ...allModulePerms("portal_content"),
    // Activities
    ...allModulePerms("activities"),
    // Smart Locks
    ...allModulePerms("smart_locks"),
    // WhatsApp
    ...allModulePerms("whatsapp"),
    // Inventory
    ...allModulePerms("inventory"),
    // Workers
    ...allModulePerms("workers"),
    // HR Sync
    ...allModulePerms("hr_sync"),
    // Portal Notifications
    ...allModulePerms("portal_notifications"),
    // Gate Scanner
    ...allModulePerms("gate"),
    // Club, restaurant and back office
    ...allModulePerms("memberships"),
    ...allModulePerms("sports"),
    ...allModulePerms("restaurant"),
    ...allModulePerms("suppliers"),
    ...allModulePerms("procurement"),
    // HR and accounting: read and export only
    "hr.view",
    "hr.export",
    "accounting.view",
    "accounting.export",
  ],
  receptionist: [
    "dashboard.view",
    "front_office.view",
    "front_office.edit",
    "front_office.close_day",
    "housing.view",
    "housing.export",
    "housekeeping.view",
    "housekeeping.edit",
    "housekeeping.export",
    "profiles.view",
    "accommodation.view",
    "accommodation.create",
    "accommodation.edit",
    "accommodation.checkout",
    "accommodation.transfer",
    "accommodation.export",
    "reservations.view",
    "reservations.create",
    "reservations.edit",
    "reservations.checkin",
    "reservations.delete",
    "reservations.export",
    "hosting_requests.view",
    "hosting_requests.create",
    "hosting_requests.edit",
    "guest_hosting.view",
    "guest_hosting.create",
    "guest_hosting.edit",
    "guest_hosting.checkin",
    "guest_hosting.checkout",
    "guest_hosting.export",
    "maintenance.view",
    "maintenance.create",
    "maintenance.edit",
    "reports.view",
    "reports.export",
    "activity_log.view",
    "documents.view",
    "whatsapp.view",
    "whatsapp.create",
    "inventory.view",
    "inventory.export",
    "workers.view",
    "gate.view",
    "gate.create",
  ],
  maintenance_staff: [
    "dashboard.view",
    "housing.view",
    "maintenance.view",
    "maintenance.create",
    "maintenance.edit",
    "maintenance.delete",
    "maintenance.export",
    "inventory.view",
    "inventory.edit",
    "workers.view",
    "workers.edit",
    "profiles.view",
    "activity_log.view",
    "documents.view",
  ],
  housekeeping_staff: [
    "dashboard.view",
    "housing.view",
    "housekeeping.view",
    "housekeeping.edit",
    "housekeeping.export",
    "inventory.view",
    "inventory.edit",
    "workers.view",
    "activity_log.view",
    "documents.view",
  ],
  hr_admin: [
    "dashboard.view",
    ...allModulePerms("profiles"),
    ...allModulePerms("evaluations"),
    ...allModulePerms("activities"),
    ...allModulePerms("documents"),
    ...allModulePerms("hosting_requests"),
    ...allModulePerms("guest_hosting"),
    ...allModulePerms("hr_sync"),
    ...allModulePerms("hr"),
    ...allModulePerms("portal_notifications"),
    "whatsapp.view",
    "whatsapp.create",
    "whatsapp.export",
    "reports.view",
    "reports.export",
    "reports.create",
    "reports.edit",
    "reports.delete",
    "reports.config",
  ],
  portal_admin: [
    "dashboard.view",
    ...allModulePerms("portal_content"),
    ...allModulePerms("activities"),
    ...allModulePerms("evaluations"),
    ...allModulePerms("documents"),
    ...allModulePerms("portal_notifications"),
    "reports.view",
  ],
  security_staff: [
    "dashboard.view",
    "housing.view",
    "accommodation.view",
    ...allModulePerms("smart_locks"),
    ...allModulePerms("gate"),
    "activities.view",
  ],
  // Back-office jobs. Whoever prepares money does not also approve or release
  // it: the accountant writes and the controller posts, payroll is built by one
  // person and approved by another, and a cashier cannot give money back.
  accountant: [
    "dashboard.view",
    "accounting.view",
    "accounting.create",
    "accounting.delete",
    "accounting.repost",
    "accounting.export",
    "suppliers.view",
    "suppliers.export",
    "procurement.view",
    "procurement.record_invoice",
    "procurement.export",
    "inventory.view",
    "inventory.export",
    "front_office.view",
    "front_office.export",
    "reports.view",
    "reports.export",
  ],
  financial_controller: [
    "dashboard.view",
    "accounting.view",
    "accounting.post",
    "accounting.reverse",
    "accounting.manage_accounts",
    "accounting.close_period",
    "accounting.reopen_period",
    "accounting.export",
    "hr.view",
    "hr.view_salary",
    "hr.approve_payroll",
    "hr.export",
    "suppliers.view",
    "suppliers.export",
    "procurement.view",
    "procurement.approve",
    "procurement.pay",
    "procurement.void_invoice",
    "procurement.export",
    "inventory.view",
    "inventory.export",
    "front_office.view",
    "front_office.export",
    "restaurant.view",
    "restaurant.export",
    "memberships.view",
    "memberships.export",
    "sports.view",
    "sports.export",
    "activity_log.view",
    "activity_log.export",
    "reports.view",
    "reports.export",
  ],
  payroll_officer: [
    "dashboard.view",
    "hr.view",
    "hr.view_salary",
    "hr.create",
    "hr.edit",
    "hr.run_payroll",
    "hr.export",
  ],
  purchasing_officer: [
    "dashboard.view",
    "suppliers.view",
    "suppliers.create",
    "suppliers.edit",
    "suppliers.export",
    "procurement.view",
    "procurement.create",
    "procurement.edit",
    "procurement.issue",
    "procurement.export",
    "inventory.view",
  ],
  storekeeper: [
    "dashboard.view",
    "inventory.view",
    "inventory.create",
    "inventory.edit",
    "inventory.receive",
    "inventory.issue",
    "inventory.transfer",
    "inventory.export",
    "procurement.view",
    "procurement.create",
    "procurement.edit",
    "procurement.receive",
  ],
  restaurant_cashier: [
    "dashboard.view",
    "restaurant.view",
    "restaurant.create",
    "restaurant.edit",
    "restaurant.settle",
  ],
  restaurant_manager: [
    "dashboard.view",
    ...allModulePerms("restaurant"),
    "inventory.view",
    "procurement.view",
    "procurement.create",
    "procurement.edit",
    "reports.view",
  ],
  front_office_cashier: [
    "dashboard.view",
    "front_office.view",
    "front_office.edit",
    "front_office.post_charge",
    "front_office.collect",
    "front_office.close_folio",
    "front_office.export",
    "reservations.view",
  ],
  night_auditor: [
    "dashboard.view",
    "front_office.view",
    "front_office.post_charge",
    "front_office.close_day",
    "front_office.export",
    "restaurant.view",
    "accounting.view",
    "reservations.view",
    "reports.view",
    "reports.export",
  ],
  club_desk: [
    "dashboard.view",
    "memberships.view",
    "memberships.create",
    "memberships.edit",
    "memberships.collect",
    "sports.view",
    "sports.create",
    "sports.edit",
    "sports.collect",
    "sports.assign",
  ],
};

export const MODULE_LABELS: Record<Module, { en: string; ar: string }> = {
  dashboard: { en: "Dashboard", ar: "لوحة القيادة" },
  housing: { en: "Housing, Buildings & Rooms", ar: "السكن والمباني والغرف" },
  housekeeping: { en: "Housekeeping", ar: "التدبير المنزلي" },
  profiles: { en: "Residents", ar: "دليل السكان" },
  accommodation: { en: "Residents In House", ar: "المقيمون بالسكن" },
  reservations: { en: "Reservations & Housing", ar: "الحجوزات والتسكين" },
  hosting_requests: { en: "Hosting Requests", ar: "طلبات الاستضافة" },
  guest_hosting: { en: "Guest Hosting", ar: "تسكين الضيوف" },
  maintenance: { en: "Maintenance & Tickets", ar: "الصيانة والبلاغات" },
  reports: { en: "Reports", ar: "التقارير" },
  users: { en: "Users & Permissions", ar: "المستخدمون والصلاحيات" },
  properties: { en: "Properties", ar: "الفنادق" },
  portal_content: { en: "Resident Portal Content", ar: "محتوى بوابة المقيمين" },
  settings: { en: "Settings", ar: "الإعدادات" },
  activity_log: { en: "Activity Log", ar: "سجل النشاط" },
  front_office: {
    en: "Front Desk, Rates & Guest Billing",
    ar: "الاستقبال والأسعار وحسابات النزلاء",
  },
  documents: { en: "Documents", ar: "المستندات والسياسات" },
  evaluations: { en: "Evaluations & Surveys", ar: "التقييمات والاستبيانات" },
  activities: { en: "Resident Activities", ar: "فعاليات المقيمين" },
  smart_locks: {
    en: "Door Locks & Key Cards",
    ar: "أقفال الأبواب وكروت الغرف",
  },
  whatsapp: { en: "WhatsApp Messages", ar: "رسائل واتساب" },
  inventory: { en: "Inventory & Room Contents", ar: "المخزون ومحتويات الغرف" },
  workers: { en: "Technicians & Cleaners", ar: "الفنيون وعمال النظافة" },
  hr_sync: { en: "HR System Link", ar: "الربط مع نظام الموارد البشرية" },
  portal_notifications: { en: "Portal Notifications", ar: "إشعارات البوابة" },
  gate: { en: "Housing Gate", ar: "بوابة السكن" },
  suppliers: { en: "Suppliers & Cost Centres", ar: "الموردون ومراكز التكلفة" },
  restaurant: { en: "Restaurant & POS", ar: "المطعم ونقاط البيع" },
  hr: { en: "Human Resources", ar: "الموارد البشرية" },
  accounting: { en: "Accounting", ar: "الحسابات" },
  sports: { en: "Sports Activities", ar: "الأنشطة الرياضية" },
  memberships: { en: "Club Memberships", ar: "عضويات النادي" },
  procurement: { en: "Procurement", ar: "المشتريات" },
};

export const MODULE_DESCRIPTIONS: Record<Module, { en: string; ar: string }> = {
  accounting: {
    en: "Chart of accounts, journal entries that must balance before they post, a trial balance and a profit and loss, with the accounts importable from the hotel's own sheet.",
    ar: "دليل الحسابات والقيود اليومية التي لا تُرحَّل إلا إذا توازن طرفاها، وميزان مراجعة وقائمة أرباح وخسائر، مع استيراد دليل الحسابات من ملف الإكسل.",
  },
  hr: {
    en: "Departments, members, contracts, leave, daily attendance and monthly payroll that balances before it is approved.",
    ar: "الإدارات والمشتركون والعقود والإجازات والحضور اليومي ورواتب شهرية لا تُعتمد إلا إذا طابقت سطورها إجماليها.",
  },
  restaurant: {
    en: "Outlets, menus, tables and checks: open a check, add lines, settle it to cash, card, room charge or a member account.",
    ar: "المنافذ والقوائم والطربيزات والفواتير: افتح فاتورة، أضف الأصناف، وسدّدها نقداً أو بالكارت أو على الغرفة أو على حساب العضو.",
  },
  sports: {
    en: "Classes and coaching: weekly sessions, coaches, venues, enrolments, member and guest pricing, and attendance.",
    ar: "الحصص والتدريب: مواعيد أسبوعية، مدربون، ملاعب، تسجيلات، سعر للعضو وللزائر، وحضور.",
  },
  memberships: {
    en: "Membership tiers, members and their families, subscriptions, freezes, renewals and cards.",
    ar: "أنواع العضوية، الأعضاء وأسرهم، الاشتراكات والتجميد والتجديد والكارت.",
  },
  dashboard: {
    en: "Occupancy overview, live metrics, and operational KPI charts.",
    ar: "إحصائيات الإشغال العامة، بطاقات المؤشرات التشغيلية، والرسوم البيانية.",
  },
  housing: {
    en: "Buildings, floors, rooms layout, space view, and capacities setup.",
    ar: "إدارة المباني، الطوابق، الغرف، مخطط وتوزيع الأسرة وسعة الإشغال.",
  },
  housekeeping: {
    en: "Room cleanliness status, dirty room queues, and cleaning task sheets.",
    ar: "متابعة نظافة الغرف، كشف مهام النظافة، والغرف الشاغرة والمتسخة.",
  },
  profiles: {
    en: "Staff and resident profiles, national IDs, documents, and portal accounts.",
    ar: "بيانات السكان والنزلاء، أرقام الهوية، المستندات، وحسابات البوابة.",
  },
  accommodation: {
    en: "Active in-house residents, check-outs, room transfers, and stay duration.",
    ar: "إدارة النزلاء المقيمين حالياً بالسكن، المغادرة، النقل، وفترات الإقامة.",
  },
  reservations: {
    en: "Advance room bookings, reserved check-ins, cancellations, and arrival dates.",
    ar: "الحجوزات المسبقة، تسكين النزيل عند الوصول، وإلغاء وتعديل الحجز.",
  },
  hosting_requests: {
    en: "Guest and companion hosting applications, reviews, and sign-offs.",
    ar: "طلبات استضافة الزوار والمرافقين، مراجعتها، وتوقيع واعتماد الطلبات.",
  },
  guest_hosting: {
    en: "Guest visitor accommodation check-ins, stay periods, and departures.",
    ar: "تسكين الزوار والضيوف المعتمدين، تسجيل وصولهم ومغادرتهم من السكن.",
  },
  maintenance: {
    en: "Work orders, maintenance tickets, repairs tracking, and technician dispatch.",
    ar: "بلاغات الأعطال، تكليف الفنيين، تسجيل التكاليف، وتتبع أوامر الإصلاح.",
  },
  reports: {
    en: "Comprehensive occupancy reports, Opera Cloud PMS sheets, and audit tools.",
    ar: "تقارير الإشغال المفصلة، كشوفات Opera Cloud الفندقية، وأدوات التدقيق والمطابقة.",
  },
  users: {
    en: "System credentials, role assignments, hotel access, and custom matrix.",
    ar: "حسابات المشرفين، الأدوار، الفنادق المصرح بها، ومصفوفة الصلاحيات المخصصة.",
  },
  properties: {
    en: "Hotel branches and schema isolation setup (Restricted to Super Admin).",
    ar: "إدارة الفنادق وعزل قواعد البيانات (خاص بالسوبر أدمن فقط).",
  },
  portal_content: {
    en: "Portal announcements, feeds, contact directory, and self-service items.",
    ar: "أخبار البوابة، الإعلانات، دليل أرقام التواصل، والخدمات الذاتية.",
  },
  settings: {
    en: "System branding, lookups, security policies, and Hotek lock settings.",
    ar: "سياسات النظام، القيم المنسدلة، أمان الحسابات، وإعدادات الربط.",
  },
  activity_log: {
    en: "Tamper-evident audit trail of all administrative and operational actions.",
    ar: "السجل الرقابي والتدقيق الأمني لكافة حركات وتعديلات النظام المحمية.",
  },
  documents: {
    en: "Central housing policies, forms, guides, and document repository.",
    ar: "أرشيف السياسات والنماذج والأدلة والمستندات العامة للسكن.",
  },
  evaluations: {
    en: "Accommodation satisfaction evaluations, surveys, polls, and response ratings.",
    ar: "استبيانات الرأي، تقييمات جودة الإقامة، ومؤشرات الرضا.",
  },
  activities: {
    en: "Recreational activities, sports events, tournaments, and portal publishing.",
    ar: "الأنشطة الترفيهية والفعاليات المنظمة للسكان ونشرها في البوابة.",
  },
  smart_locks: {
    en: "Hotek electronic door lock encoders, RFID keycards, and remote unlocking.",
    ar: "أجهزة تشفير Hotek، إصدار كروت الغرف الممغنطة، والفتح الطارئ للباب.",
  },
  whatsapp: {
    en: "Direct WhatsApp engine, QR device pairing, automated alerts, and broadcasts.",
    ar: "ربط هاتف الواتساب، إرسال رسائل الحجز التلقائية، وإطلاق البث الجماعي للمقيمين.",
  },
  inventory: {
    en: "Inventory items, locations and stock movements, plus room amenities and equipment conditions.",
    ar: "أصناف المخزن ومواقعه وحركة الأصناف، وجرد أجهزة وأثاث الغرف وحالتها.",
  },
  workers: {
    en: "Technicians, contractors, external labor directory, and task dispatching.",
    ar: "دليل الفنيين والعمال والمقاولين، تسجيل التخصصات، وتكليف المهام.",
  },
  hr_sync: {
    en: "Webhook endpoints, API integration, and automated resident data imports.",
    ar: "إعدادات الربط مع نظام HR، استيراد بيانات السكان، ومزامنة الإجازات والمغادرات.",
  },
  portal_notifications: {
    en: "Broadcast alerts and mobile push notifications to residents.",
    ar: "إرسال التنبيهات العامة وإشعارات الهاتف الفورية لمستخدمي البوابة.",
  },
  gate: {
    en: "Resident digital QR pass scanner, gate entry/exit logging, and security statistics.",
    ar: "مسح تصاريح الدخول الرقمية QR، تسجيل حركة الدخول والخروج، وإحصائيات البوابة.",
  },
  front_office: {
    en: "Rate plans, guest folios with postings and payments, and the end-of-day close.",
    ar: "خطط الأسعار، حسابات المقيمين والحركات والمدفوعات، وإغلاق يوم العمل.",
  },
  suppliers: {
    en: "The supplier master and the cost centres spend is charged to.",
    ar: "دليل الموردين ومراكز التكلفة التي تُحمَّل عليها المصروفات.",
  },
  procurement: {
    en: "Purchase requests, approval, purchase orders, receiving, supplier invoices and payments.",
    ar: "طلبات الشراء والاعتماد وأوامر الشراء والاستلام وفواتير الموردين والمدفوعات.",
  },
};

export const ACTION_LABELS: Record<Action, { en: string; ar: string }> = {
  receive: { en: "Receive goods", ar: "استلام الأصناف" },
  settle: { en: "Settle & collect payment", ar: "التحصيل وإغلاق الفاتورة" },
  view: { en: "View & Browse", ar: "عرض واستعراض" },
  create: { en: "Create & Add", ar: "إضافة وإنشاء" },
  edit: { en: "Edit & Update", ar: "تعديل وتحديث" },
  delete: { en: "Delete & Cancel", ar: "حذف وإلغاء" },
  export: { en: "Export to Excel / CSV / Print", ar: "تصدير وطباعة التقارير" },
  checkin: { en: "Check-in Resident", ar: "تسجيل وصول وتسكين" },
  checkout: { en: "Check-out & Release Bed", ar: "تسجيل مغادرة وإخلاء السرير" },
  approve: { en: "Approve / Sign Request", ar: "اعتماد وتوقيع الطلب" },
  transfer: { en: "Transfer Room / Bed", ar: "نقل الغرفة / السرير" },
  reset_password: {
    en: "Reset Portal Password",
    ar: "إعادة تعيين كلمة مرور البوابة",
  },
  manage_permissions: {
    en: "Manage Permission Matrix",
    ar: "إدارة وتخصيص مصفوفة الصلاحيات",
  },
  view_sensitive: {
    en: "View Sensitive Data",
    ar: "كشف البيانات الحساسة (الرقم القومي/الراتب)",
  },
  unlock: {
    en: "Emergency Remote Door Unlock",
    ar: "فتح طارئ لباب الغرفة عن بُعد",
  },
  override_single_occupancy: {
    en: "Single Occupant / Entire Room Booking",
    ar: "تسكين غرفة كاملة / نزيل بمفرده",
  },
  override_vacation: {
    en: "Temporary Substitute in a Bed on Vacation",
    ar: "تسكين بديل مؤقت على سرير ساكن في إجازة",
  },
  approve_policy_exception: {
    en: "Approve Housing-Policy Exceptions",
    ar: "اعتماد استثناءات سياسة السكن",
  },
  view_maintenance: {
    en: "View Maintenance Orders Only",
    ar: "عرض أوردرات الصيانة فقط",
  },
  view_housekeeping: {
    en: "View Housekeeping Orders Only",
    ar: "عرض طلبات التدبير المنزلي فقط",
  },
  manage_policies: {
    en: "Manage Housing Policies & Rules",
    ar: "إدارة سياسات ولوائح السكن",
  },
  manage_organization: {
    en: "Manage Departments & Job Titles",
    ar: "إدارة الأقسام والمسميات الوظيفية",
  },
  manage_room_types: {
    en: "Manage Room Classifications & Bed Types",
    ar: "إدارة تصنيفات الغرف والأسرة والإطلالات",
  },
  manage_security: {
    en: "Manage Security & Password Policies",
    ar: "إدارة سياسات الأمان وكلمات المرور",
  },
  manage_email: {
    en: "Manage Email & SMTP Gateway",
    ar: "إدارة إعدادات خادم البريد (SMTP)",
  },
  config: {
    en: "Custom Reports & Query Builder",
    ar: "منشئ وبناء التقارير المخصصة",
  },
  assign: {
    en: "Assign to Technician / Staff",
    ar: "تعيين الطلب لفني أو عامل نظافة",
  },
  close_day: { en: "Close the business day", ar: "إغلاق يوم العمل" },
  post: { en: "Post journal entries", ar: "ترحيل القيود" },
  reverse: { en: "Reverse a posted entry", ar: "عكس قيد مُرحّل" },
  manage_accounts: {
    en: "Manage the chart of accounts",
    ar: "إدارة دليل الحسابات",
  },
  close_period: { en: "Close a month", ar: "إقفال الشهر المحاسبي" },
  reopen_period: { en: "Reopen a closed month", ar: "إعادة فتح شهر مقفول" },
  repost: { en: "Post what the books refused", ar: "ترحيل القيود المرفوضة" },
  view_salary: { en: "See salaries and payroll", ar: "الاطلاع على المرتبات" },
  run_payroll: {
    en: "Prepare payroll (create, adjust, delete draft)",
    ar: "إعداد كشف المرتبات وتعديل المسودة",
  },
  approve_payroll: { en: "Approve payroll", ar: "اعتماد المرتبات" },
  pay_payroll: { en: "Pay payroll", ar: "صرف المرتبات" },
  issue: { en: "Issue", ar: "إصدار / صرف" },
  record_invoice: {
    en: "Record supplier invoices",
    ar: "تسجيل فواتير الموردين",
  },
  pay: { en: "Pay suppliers", ar: "سداد الموردين" },
  void_invoice: { en: "Void a supplier invoice", ar: "إلغاء فاتورة مورد" },
  complimentary: {
    en: "Give a complimentary check",
    ar: "فاتورة مجانية (ضيافة)",
  },
  void_item: { en: "Remove an item from a check", ar: "حذف صنف من الفاتورة" },
  void_check: { en: "Void a check", ar: "إلغاء فاتورة المطعم" },
  manage_menu: {
    en: "Manage outlets, menu and tables",
    ar: "إدارة المنافذ والمنيو والطاولات",
  },
  post_charge: {
    en: "Add charges to a guest folio",
    ar: "إضافة بنود على حساب النزيل",
  },
  collect: { en: "Collect money", ar: "تحصيل المبالغ" },
  discount: { en: "Give discounts and adjustments", ar: "الخصومات والتسويات" },
  refund: { en: "Refund money", ar: "رد المبالغ" },
  void_charge: { en: "Void a folio line", ar: "إلغاء حركة من حساب النزيل" },
  close_folio: { en: "Close a guest folio", ar: "إقفال حساب النزيل" },
  manage_rates: {
    en: "Manage rates and packages",
    ar: "إدارة الأسعار والباقات",
  },
  cancel: { en: "Cancel a subscription", ar: "إلغاء اشتراك" },
  manage_tiers: { en: "Manage membership tiers", ar: "إدارة فئات العضوية" },
  adjust: {
    en: "Adjust stock (count differences)",
    ar: "تسوية المخزون (فروق الجرد)",
  },
  issue_key: { en: "Issue room keys", ar: "إصدار مفاتيح الغرف" },
  revoke_key: {
    en: "Extend or revoke room keys",
    ar: "تمديد وإلغاء مفاتيح الغرف",
  },
};

/**
 * The same action means a different button in different modules, and the person
 * ticking the box has to read the button's own name.
 */
const MODULE_ACTION_LABELS: Partial<
  Record<Module, Partial<Record<Action, { en: string; ar: string }>>>
> = {
  front_office: {
    edit: {
      en: "Open folios and assign rooms",
      ar: "فتح حسابات النزلاء وتخصيص الغرف",
    },
    close_day: {
      en: "Run the night audit",
      ar: "إقفال اليوم (المراجعة الليلية)",
    },
    collect: { en: "Take guest payments", ar: "تحصيل مدفوعات النزلاء" },
    refund: { en: "Refund a guest", ar: "رد مبلغ لنزيل" },
  },
  procurement: {
    create: { en: "Create purchase requests", ar: "إنشاء طلبات الشراء" },
    edit: {
      en: "Edit and submit requests, turn them into orders",
      ar: "تعديل الطلبات وإرسالها وتحويلها لأوامر شراء",
    },
    approve: { en: "Approve purchase requests", ar: "اعتماد طلبات الشراء" },
    issue: {
      en: "Issue or cancel purchase orders",
      ar: "إصدار وإلغاء أوامر الشراء",
    },
    receive: { en: "Receive goods", ar: "استلام البضاعة" },
  },
  restaurant: {
    create: {
      en: "Open checks and add items",
      ar: "فتح الفواتير وإضافة الأصناف",
    },
    edit: {
      en: "Change quantities and tables",
      ar: "تعديل الكميات وحالة الطاولات",
    },
    settle: { en: "Settle checks", ar: "تحصيل الفواتير" },
  },
  hr: {
    create: {
      en: "Add members, contracts and leave",
      ar: "إضافة المشتركين والعقود والإجازات",
    },
    edit: {
      en: "Edit members and attendance",
      ar: "تعديل بيانات المشتركين والحضور",
    },
    approve: { en: "Approve leave", ar: "اعتماد الإجازات" },
  },
  accounting: {
    create: { en: "Write draft entries", ar: "كتابة قيود مسودة" },
    delete: { en: "Delete draft entries", ar: "حذف القيود المسودة" },
  },
  inventory: {
    create: { en: "Add items and stores", ar: "إضافة الأصناف والمخازن" },
    receive: { en: "Receive stock", ar: "إضافة رصيد (وارد)" },
    issue: { en: "Issue stock", ar: "صرف من المخزن" },
    transfer: { en: "Transfer between stores", ar: "تحويل بين المخازن" },
  },
  memberships: {
    collect: { en: "Collect subscription money", ar: "تحصيل الاشتراكات" },
    refund: { en: "Refund subscription money", ar: "رد مبالغ الاشتراكات" },
  },
  sports: {
    collect: { en: "Collect enrolment money", ar: "تحصيل اشتراكات الأنشطة" },
    refund: { en: "Refund enrolment money", ar: "رد مبالغ الأنشطة" },
    assign: { en: "Mark attendance", ar: "تسجيل حضور الأنشطة" },
  },
  users: {
    unlock: { en: "Unlock a locked account", ar: "فك قفل حساب مستخدم" },
    reset_password: {
      en: "Reset a user's password",
      ar: "إعادة تعيين كلمة مرور المستخدم",
    },
  },
  smart_locks: {
    create: { en: "Add door locks", ar: "إضافة أقفال الأبواب" },
    edit: {
      en: "Edit locks and the key encoder",
      ar: "تعديل الأقفال وجهاز المفاتيح",
    },
  },
};

/** What the box says for one action of one module. */
export function actionLabel(
  module: string,
  action: string,
): { en: string; ar: string } {
  return (
    MODULE_ACTION_LABELS[module as Module]?.[action as Action] ??
    ACTION_LABELS[action as Action] ?? { en: action, ar: action }
  );
}

export const PERMISSION_GROUPS: Array<{
  id: string;
  label: { en: string; ar: string };
  labelEn: string;
  labelAr: string;
  description: { en: string; ar: string };
  modules: Module[];
}> = [
  {
    id: "daily_operations",
    label: { en: "Daily Operations", ar: "التشغيل اليومي" },
    labelEn: "Daily Operations",
    labelAr: "التشغيل اليومي",
    description: {
      en: "Dashboard, housing setup, rooms, housekeeping, maintenance, inventory, and technicians.",
      ar: "لوحة المتابعة والسكن والغرف والنظافة والصيانة وجرد العهد والفنيين.",
    },
    modules: [
      "dashboard",
      "housing",
      "housekeeping",
      "maintenance",
      "inventory",
      "workers",
    ],
  },
  {
    id: "accommodation_flow",
    label: { en: "Accommodation Flow", ar: "مسار التسكين والإقامة" },
    labelEn: "Accommodation Flow",
    labelAr: "مسار التسكين والإقامة",
    description: {
      en: "Profiles, in-house assignments, reservations, front office and cashiering, hosting, sign-offs, and gate scanner.",
      ar: "السكان والتسكين والمقيمون والحجوزات والاستقبال والخزينة وطلبات الاستضافة وأمن البوابة.",
    },
    modules: [
      "profiles",
      "accommodation",
      "reservations",
      "front_office",
      "hosting_requests",
      "guest_hosting",
      "gate",
    ],
  },
  {
    id: "club_restaurant",
    label: { en: "Restaurant & Club", ar: "المطعم والنادي" },
    labelEn: "Restaurant & Club",
    labelAr: "المطعم والنادي",
    description: {
      en: "Restaurant and POS, memberships, and sports activities.",
      ar: "المطعم ونقاط البيع والعضويات والأنشطة الرياضية.",
    },
    modules: ["restaurant", "memberships", "sports"],
  },
  {
    id: "finance",
    label: {
      en: "Finance, Purchasing & HR",
      ar: "الحسابات والمشتريات والموارد البشرية",
    },
    labelEn: "Finance, Purchasing & HR",
    labelAr: "الحسابات والمشتريات والموارد البشرية",
    description: {
      en: "The ledger, purchase orders and supplier invoices, suppliers, members and payroll.",
      ar: "القيود والأستاذ العام وأوامر الشراء وفواتير الموردين والموردون والمشتركون والرواتب.",
    },
    modules: ["accounting", "procurement", "suppliers", "hr"],
  },
  {
    id: "employee_portal",
    label: { en: "Resident Portal & Comms", ar: "بوابة المقيمين والتواصل" },
    labelEn: "Resident Portal & Comms",
    labelAr: "بوابة المقيمين والتواصل",
    description: {
      en: "Portal content, activities, documents, evaluations, WhatsApp engine, and push notifications.",
      ar: "محتوى البوابة والأنشطة والمستندات والتقييمات ومحرك الواتساب وإشعارات الهاتف.",
    },
    modules: [
      "portal_content",
      "activities",
      "documents",
      "evaluations",
      "whatsapp",
      "portal_notifications",
    ],
  },
  {
    id: "management",
    label: { en: "Management & Analytics", ar: "الإدارة والتحليلات" },
    labelEn: "Management & Analytics",
    labelAr: "الإدارة والتحليلات",
    description: {
      en: "Comprehensive reports, Hotek audits, system settings, properties, and HR auto-synchronization.",
      ar: "التقارير الشاملة، تدقيق Opera Cloud، إعدادات النظام، الفروع، ومزامنة HR.",
    },
    modules: ["reports", "settings", "properties", "hr_sync"],
  },
  {
    id: "security",
    label: { en: "Security & Governance", ar: "الأمان والحوكمة والرقابة" },
    labelEn: "Security & Governance",
    labelAr: "الأمان والحوكمة والرقابة",
    description: {
      en: "User accounts, permission matrix, activity audit log, and smart locks.",
      ar: "المستخدمون ومصفوفة الصلاحيات وسجل النشاط الرقابي والأقفال الذكية.",
    },
    modules: ["users", "activity_log", "smart_locks"],
  },
];
