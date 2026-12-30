import { pageName } from "@/config/page-names";
import { Fragment, useState, useCallback, useEffect, useRef } from "react";
import { applyBrandColors } from "@/lib/brand-colors";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/context/AuthContext";
import { useProperty } from "@/context/PropertyContext";
import { QuickSearch } from "./QuickSearch";
import { AppSidebar, type SidebarSection } from "./app-sidebar";
import { LicenseBanner } from "./LicenseBanner";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useTheme } from "next-themes";
import type { Action, Module } from "@/lib/permissions";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Award,
  BedDouble,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  CalendarCheck,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Clock,
  CreditCard,
  Dumbbell,
  FileBarChart,
  FileText,
  FileWarning,
  Key,
  KeyRound,
  Languages,
  Laptop,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  MonitorSmartphone,
  Moon,
  QrCode,
  ConciergeBell,
  ClipboardList,
  Globe,
  Hotel,
  MoonStar,
  UsersRound,
  Wallet,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Sun,
  Trophy,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  UtensilsCrossed,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLogout, useGetSettings } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { SessionsList } from "@/components/SessionsList";
import { TwoFactorDialog } from "@/components/TwoFactorDialog";
import { TwoFactorSetupGate } from "@/components/TwoFactorSetupGate";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const SEEN_KEY = (userId?: number) => `notif_seen_ids_u${userId ?? 0}`;

// The sidebar is grouped into named blocks so twenty-odd destinations stay
// findable. Nothing is renamed or removed: every item keeps its own label.
const NAV_SECTIONS: { id: NavSectionId; labelEn: string; labelAr: string }[] = [
  { id: "overview", labelEn: "Overview", labelAr: "نظرة عامة" },
  {
    id: "frontOffice",
    labelEn: "Front Office",
    labelAr: "الاستقبال والحجوزات",
  },
  {
    id: "accommodation",
    labelEn: "Accommodation",
    labelAr: "السكن والمقيمون",
  },
  {
    id: "service",
    labelEn: "Housekeeping & Maintenance",
    labelAr: "التدبير المنزلي والصيانة",
  },
  {
    id: "supply",
    labelEn: "Supply Chain",
    labelAr: "سلسلة التوريد",
  },
  { id: "people", labelEn: "Human Resources", labelAr: "الموارد البشرية" },
  { id: "club", labelEn: "Club & Members", labelAr: "النادي والعضويات" },
  { id: "fnb", labelEn: "Restaurant & POS", labelAr: "المطعم ونقاط البيع" },
  { id: "finance", labelEn: "Finance", labelAr: "المالية" },
  { id: "insights", labelEn: "Reports & Audit", labelAr: "التقارير والسجلات" },
  { id: "admin", labelEn: "Administration", labelAr: "الإدارة والنظام" },
];

type NavSectionId =
  | "overview"
  | "frontOffice"
  | "accommodation"
  | "service"
  | "supply"
  | "people"
  | "club"
  | "fnb"
  | "finance"
  | "insights"
  | "admin";

type NavItem = {
  href?: string;
  label: string;
  /** Which named block of the sidebar this item belongs to. */
  section: NavSectionId;
  icon: React.ElementType;
  /** `needs` hides a screen inside a module the person can otherwise open. */
  subItems?: { href: string; label: string; needs?: Action }[];
  superAdminOnly?: boolean;
  permissionModule?: Module;
  permissionModules?: Module[];
};

type Notification = {
  id: string;
  type: string;
  category?: string;
  priority: "high" | "medium" | "low";
  title: string;
  titleAr: string;
  description: string;
  descriptionAr: string;
  entityId: number;
  entityType: string;
  targetUrl?: string;
  createdAt?: string;
};

function playNotificationSound() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // AudioContext blocked by browser autoplay policy before user gesture
  }
}

function NotificationIcon({ type }: { type: string }) {
  if (type === "OVERDUE_CHECKOUT")
    return <AlertTriangle className="w-4 h-4 text-red-500 flex-shrink-0" />;
  if (type === "UPCOMING_CHECKOUT")
    return <Clock className="w-4 h-4 text-amber-500 flex-shrink-0" />;
  if (type === "RESERVATION_CHECKIN")
    return <CalendarCheck className="w-4 h-4 text-blue-500 flex-shrink-0" />;
  if (type === "PENDING_HOSTING")
    return <UserPlus className="w-4 h-4 text-purple-500 flex-shrink-0" />;
  if (type === "NO_CHECKOUT_DATE")
    return <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />;
  if (type === "EMERGENCY_MAINTENANCE")
    return (
      <AlertTriangle className="w-4 h-4 text-rose-600 animate-pulse flex-shrink-0" />
    );
  if (type === "OPEN_MAINTENANCE")
    return <Wrench className="w-4 h-4 text-orange-500 flex-shrink-0" />;
  if (type === "HOSTING_REQUEST_PENDING")
    return <UserPlus className="w-4 h-4 text-rose-500 flex-shrink-0" />;
  if (type === "DIRTY_ROOMS")
    return <Sparkles className="w-4 h-4 text-orange-500 flex-shrink-0" />;
  if (type === "OUT_OF_SERVICE_ROOMS")
    return <AlertCircle className="w-4 h-4 text-slate-500 flex-shrink-0" />;
  if (type === "EXPIRING_CONTRACT")
    return <FileWarning className="w-4 h-4 text-rose-500 flex-shrink-0" />;
  if (type === "UNASSIGNED_PROFILES")
    return <Users className="w-4 h-4 text-amber-500 flex-shrink-0" />;
  if (type === "EXPIRED_KEYS")
    return <Key className="w-4 h-4 text-red-500 flex-shrink-0" />;
  if (type === "PENDING_EVALUATION")
    return <Award className="w-4 h-4 text-indigo-500 flex-shrink-0" />;
  if (type === "UNREAD_PORTAL_CHAT")
    return <MessageSquare className="w-4 h-4 text-blue-500 flex-shrink-0" />;
  if (type === "NEW_SURVEY")
    return <Trophy className="w-4 h-4 text-green-500 flex-shrink-0" />;
  if (type === "NEW_DOCUMENT")
    return <FileText className="w-4 h-4 text-blue-500 flex-shrink-0" />;
  if (type === "NEW_ACTIVITY")
    return <CalendarCheck className="w-4 h-4 text-purple-500 flex-shrink-0" />;
  return <Bell className="w-4 h-4 text-sidebar-foreground/70 flex-shrink-0" />;
}

/**
 * The screens that are not about one hotel: they read across properties, so
 * "you are viewing all properties" is not a warning on them, it is the truth.
 * On a property-scoped screen the panel itself says which property to pick, so
 * the banner is not repeated there either.
 */
const GLOBAL_SCREEN_PATHS = [
  "/dashboard",
  "/properties",
  "/users",
  "/settings",
  "/activity-log",
  "/reports",
  "/licenses",
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const {
    activeProperty,
    activePropertyId,
    propertySlug: ctxPropertySlug,
    properties,
    isSuperAdmin,
    canSeeAllProperties,
    setActivePropertyId,
  } = useProperty();
  const { canView, can } = usePermission();
  // The switcher is the control that reaches "all properties", so it appears
  // for anyone who may see every property - not only for someone assigned more
  // than one hotel. A properties.view holder with a single hotel had no control
  // at all and could only reach the all-properties view by typing the URL.
  const canSwitchOrViewProperties =
    canSeeAllProperties || (properties && properties.length > 1);
  const [location, setLocation] = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const queryClient = useQueryClient();
  const { language, setLanguage, dir } = useLanguage();
  const { theme, setTheme } = useTheme();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    accommodation: location.includes("/accommodation"),
    reports: location.includes("/reports"),
  });
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  // Per-user seen IDs — different users on same browser get separate state
  const userSeenKey = SEEN_KEY(user?.id);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(userSeenKey) ?? "[]"));
    } catch {
      return new Set();
    }
  });

  const numericPropertyId =
    typeof activePropertyId === "number" ? activePropertyId : undefined;
  const { data: sysSettings } = useGetSettings(
    { propertyId: numericPropertyId },
    { query: { enabled: !!numericPropertyId, staleTime: 300000 } as any },
  );
  // Legacy installs stored the old product name. Anything still carrying it is
  // treated as unset so the app shows its current name.
  const LEGACY_SYSTEM_NAMES = [
    "Sunrise",
    "Sunrise Housing",
    "Sunrise Staff Housing",
  ];
  const systemName =
    sysSettings?.systemName &&
    !LEGACY_SYSTEM_NAMES.includes(sysSettings.systemName.trim())
      ? sysSettings.systemName
      : "BedOps";
  const systemLogo = sysSettings?.systemLogo ?? null;

  useEffect(() => {
    if (sysSettings) {
      applyBrandColors(sysSettings?.primaryColor, sysSettings?.buttonColor);
    }
  }, [sysSettings]);

  const [notifCategory, setNotifCategory] = useState<string>("all");

  const { data: notifData } = useQuery<{
    count: number;
    notifications: Notification[];
  }>({
    queryKey: ["/api/notifications", activePropertyId],
    queryFn: async () => {
      const url = activePropertyId
        ? `/api/notifications?propertyId=${activePropertyId}`
        : "/api/notifications";
      const r = await fetch(url);
      return r.json();
    },
    refetchInterval: 15000,
    staleTime: 10000,
  });

  const allNotifications = notifData?.notifications ?? [];

  // Sound alert on new high priority notifications
  const prevHighCountRef = useRef<number>(0);
  useEffect(() => {
    const highUnseen = allNotifications.filter(
      (n) => n.priority === "high" && !seenIds.has(n.id),
    ).length;
    if (
      highUnseen > prevHighCountRef.current &&
      prevHighCountRef.current !== 0
    ) {
      playNotificationSound();
    }
    prevHighCountRef.current = highUnseen;
  }, [allNotifications, seenIds]);

  const notifications = allNotifications.filter((n) => {
    if (notifCategory === "all") return true;
    if (notifCategory === "accommodation") {
      return n.category === "accommodation" || n.category === "reservations";
    }
    return n.category === notifCategory;
  });

  const notifCount = allNotifications.filter((n) => !seenIds.has(n.id)).length;

  const markAllSeen = useCallback(() => {
    const ids = allNotifications.map((n) => n.id);
    const updated = new Set([...seenIds, ...ids]);
    setSeenIds(updated);
    try {
      localStorage.setItem(userSeenKey, JSON.stringify([...updated]));
    } catch {
      // Storage quota exceeded or private browsing restrictions
    }
  }, [allNotifications, seenIds, userSeenKey]);

  const markOneSeen = useCallback(
    (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      const updated = new Set([...seenIds, id]);
      setSeenIds(updated);
      try {
        localStorage.setItem(userSeenKey, JSON.stringify([...updated]));
      } catch {
        // Storage quota exceeded or private browsing restrictions
      }
    },
    [seenIds, userSeenKey],
  );

  const propertySlug = ctxPropertySlug || "all";

  const handleSwitchProperty = async (id: number | "all") => {
    if (id === activePropertyId) return;
    if (id !== "all") {
      try {
        await fetch("/api/auth/switch-property", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ propertyId: id }),
        });
      } catch {
        // Proceed with local state switch even if backend session sync dropped offline
      }
    }
    setActivePropertyId(id);
    localStorage.setItem("activePropertyId", String(id));

    const target = properties.find((p) => p.id === id);
    const newSlug =
      id === "all"
        ? "all"
        : target?.name
          ? target.name
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "_")
              .replace(/^_+|_+$/g, "")
          : String(id);

    // Extract current sub-path without old property slug
    const currentPath = window.location.pathname;
    let subPath = "/dashboard";
    if (currentPath !== "/" && currentPath !== "/login") {
      const stripped = currentPath.replace(/^\/[^/]+/, "");
      if (stripped && stripped !== "") {
        subPath = stripped;
      }
    }

    const newUrl = `/${newSlug}${subPath}`;
    setLocation(newUrl);
  };

  const ar = language === "ar";

  const buildNavHref = (baseHref: string) => {
    return `/${propertySlug}${baseHref}`;
  };

  const logoutMutation = useLogout({
    mutation: { onSuccess: () => logout() },
  });

  const navItems: NavItem[] = [
    {
      section: "overview",
      href: "/dashboard",
      label: pageName("dashboard", ar),
      icon: LayoutDashboard,
      permissionModule: "dashboard",
    },
    {
      section: "accommodation",
      href: "/housing",
      label: pageName("housing", ar),
      icon: Building2,
      permissionModule: "housing",
    },
    {
      section: "accommodation",
      href: "/profiles",
      label: pageName("residents", ar),
      icon: Users,
      permissionModule: "profiles",
    },
    {
      section: "frontOffice",
      href: "/accommodation/reservations",
      label: pageName("reservations", ar),
      icon: CalendarCheck,
      permissionModule: "reservations",
    },
    {
      section: "frontOffice",
      label: ar ? "الاستقبال" : "Front Desk",
      icon: ConciergeBell,
      permissionModule: "front_office",
      subItems: [
        {
          href: "/front-desk/arrivals",
          label: pageName("arrivals", ar),
        },
        {
          href: "/front-desk/departures",
          label: pageName("departures", ar),
        },
        {
          href: "/front-desk/in-house",
          label: pageName("guestsInHouse", ar),
        },
        {
          href: "/front-desk/room-assignment",
          label: pageName("roomAssignment", ar),
        },
      ],
    },
    {
      section: "frontOffice",
      label: ar ? "مكتب الحجوزات" : "Reservation Desk",
      icon: ClipboardList,
      permissionModule: "front_office",
      subItems: [
        {
          href: "/front-desk/manage-reservation",
          label: pageName("manageReservations", ar),
        },
        {
          href: "/front-office/availability",
          label: pageName("availability", ar),
        },
      ],
    },
    {
      section: "frontOffice",
      label: ar ? "الكاشير" : "Cashier",
      icon: Wallet,
      permissionModule: "front_office",
      subItems: [
        {
          href: "/front-office/billing",
          label: pageName("guestBilling", ar),
        },
        {
          href: "/front-office/rates",
          label: pageName("rates", ar),
        },
      ],
    },
    {
      section: "frontOffice",
      label: ar ? "نهاية اليوم" : "End of Day",
      icon: MoonStar,
      permissionModule: "front_office",
      subItems: [
        {
          href: "/front-office/end-of-day",
          label: pageName("endOfDay", ar),
        },
        {
          href: "/front-office/business-date",
          label: pageName("businessDate", ar),
        },
        {
          href: "/front-office/end-of-day-reports",
          label: pageName("endOfDayReports", ar),
        },
      ],
    },
    {
      section: "accommodation",
      href: "/accommodation/in-house",
      label: pageName("residentsInHouse", ar),
      icon: BedDouble,
      permissionModule: "accommodation",
    },
    {
      section: "accommodation",
      href: "/accommodation/history",
      label: pageName("housingHistory", ar),
      icon: FileText,
      permissionModule: "accommodation",
    },
    {
      section: "accommodation",
      href: "/hosting-requests",
      label: pageName("hostingRequests", ar),
      icon: MessageSquare,
      permissionModule: "hosting_requests",
    },
    {
      section: "accommodation",
      href: "/accommodation/guest-hosting",
      label: pageName("guestHosting", ar),
      icon: UserPlus,
      permissionModule: "guest_hosting",
    },
    {
      section: "service",
      href: "/housekeeping",
      label: pageName("housekeeping", ar),
      icon: Sparkles,
      permissionModule: "housekeeping",
    },
    {
      section: "service",
      href: "/maintenance",
      label:
        !canView("maintenance") && canView("housekeeping")
          ? pageName("housekeepingOrders", ar)
          : pageName("maintenance", ar),
      icon:
        !canView("maintenance") && canView("housekeeping") ? Sparkles : Wrench,
      permissionModules: ["maintenance", "housekeeping"] as Module[],
    },
    {
      section: "insights",
      label: ar ? "التقارير" : "Reports",
      icon: FileBarChart,
      permissionModule: "reports",
      subItems: [
        {
          href: "/reports",
          label: pageName("reports", ar),
        },
        ...(can("reports", "config")
          ? [
              {
                href: "/reports/configuration",
                label: pageName("customReports", ar),
              },
            ]
          : []),
      ],
    },
    {
      section: "accommodation",
      href: "/gate-scanner",
      label: pageName("gate", ar),
      icon: QrCode,
      permissionModule: "gate",
    },

    {
      section: "fnb",
      label: ar ? "المطعم" : "Restaurant",
      icon: UtensilsCrossed,
      permissionModule: "restaurant",
      subItems: [
        {
          href: "/restaurant",
          label: pageName("posBoard", ar),
        },
        {
          href: "/restaurant/menu",
          label: pageName("menus", ar),
        },
      ],
    },
    {
      section: "club",
      label: ar ? "الأنشطة الرياضية" : "Sports Activities",
      icon: Dumbbell,
      permissionModule: "sports",
      subItems: [
        {
          href: "/sports",
          label: pageName("sports", ar),
        },
      ],
    },
    {
      section: "club",
      label: ar ? "عضويات النادي" : "Club Memberships",
      icon: CreditCard,
      permissionModule: "memberships",
      subItems: [
        {
          href: "/memberships",
          label: pageName("clubMembers", ar),
        },
        {
          href: "/memberships/tiers",
          label: pageName("membershipTiers", ar),
        },
      ],
    },
    {
      section: "finance",
      label: ar ? "الحسابات" : "Accounting",
      icon: BookOpen,
      permissionModule: "accounting",
      subItems: [
        {
          href: "/accounting",
          label: pageName("accounting", ar),
        },
        {
          href: "/accounting/accounts",
          label: pageName("chartOfAccounts", ar),
        },
      ],
    },
    {
      section: "people",
      label: ar ? "المشتركون" : "Members",
      icon: UsersRound,
      permissionModule: "hr",
      subItems: [
        {
          href: "/hr",
          label: pageName("members", ar),
        },
        {
          href: "/hr/departments",
          label: pageName("departments", ar),
        },
        {
          href: "/hr/attendance",
          label: pageName("attendance", ar),
        },
        {
          href: "/hr/leave",
          label: ar ? "الإجازات" : "Leave",
        },
        {
          href: "/hr/payroll",
          needs: "view_salary",
          label: pageName("payroll", ar),
        },
      ],
    },
    {
      section: "supply",
      label: ar ? "الموردون" : "Suppliers",
      icon: Truck,
      permissionModule: "suppliers",
      subItems: [
        {
          href: "/suppliers",
          label: pageName("suppliers", ar),
        },
        {
          href: "/suppliers/cost-centers",
          label: pageName("costCentres", ar),
        },
      ],
    },
    {
      section: "supply",
      label: ar ? "المشتريات" : "Procurement",
      icon: ShoppingCart,
      permissionModule: "procurement",
      subItems: [
        {
          href: "/procurement/requests",
          label: pageName("purchaseRequests", ar),
        },
        {
          href: "/procurement/orders",
          label: pageName("purchaseOrders", ar),
        },
        {
          href: "/procurement/invoices",
          label: pageName("supplierInvoices", ar),
        },
        {
          href: "/procurement/match",
          label: pageName("threeWayMatch", ar),
        },
        {
          href: "/procurement/spend",
          label: pageName("procurementSpend", ar),
        },
      ],
    },
    {
      section: "supply",
      label: ar ? "المخزون" : "Inventory",
      icon: Boxes,
      permissionModule: "inventory",
      subItems: [
        {
          href: "/inventory",
          label: pageName("inventory", ar),
        },
        {
          href: "/inventory/requisitions",
          label: pageName("storeRequisitions", ar),
        },
        {
          href: "/inventory/reorder",
          label: pageName("reorder", ar),
        },
        {
          href: "/inventory/items",
          label: pageName("inventoryItems", ar),
        },
        {
          href: "/inventory/locations",
          label: pageName("stores", ar),
        },
        {
          href: "/inventory/moves",
          label: pageName("stockLedger", ar),
        },
      ],
    },
    {
      section: "admin",
      href: "/users",
      label: pageName("users", ar),
      icon: UserCheck,
      permissionModule: "users",
    },
    {
      section: "admin",
      href: "/properties",
      label: pageName("properties", ar),
      icon: Hotel,
      permissionModule: "properties",
    },
    {
      section: "admin",
      // Licensing is the platform owner's screen: super admin only, and no
      // module permission can grant it to anyone else.
      href: "/licenses",
      label: pageName("licenses", ar),
      icon: KeyRound,
      superAdminOnly: true,
    },
    {
      section: "admin",
      href: "/portal",
      label: pageName("portal", ar),
      icon: Globe,
      permissionModule: "portal_content",
    },
    {
      section: "admin",
      href: "/settings",
      label: pageName("settings", ar),
      icon: Settings,
      permissionModule: "settings",
    },
    {
      section: "insights",
      href: "/activity-log",
      label: pageName("activityLog", ar),
      icon: Activity,
      permissionModule: "activity_log",
    },
  ];

  // A real title per route, so the tab, history and a shared link all say
  // where the person is, in the language they are reading.
  useEffect(() => {
    const path = location.split("?")[0];
    const match = [...navItems]
      .filter((item) => Boolean(item.href))
      .sort((a, b) => (b.href ?? "").length - (a.href ?? "").length)
      .find((item) => {
        const href = item.href ?? "";
        // Routes carry the active property slug (/taal_housing/users), while
        // the nav entries hold the bare path, so match on the tail.
        return (
          path === href || path.endsWith(href) || path.includes(`${href}/`)
        );
      });
    document.title = match?.label ? `${match.label} · BedOps` : "BedOps";
  }, [location, ar, navItems]);

  const visibleNavItems = navItems
    .map((n) => ({
      ...n,
      subItems: n.subItems?.filter(
        (sub) =>
          !sub.needs ||
          !n.permissionModule ||
          can(n.permissionModule, sub.needs),
      ),
    }))
    .filter((n) => {
      if (
        n.superAdminOnly &&
        !isSuperAdmin &&
        !(n.permissionModule && canView(n.permissionModule))
      )
        return false;
      if (n.permissionModules && n.permissionModules.length > 0) {
        if (!n.permissionModules.some((m) => canView(m))) return false;
      } else if (n.permissionModule && !canView(n.permissionModule)) {
        return false;
      }
      return true;
    });

  const isActive = (href: string, exact: boolean = false) => {
    const fullHref = buildNavHref(href);
    const cleanLocation = location.split("?")[0].replace(/\/$/, "");
    const cleanFullHref = fullHref.replace(/\/$/, "");
    const currentSubPath = cleanLocation.replace(/^\/[^/]+/, "") || "/";
    const cleanHref = href.replace(/\/$/, "");

    if (
      cleanLocation === cleanFullHref ||
      cleanLocation === cleanHref ||
      currentSubPath === cleanHref
    ) {
      return true;
    }

    if (exact || href === "/reports") {
      return false;
    }

    return (
      cleanHref !== "" &&
      cleanHref !== "/" &&
      (cleanLocation.startsWith(cleanFullHref + "/") ||
        currentSubPath.startsWith(cleanHref + "/"))
    );
  };

  // Module sub-navigation.
  //
  // Every ERP module is a place of its own: it has a top-level route, and when
  // it has more than one screen those screens are tabs at the top of the
  // content area. That is what makes /inventory or /procurement a URL a person
  // can be sent to and land inside the module, with its own navigation, rather
  // than a page buried somewhere under one dashboard.
  const activeModuleNav = visibleNavItems.find(
    (item) =>
      !!item.subItems &&
      item.subItems.length > 1 &&
      item.subItems.some((sub) => isActive(sub.href, true)),
  );

  const renderModuleTabs = () => {
    const tabs = activeModuleNav?.subItems;
    if (!tabs || tabs.length < 2) return null;
    return (
      <div className="mb-4 flex flex-wrap items-center gap-1 rounded-lg border bg-card/60 p-1">
        {tabs.map((sub) => {
          const active = isActive(sub.href, true);
          return (
            <Link
              key={sub.href}
              href={buildNavHref(sub.href)}
              className={
                active
                  ? "rounded-md bg-primary/15 px-3 py-1.5 text-sm font-medium text-primary"
                  : "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
              }
            >
              {sub.label}
            </Link>
          );
        })}
      </div>
    );
  };

  // The path without the property prefix: what the sidebar marks as active.
  const currentSubPath = (() => {
    const clean = location.split("?")[0].replace(/\/$/, "");
    return clean.replace(/^\/[^/]+/, "") || "/";
  })();

  // The nav config, reshaped into the sections the sidebar component takes.
  const sidebarSections: SidebarSection[] = NAV_SECTIONS.map((section) => ({
    id: section.id,
    label: ar ? section.labelAr : section.labelEn,
    items: visibleNavItems
      .filter((item) => item.section === section.id)
      .map((item) => {
        const Icon = item.icon;
        return {
          id: item.href ?? item.label,
          label: item.label,
          href: item.href,
          icon: Icon ? <Icon className="h-4 w-4" /> : undefined,
          children: item.subItems?.map((sub) => ({
            href: sub.href,
            label: sub.label,
          })),
        };
      }),
  })).filter((section) => section.items.length > 0);

  const renderSidebar = () => (
    <div className="flex h-full flex-col bg-sidebar backdrop-blur-xl text-sidebar-foreground w-64 border-r border-white/10 shadow-[4px_0_24px_-10px_rgba(0,0,0,0.1)] dark:shadow-[4px_0_24px_-10px_rgba(0,0,0,0.5)]">
      <div className="px-6 py-5 flex flex-col items-center gap-3 border-b border-white/5 relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-3xl pointer-events-none -translate-y-1/2 translate-x-1/4" />

        {systemLogo ? (
          <img
            decoding="async"
            loading="lazy"
            src={systemLogo}
            alt="Logo"
            className="h-12 w-auto max-w-[160px] object-contain drop-shadow-md z-10 relative"
            fetchPriority="high"
          />
        ) : (
          <img
            decoding="async"
            loading="lazy"
            src="/brand/bedops-mark-ivory.svg"
            alt=""
            aria-hidden="true"
            width={48}
            height={48}
            className="h-12 w-12 shrink-0 z-10 relative"
          />
        )}
        <div className="text-center z-10 relative">
          <span className="text-base font-extrabold tracking-tight leading-none block text-sidebar-foreground">
            {systemName}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-4 px-3 flex flex-col gap-1.5 no-scrollbar">
        {NAV_SECTIONS.map((section) => {
          const sectionItems = visibleNavItems.filter(
            (n) => n.section === section.id,
          );
          if (sectionItems.length === 0) return null;
          return (
            <Fragment key={section.id}>
              <p className="mb-1 mt-3 px-3 text-xs font-semibold uppercase tracking-widest text-sidebar-foreground/40 first:mt-0">
                {ar ? section.labelAr : section.labelEn}
              </p>
              {sectionItems.map((item, idx) => {
                if (item.subItems) {
                  const groupKey =
                    item.subItems[0]?.href.split("/")[1] || String(idx);
                  const isGroupActive = item.subItems.some((s) =>
                    isActive(s.href, true),
                  );
                  const open = openGroups[groupKey] ?? isGroupActive;
                  return (
                    <div key={idx} className="mb-1">
                      <button
                        onClick={() =>
                          setOpenGroups((prev) => ({
                            ...prev,
                            [groupKey]: !open,
                          }))
                        }
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all duration-300 ${
                          isGroupActive
                            ? "bg-sidebar-primary/15 text-sidebar-primary font-semibold"
                            : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                        }`}
                      >
                        <div
                          className={`p-1.5 rounded-lg transition-colors ${isGroupActive ? "bg-gold/20 text-gold" : "text-sidebar-foreground/70"}`}
                        >
                          <item.icon className="h-4 w-4 flex-shrink-0" />
                        </div>
                        <span className="flex-1 text-start font-medium">
                          {item.label}
                        </span>
                        {open ? (
                          <ChevronDown className="h-4 w-4 flex-shrink-0 opacity-50" />
                        ) : (
                          <ChevronRight
                            className={`h-4 w-4 flex-shrink-0 opacity-50 transition-transform ${ar ? "rotate-180" : ""}`}
                          />
                        )}
                      </button>
                      <div
                        className={`overflow-hidden transition-all duration-300 ease-in-out ${open ? "max-h-96 opacity-100 mt-1.5" : "max-h-0 opacity-0"}`}
                      >
                        <div
                          className={`${ar ? "mr-6 pr-3 border-r-2" : "ml-6 pl-3 border-l-2"} border-border/40 flex flex-col gap-1`}
                        >
                          {item.subItems.map((sub, sIdx) => {
                            const active = isActive(sub.href, true);
                            return (
                              <Link
                                key={sIdx}
                                href={buildNavHref(sub.href)}
                                onClick={() => setIsMobileMenuOpen(false)}
                              >
                                <span
                                  className={`block px-3 py-2 text-sm rounded-lg transition-all duration-200 ${
                                    active
                                      ? "bg-gold text-white font-semibold shadow-md shadow-gold/20 translate-x-1"
                                      : "text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 hover:translate-x-1"
                                  }`}
                                >
                                  {sub.label}
                                </span>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                }

                const active = isActive(item.href!);
                return (
                  <Link
                    key={idx}
                    href={buildNavHref(item.href!)}
                    onClick={() => setIsMobileMenuOpen(false)}
                  >
                    <span
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all duration-300 ${
                        active
                          ? "bg-sidebar-primary text-sidebar-primary-foreground font-semibold shadow-lg shadow-sidebar-primary/25 scale-[1.02]"
                          : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground hover:scale-[1.01]"
                      }`}
                    >
                      <div
                        className={`p-1.5 rounded-lg transition-colors ${active ? "bg-white/20 text-white" : "text-sidebar-foreground/70"}`}
                      >
                        <item.icon className={`h-4 w-4 flex-shrink-0`} />
                      </div>
                      <span className="font-medium">{item.label}</span>
                      {active && (
                        <span className="ml-auto w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                      )}
                    </span>
                  </Link>
                );
              })}
            </Fragment>
          );
        })}
      </div>
    </div>
  );

  // The property requires two-step verification for this role and it is not
  // set up yet: the server refuses everything else, so show only the setup.
  if ((user as any)?.mfaSetupRequired) {
    return (
      <TwoFactorSetupGate ar={ar} onLogout={() => logoutMutation.mutate()} />
    );
  }

  return (
    <>
      <ChangePasswordDialog
        open={changePasswordOpen}
        onOpenChange={setChangePasswordOpen}
      />
      <TwoFactorDialog
        ar={ar}
        open={twoFactorOpen}
        onOpenChange={setTwoFactorOpen}
      />
      <Dialog open={devicesOpen} onOpenChange={setDevicesOpen}>
        <DialogContent className="max-w-lg" dir={dir}>
          <DialogHeader>
            <DialogTitle>{ar ? "أجهزتي" : "My devices"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "الأجهزة اللي حسابك مسجّل دخول منها دلوقتي. لو فيه جهاز مش بتاعك اعمله خروج وغيّر كلمة المرور."
                : "Devices currently signed in to your account. If you don't recognise one, sign it out and change your password."}
            </DialogDescription>
          </DialogHeader>
          {devicesOpen && <SessionsList ar={ar} userId={null} />}
        </DialogContent>
      </Dialog>
      <div
        className="flex h-screen h-[100dvh] w-full bg-background overflow-hidden"
        dir={dir}
      >
        <div className="hidden md:block flex-shrink-0">
          <AppSidebar
            sections={sidebarSections}
            variant="navy"
            activePath={currentSubPath}
            collapsed={sidebarCollapsed}
            onToggleCollapsed={() => setSidebarCollapsed((value) => !value)}
            onOpenSearch={() =>
              window.dispatchEvent(
                new KeyboardEvent("keydown", {
                  key: "k",
                  ctrlKey: true,
                  bubbles: true,
                }),
              )
            }
            onSelect={(href) => setLocation(buildNavHref(href))}
            rtl={ar}
          />
        </div>

        <div className="flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-50 h-14 border-b border-border bg-card flex items-center justify-between px-3 sm:px-6 shrink-0 shadow-sm">
            <div className="flex items-center gap-2 sm:gap-3">
              <Sheet open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="md:hidden min-h-[44px] min-w-[44px] p-2"
                    aria-label={ar ? "القائمة" : "Menu"}
                  >
                    <Menu className="h-5 w-5" />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side={dir === "rtl" ? "right" : "left"}
                  className="p-0 w-64 bg-sidebar border-none"
                >
                  <div className="flex flex-col h-full">
                    <div className="flex-1 min-h-0 overflow-y-auto">
                      {renderSidebar()}
                    </div>
                    {/* The header theme button is hidden below sm, so the drawer
                        carries it on a phone. */}
                    <div className="border-t border-border p-2">
                      <Button
                        variant="ghost"
                        className="w-full justify-start gap-2"
                        onClick={() =>
                          setTheme(theme === "dark" ? "light" : "dark")
                        }
                      >
                        {theme === "dark" ? (
                          <Sun className="h-4 w-4" />
                        ) : (
                          <Moon className="h-4 w-4" />
                        )}
                        {ar ? "تبديل المظهر" : "Toggle theme"}
                      </Button>
                    </div>
                  </div>
                </SheetContent>
              </Sheet>

              {/* Property Switcher in Topbar with property logo */}
              {(canSwitchOrViewProperties || activeProperty) &&
                (canSwitchOrViewProperties || properties.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        data-testid="property-switcher-trigger"
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-primary/8 border border-primary/15 hover:bg-primary/12 transition-colors cursor-pointer"
                      >
                        {activePropertyId === "all" ? (
                          <LayoutGrid className="w-3.5 h-3.5 text-sidebar-primary flex-shrink-0" />
                        ) : activeProperty && (activeProperty as any).logo ? (
                          <img
                            decoding="async"
                            loading="lazy"
                            src={(activeProperty as any).logo}
                            alt=""
                            className="h-6 w-auto max-w-[56px] rounded object-contain flex-shrink-0"
                          />
                        ) : (
                          <Building2 className="w-3.5 h-3.5 text-sidebar-primary flex-shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-sidebar-primary truncate max-w-[140px]">
                          {activePropertyId === "all"
                            ? ar
                              ? "جميع الفنادق"
                              : "All Properties"
                            : activeProperty
                              ? activeProperty.displayName ||
                                activeProperty.name
                              : ar
                                ? "اختر الفندق"
                                : "Select Property"}
                        </span>
                        {canSwitchOrViewProperties &&
                          activeProperty &&
                          activePropertyId !== "all" && (
                            <span className="text-xs font-mono text-sidebar-foreground/70 uppercase bg-muted px-1 rounded">
                              {activeProperty.code}
                            </span>
                          )}
                        <ChevronsUpDown className="w-3 h-3 text-sidebar-primary/50 flex-shrink-0" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="w-60" align="start">
                      <div className="flex items-center justify-between px-2 py-1.5">
                        <DropdownMenuLabel className="p-0 text-xs text-sidebar-foreground/70 uppercase tracking-wide">
                          {ar ? "تبديل الفندق" : "Switch Property"}
                        </DropdownMenuLabel>
                        {isSuperAdmin && (
                          <span className="text-xs text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-0.5">
                            {ar ? "إدارة عليا" : "Executive"}
                          </span>
                        )}
                      </div>
                      <DropdownMenuSeparator />
                      {/* Offered to anyone who may see every property: a user
                          holding properties.view could reach /all/ by URL and
                          get the right screens, but had no control to choose
                          it - so the choice existed and could not be made. */}
                      {canSeeAllProperties && (
                        <DropdownMenuItem
                          data-testid="property-item-all"
                          onClick={() => handleSwitchProperty("all")}
                          className="flex items-center gap-2 cursor-pointer border-b border-border/50 mb-1.5 bg-primary/5 hover:bg-primary/10 transition-colors"
                        >
                          <Check
                            className={`w-3.5 h-3.5 ${activePropertyId === "all" ? "opacity-100 text-primary" : "opacity-0"}`}
                          />
                          <div className="w-6 h-6 rounded-md bg-primary/15 flex items-center justify-center text-primary flex-shrink-0">
                            <LayoutGrid className="w-3.5 h-3.5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-xs truncate text-primary dark:text-primary">
                                {ar ? "جميع الفنادق" : "All Properties"}
                              </p>
                              <Badge
                                variant="outline"
                                className="text-xs px-1 py-0 bg-primary/15 text-primary dark:text-primary border-primary/30"
                              >
                                {isSuperAdmin
                                  ? ar
                                    ? "مسؤول النظام"
                                    : "Super Admin"
                                  : ar
                                    ? "كل الفنادق"
                                    : "Every property"}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground line-clamp-1">
                              {ar
                                ? "تجميع إجمالي لكافة الفنادق والسكيما"
                                : "Aggregated multi-tenant enterprise overview"}
                            </p>
                          </div>
                        </DropdownMenuItem>
                      )}
                      {properties.map((p) => (
                        <DropdownMenuItem
                          key={p.id}
                          data-testid={`property-item-${p.id}`}
                          onClick={() => handleSwitchProperty(p.id)}
                          className="flex items-center gap-2 cursor-pointer"
                        >
                          <Check
                            className={`w-3.5 h-3.5 ${activePropertyId !== "all" && activeProperty?.id === p.id ? "opacity-100 text-sidebar-primary" : "opacity-0"}`}
                          />
                          <div className="flex-1 min-w-0">
                            <p className="font-medium text-sm truncate">
                              {p.displayName || p.name}
                            </p>
                            <p className="text-xs text-sidebar-foreground/70 font-mono">
                              {p.code}
                            </p>
                          </div>
                          {p.status !== "active" && (
                            <Badge variant="outline" className="text-xs py-0">
                              inactive
                            </Badge>
                          )}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : activeProperty ? (
                  <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-primary/8 border border-primary/15">
                    {(activeProperty as any).logo ? (
                      <img
                        decoding="async"
                        loading="lazy"
                        src={(activeProperty as any).logo}
                        alt=""
                        className="h-6 w-auto max-w-[56px] rounded object-contain flex-shrink-0"
                      />
                    ) : (
                      <Building2 className="w-3.5 h-3.5 text-sidebar-primary" />
                    )}
                    <span className="text-xs font-semibold text-sidebar-primary truncate max-w-[140px]">
                      {activeProperty.displayName || activeProperty.name}
                    </span>
                    {canSwitchOrViewProperties && (
                      <span className="ml-1 text-xs font-mono text-sidebar-foreground/70 uppercase bg-muted px-1 rounded">
                        {activeProperty.code}
                      </span>
                    )}
                  </div>
                ) : null)}
            </div>

            <div className="flex items-center gap-1">
              <QuickSearch
                ar={ar}
                propertyId={
                  typeof activePropertyId === "number" ? activePropertyId : null
                }
                properties={properties.map((property) => ({
                  id: property.id,
                  name: property.displayName || property.name,
                  code: property.code,
                }))}
                onSwitchProperty={handleSwitchProperty}
                pages={visibleNavItems.flatMap((n) =>
                  n.subItems && n.subItems.length
                    ? n.subItems.map((sub) => ({
                        label: `${n.label} › ${sub.label}`,
                        href: sub.href,
                      }))
                    : n.href
                      ? [{ label: n.label, href: n.href }]
                      : [],
                )}
                buildNavHref={buildNavHref}
              />
              <DropdownMenu
                open={notifOpen}
                onOpenChange={(open) => {
                  setNotifOpen(open);
                }}
              >
                <div className="relative">
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      title={ar ? "الإشعارات" : "Notifications"}
                    >
                      <Bell className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  {notifCount > 0 && (
                    <span className="pointer-events-none absolute -top-1 -right-1 h-4 min-w-4 px-0.5 flex items-center justify-center rounded-full bg-red-500 text-white text-xs font-bold leading-none z-10">
                      {notifCount > 99 ? "99+" : notifCount}
                    </span>
                  )}
                </div>
                <DropdownMenuContent
                  align="end"
                  className="w-80 max-h-[480px] overflow-y-auto"
                >
                  <DropdownMenuLabel className="flex items-center justify-between pb-1">
                    <span>{ar ? "الإشعارات" : "Notifications"}</span>
                    <div className="flex items-center gap-2">
                      {allNotifications.length > 0 && (
                        <Badge variant="secondary" className="text-xs">
                          {notifCount} {ar ? "جديد" : "new"}
                        </Badge>
                      )}
                      {notifCount > 0 && (
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            markAllSeen();
                          }}
                          className="text-xs text-sidebar-primary hover:underline font-medium flex items-center gap-1"
                        >
                          <CheckCheck className="w-3 h-3" />
                          {ar ? "قراءة الكل" : "Mark all read"}
                        </button>
                      )}
                    </div>
                  </DropdownMenuLabel>
                  {/* Category Filter Pills */}
                  <div className="flex items-center gap-1 px-2.5 pb-2 pt-1 overflow-x-auto border-b border-border/40">
                    {[
                      { id: "all", label: ar ? "الكل" : "All" },
                      {
                        id: "accommodation",
                        label: ar ? "تسكين وحجوزات" : "Housing",
                      },
                      {
                        id: "maintenance",
                        label: ar ? "صيانة" : "Maintenance",
                      },
                      {
                        id: "housekeeping",
                        label: ar ? "نظافة" : "Housekeeping",
                      },
                      { id: "profiles", label: ar ? "ساكنين" : "Profiles" },
                    ].map((cat) => (
                      <button
                        key={cat.id}
                        onClick={(e) => {
                          e.preventDefault();
                          setNotifCategory(cat.id);
                        }}
                        className={`px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                          notifCategory === cat.id
                            ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                            : "bg-muted/70 text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                  {notifications.length === 0 ? (
                    <div className="py-6 text-center">
                      <Bell className="w-8 h-8 mx-auto mb-2 opacity-20" />
                      <p className="text-sm text-sidebar-foreground/70">
                        {ar
                          ? "لا توجد إشعارات حالياً"
                          : "No notifications right now"}
                      </p>
                    </div>
                  ) : (
                    notifications.map((n) => {
                      const isSeen = seenIds.has(n.id);
                      const notifHref =
                        n.targetUrl ||
                        (n.type === "OVERDUE_CHECKOUT" ||
                        n.type === "UPCOMING_CHECKOUT" ||
                        n.type === "NO_CHECKOUT_DATE"
                          ? "/accommodation/in-house"
                          : n.type === "RESERVATION_CHECKIN"
                            ? "/accommodation/reservations"
                            : n.type === "PENDING_HOSTING"
                              ? "/accommodation/guest-hosting"
                              : n.type === "HOSTING_REQUEST_PENDING"
                                ? `/hosting-requests/${n.entityId}`
                                : n.type === "OPEN_MAINTENANCE" ||
                                    n.type === "EMERGENCY_MAINTENANCE"
                                  ? "/maintenance"
                                  : n.type === "DIRTY_ROOMS"
                                    ? "/housekeeping"
                                    : n.type === "OUT_OF_SERVICE_ROOMS"
                                      ? "/housing"
                                      : n.type === "EXPIRING_CONTRACT"
                                        ? "/profiles"
                                        : n.type === "UNASSIGNED_PROFILES"
                                          ? "/accommodation/in-house"
                                          : n.type === "EXPIRED_KEYS"
                                            ? "/housing"
                                            : n.type === "UNREAD_PORTAL_CHAT" ||
                                                n.type === "PENDING_EVALUATION"
                                              ? "/portal"
                                              : "/dashboard");
                      return (
                        <DropdownMenuItem
                          key={n.id}
                          className={`flex items-start gap-2.5 p-3 cursor-pointer group ${!isSeen ? "bg-primary/5" : ""}`}
                          onClick={(e) => {
                            markOneSeen(n.id, e);
                            setNotifOpen(false);
                            setTimeout(() => setLocation(notifHref), 50);
                          }}
                        >
                          <NotificationIcon type={n.type} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <p className="font-semibold text-xs">
                                {ar ? n.titleAr : n.title}
                              </p>
                              {!isSeen && (
                                <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />
                              )}
                            </div>
                            <p className="text-xs text-sidebar-foreground/70 mt-0.5 line-clamp-2">
                              {ar ? n.descriptionAr : n.description}
                            </p>
                            <Badge
                              variant="outline"
                              className={`mt-1 text-xs py-0 px-1.5 h-4 ${
                                n.priority === "high"
                                  ? "border-red-300 text-red-600"
                                  : n.priority === "medium"
                                    ? "border-amber-300 text-amber-600"
                                    : "border-gray-300 text-gray-500"
                              }`}
                            >
                              {n.priority === "high"
                                ? ar
                                  ? "عالية"
                                  : "High"
                                : n.priority === "medium"
                                  ? ar
                                    ? "متوسطة"
                                    : "Medium"
                                  : ar
                                    ? "منخفضة"
                                    : "Low"}
                            </Badge>
                          </div>
                          {!isSeen && (
                            <button
                              onClick={(e) => markOneSeen(n.id, e)}
                              className="opacity-0 group-hover:opacity-100 transition-opacity ml-1 flex-shrink-0 text-sidebar-foreground/70 hover:text-sidebar-foreground"
                              title={ar ? "تعليم كمقروء" : "Mark as read"}
                            >
                              <span className="text-xs">✓</span>
                            </button>
                          )}
                        </DropdownMenuItem>
                      );
                    })
                  )}
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title={ar ? "اللغة" : "Language"}
                  >
                    <Languages className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() => setLanguage("en")}
                    className={
                      language === "en" ? "bg-accent font-semibold" : ""
                    }
                  >
                    English
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setLanguage("ar")}
                    className={
                      language === "ar" ? "bg-accent font-semibold" : ""
                    }
                  >
                    العربية
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="hidden sm:inline-flex h-8 w-8"
                    title={ar ? "المظهر" : "Theme"}
                  >
                    <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
                    <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() => setTheme("light")}
                    className="gap-2"
                  >
                    <Sun className="h-4 w-4 text-amber-500" />
                    <span>{ar ? "فاتح" : "Light"}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setTheme("dark")}
                    className="gap-2"
                  >
                    <Moon className="h-4 w-4 text-indigo-400" />
                    <span>{ar ? "داكن" : "Dark"}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setTheme("system")}
                    className="gap-2"
                  >
                    <Laptop className="h-4 w-4 text-muted-foreground" />
                    <span>{ar ? "تلقائي (النظام)" : "System"}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="hidden md:flex items-center gap-2 ml-1 pl-3 border-l border-border hover:opacity-80 transition-opacity cursor-pointer">
                    <Avatar className="h-7 w-7">
                      <AvatarFallback className="bg-primary text-sidebar-primary-foreground text-xs font-bold">
                        {user?.username?.substring(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex flex-col text-start">
                      <span className="text-xs font-semibold leading-tight flex items-center gap-1">
                        {user?.username}
                      </span>
                      {isSuperAdmin && (
                        <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                          {ar ? "مدير النظام" : "Super Admin"}
                        </span>
                      )}
                    </div>
                    <ChevronDown className="w-3.5 h-3.5 text-sidebar-foreground/70" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold">{user?.username}</p>
                        {isSuperAdmin && (
                          <Badge
                            variant="outline"
                            className="text-xs px-1 py-0 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                          >
                            {ar ? "مسؤول النظام" : "Super Admin"}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-sidebar-foreground/70 capitalize mt-0.5">
                        {isSuperAdmin
                          ? ar
                            ? "صلاحيات سيادية شاملة"
                            : "Enterprise Root Access"
                          : user?.roles?.[0]?.replace(/_/g, " ")}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {isSuperAdmin && (
                    <>
                      <DropdownMenuItem
                        onClick={() => setLocation(buildNavHref("/properties"))}
                        className="cursor-pointer font-medium text-primary dark:text-primary gap-2"
                      >
                        <Building2 className="w-4 h-4 text-primary" />
                        <span>
                          {ar
                            ? "إدارة الفنادق والسكيمات"
                            : "Properties & Schemas"}
                        </span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  <DropdownMenuItem
                    onClick={() => setChangePasswordOpen(true)}
                    className="cursor-pointer"
                  >
                    <Lock className="w-4 h-4 mr-2" />
                    {ar ? "تغيير كلمة المرور" : "Change Password"}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setDevicesOpen(true)}
                    className="cursor-pointer"
                  >
                    <MonitorSmartphone className="w-4 h-4 mr-2" />
                    {ar ? "أجهزتي" : "My devices"}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setTwoFactorOpen(true)}
                    className="cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 mr-2" />
                    {ar ? "التحقق بخطوتين" : "Two-step verification"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => logoutMutation.mutate()}
                    className="cursor-pointer text-red-600"
                  >
                    <LogOut className="w-4 h-4 mr-2" />
                    {ar ? "تسجيل الخروج" : "Logout"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>
          <main className="flex-1 min-h-0 overflow-auto bg-background flex flex-col">
            <div className="flex-1 flex flex-col p-4 sm:p-6">
              <LicenseBanner />
              {activePropertyId === "all" &&
                location !== "/" &&
                !GLOBAL_SCREEN_PATHS.some((p) => location.includes(p)) && (
                  <div className="mb-4 rounded-lg border border-primary/30 dark:border-primary/40 bg-primary/10 dark:bg-primary/15 px-4 py-3 flex items-center gap-3 text-sm shadow-sm">
                    <LayoutGrid className="w-5 h-5 text-primary flex-shrink-0" />
                    <p className="text-primary dark:text-primary flex-1">
                      {ar
                        ? "أنت تتصفح جميع الفنادق حالياً. يرجى اختيار فندق محدد من قائمة الفنادق للوصول إلى هذه الصفحة."
                        : "You are currently viewing all properties. Please select a specific property from the dropdown to access this page."}
                    </p>
                  </div>
                )}
              {renderModuleTabs()}
              {children}
            </div>

            {/* Footer */}
            <footer className="py-3 border-t bg-card/30 backdrop-blur-sm mt-auto">
              <div className="container mx-auto flex flex-col items-center justify-center text-center px-4">
                <p className="text-xs md:text-sm font-semibold text-gold flex items-center justify-center">
                  {ar ? "حقوق النشر" : "Copyright"} &copy;{" "}
                  {new Date().getFullYear()} BedOps
                </p>
                <p className="text-xs md:text-sm mt-1">
                  <Link
                    href="/privacy"
                    className="text-muted-foreground underline underline-offset-4 hover:text-gold"
                  >
                    {ar ? "سياسة الخصوصية" : "Privacy policy"}
                  </Link>
                </p>
              </div>
            </footer>
          </main>
        </div>
      </div>
    </>
  );
}
