import { Suspense, lazy, useEffect } from "react";
import { AppShellSkeleton } from "@/components/ui/app-shell-skeleton";
import {
  Switch,
  Route,
  Router as WouterRouter,
  Redirect,
  useLocation,
} from "wouter";
import {
  MutationCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { PrintPreviewHost } from "@/components/PrintPreviewHost";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { LanguageProvider, useLanguage } from "@/context/LanguageContext";
import { PropertyProvider, useProperty } from "@/context/PropertyContext";
import {
  RESERVED_FIRST_SEGMENTS,
  findPropertyBySlug,
} from "@/lib/property-slug";
import { AppLayout } from "@/components/layout/AppLayout";
import { PropertyRequired } from "@/components/ui/property-required";
import { useWebSocket } from "@/hooks/use-websocket";
import { usePermission } from "@/hooks/use-permission";
import type { Module, Action } from "@/lib/permissions";
import NotFound from "@/pages/not-found";
import Login from "@/pages/login";
const Privacy = lazy(() => import("@/pages/privacy"));
const Dashboard = lazy(() => import("@/pages/dashboard"));
import { ErrorBoundary } from "@/components/ErrorBoundary";

import { showApiError } from "@/lib/api-error";
const Properties = lazy(() => import("@/pages/properties"));
const Licenses = lazy(() => import("@/pages/licenses"));
const SuppliersPage = lazy(() => import("@/pages/suppliers/index"));
const MembersPage = lazy(() => import("@/pages/memberships/index"));
const MembershipTiersPage = lazy(() => import("@/pages/memberships/tiers"));
const SportsPage = lazy(() => import("@/pages/sports/index"));
const SportActivityPage = lazy(() => import("@/pages/sports/activity-detail"));
const SportEnrolmentPage = lazy(() => import("@/pages/sports/enrolment"));
const RestaurantBoardPage = lazy(() => import("@/pages/restaurant/index"));
const RestaurantMenuPage = lazy(() => import("@/pages/restaurant/menu"));
const RestaurantCheckPage = lazy(() => import("@/pages/restaurant/check"));
const MemberDetailPage = lazy(
  () => import("@/pages/memberships/member-detail"),
);
const SubscriptionPage = lazy(() => import("@/pages/memberships/subscription"));
const AccountingEntriesPage = lazy(() => import("@/pages/accounting/index"));
const AccountingAccountsPage = lazy(
  () => import("@/pages/accounting/accounts"),
);
const AccountingAccountPage = lazy(
  () => import("@/pages/accounting/account-detail"),
);
const HrEmployeesPage = lazy(() => import("@/pages/hr/index"));
const HrEmployeePage = lazy(() => import("@/pages/hr/employee-detail"));
const HrDepartmentsPage = lazy(() => import("@/pages/hr/departments"));
const HrAttendancePage = lazy(() => import("@/pages/hr/attendance"));
const HrPayrollPage = lazy(() => import("@/pages/hr/payroll"));
const HrPayrollRunPage = lazy(() => import("@/pages/hr/payroll-run"));
const HrLeavePage = lazy(() => import("@/pages/hr/leave"));
const CostCentersPage = lazy(() => import("@/pages/suppliers/cost-centers"));
const PurchaseRequestsPage = lazy(() => import("@/pages/procurement/requests"));
const PurchaseOrdersPage = lazy(() => import("@/pages/procurement/orders"));
const PurchaseOrderDetailPage = lazy(
  () => import("@/pages/procurement/order-detail"),
);
const SupplierInvoicesPage = lazy(() => import("@/pages/procurement/invoices"));
const SupplierInvoiceDetailPage = lazy(
  () => import("@/pages/procurement/invoice-detail"),
);
const ThreeWayMatchPage = lazy(() => import("@/pages/procurement/match"));
const InventoryOverviewPage = lazy(() => import("@/pages/inventory/index"));
const StoreItemsPage = lazy(() => import("@/pages/inventory/items"));
const StoreRequisitionsPage = lazy(
  () => import("@/pages/inventory/requisitions"),
);
const ReorderPage = lazy(() => import("@/pages/inventory/reorder"));
const StoreLocationsPage = lazy(() => import("@/pages/inventory/locations"));
const StockLedgerPage = lazy(() => import("@/pages/inventory/moves"));
const FrontOffice = lazy(() => import("@/pages/front-office"));
const FrontOfficeBilling = lazy(() => import("@/pages/front-office/billing"));
const DeskPages = {
  Arrivals: lazy(() =>
    import("@/pages/front-office/desk-pages").then((m) => ({
      default: m.Arrivals,
    })),
  ),
  Departures: lazy(() =>
    import("@/pages/front-office/desk-pages").then((m) => ({
      default: m.Departures,
    })),
  ),
  InHouse: lazy(() =>
    import("@/pages/front-office/desk-pages").then((m) => ({
      default: m.InHouse,
    })),
  ),
  RoomAssignment: lazy(() =>
    import("@/pages/front-office/desk-pages").then((m) => ({
      default: m.RoomAssignment,
    })),
  ),
  ManageReservation: lazy(() =>
    import("@/pages/front-office/desk-pages").then((m) => ({
      default: m.ManageReservation,
    })),
  ),
};
const ManageEndOfDay = lazy(() => import("@/pages/front-office/end-of-day"));
const EndOfDayReports = lazy(
  () => import("@/pages/front-office/end-of-day-reports"),
);
const FrontOfficeAvailability = lazy(
  () => import("@/pages/front-office/availability"),
);
const FrontOfficeRates = lazy(() => import("@/pages/front-office/rates"));
const FrontOfficeBusinessDate = lazy(
  () => import("@/pages/front-office/business-date"),
);
const Housing = lazy(() => import("@/pages/housing"));
const Profiles = lazy(() => import("@/pages/profiles/index"));
const ProfileDetail = lazy(() => import("@/pages/profiles/detail"));
const Portal = lazy(() => import("@/pages/portal"));
const Reservations = lazy(() => import("@/pages/accommodation/reservations"));
const InHouse = lazy(() => import("@/pages/accommodation/in-house"));
const RoomAssignment = lazy(
  () => import("@/pages/accommodation/room-assignment"),
);
const GuestHosting = lazy(() => import("@/pages/accommodation/guest-hosting"));
const History = lazy(() => import("@/pages/accommodation/history"));
const GateScanner = lazy(() => import("@/pages/gate-scanner/index"));
const Housekeeping = lazy(() => import("@/pages/housekeeping"));
const Maintenance = lazy(() => import("@/pages/maintenance"));
const MaintenanceDetails = lazy(() => import("@/pages/maintenance-details"));
const Reports = lazy(() => import("@/pages/reports"));
const ReportConfiguration = lazy(
  () => import("@/pages/reports/ReportConfigurationPage"),
);
const Users = lazy(() => import("@/pages/users"));
const UserDetail = lazy(() => import("@/pages/users/detail"));
const ActivityLog = lazy(() => import("@/pages/activity-log"));
const Settings = lazy(() => import("@/pages/settings"));
const EditHostingRequest = lazy(
  () => import("@/pages/hosting-requests/EditHostingRequest"),
);
const HostingRequestsList = lazy(
  () => import("@/pages/hosting-requests/HostingRequestsList"),
);
const CreateHostingRequest = lazy(
  () => import("@/pages/hosting-requests/CreateHostingRequest"),
);
const HostingRequestDetail = lazy(
  () => import("@/pages/hosting-requests/HostingRequestDetail"),
);
const RoomServiceLandingPage = lazy(
  () => import("@/pages/room-service/RoomServiceLandingPage"),
);

// Profile Portal Pages (Moved to standalone app)

let mutationRefreshTimer: ReturnType<typeof setTimeout> | null = null;

const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    // A write that fails must say so. A screen that handles its own failure
    // keeps its own words; every other one gets the server's message here, so a
    // new screen cannot repeat the dead-button failure this was found by.
    onError: (error, _variables, _context, mutation) => {
      if (mutation.options.onError) return;
      showApiError(error);
    },
    onSuccess: (_data, _variables, _context, mutation) => {
      // Don't auto-invalidate all queries on auth mutations (login/logout)
      const mutationKey = mutation.options.mutationKey;
      if (
        Array.isArray(mutationKey) &&
        (mutationKey.includes("login") || mutationKey.includes("logout"))
      ) {
        return;
      }
      if (mutationRefreshTimer) clearTimeout(mutationRefreshTimer);
      mutationRefreshTimer = setTimeout(() => {
        // Every query, not only the ones on screen at this instant. The
        // "active" filter left a list that was not being observed - a tab you
        // are about to open, a query that was momentarily disabled - holding
        // yesterday's rows until a reload, which is the stale-list bug reported
        // on several screens. Screens that invalidate their own key still do;
        // this is the floor under them.
        queryClient.invalidateQueries();
      }, 120);
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: 1,
    },
  },
});

/**
 * Global WebSocket Provider - stays mounted for the entire app session
 * This ensures WebSocket connection persists across route changes
 */
function WebSocketProvider({ children }: { children: React.ReactNode }) {
  useWebSocket();
  return <>{children}</>;
}

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return <AppShellSkeleton />;
  if (!isAuthenticated) return <Redirect to="/login" />;
  return <AppLayout>{children}</AppLayout>;
}

/** Renders `children` if user has permission, else redirects to /dashboard */
/**
 * The modules whose screens are not about one hotel: they either read across
 * properties or hold no property data at all. Every other screen is scoped to
 * one property, and with the switcher on "all properties" the API answers 400 -
 * which used to render an empty chart of accounts with live create and import
 * buttons, or "this room was not found". Those screens now ask for a property
 * first, the same panel the front office already used.
 */
const GLOBAL_MODULES = new Set<Module>([
  "dashboard",
  "properties",
  "users",
  "settings",
  "activity_log",
  "reports",
]);

function PermissionLayout({
  module,
  modules,
  action = "view",
  children,
}: {
  module?: Module;
  modules?: Module[];
  action?: Action;
  children: React.ReactNode;
}) {
  const { isAuthenticated, isLoading } = useAuth();
  const { can } = usePermission();
  const { language } = useLanguage();
  const { activePropertyId } = useProperty();
  const ar = language === "ar";

  if (isLoading) return <AppShellSkeleton />;
  if (!isAuthenticated) return <Redirect to="/login" />;

  // Strictly check permission (single module or any module from modules list)
  const targetModules = modules || (module ? [module] : []);
  const hasAccess = targetModules.some((m) => can(m, action));

  const needsProperty = (modules || (module ? [module] : [])).some(
    (m) => !GLOBAL_MODULES.has(m),
  );
  if (hasAccess && needsProperty && activePropertyId === "all") {
    return (
      <AppLayout>
        <PropertyRequired />
      </AppLayout>
    );
  }

  if (!hasAccess) {
    return (
      <AppLayout>
        <div className="flex flex-col items-center justify-center h-full gap-5 py-24 px-4 text-center">
          <div className="w-20 h-20 rounded-3xl bg-red-500/10 border border-red-500/20 flex items-center justify-center shadow-lg shadow-red-500/5">
            <svg
              className="w-10 h-10 text-red-600 dark:text-red-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          <div className="space-y-2 max-w-md">
            <h2 className="text-2xl font-bold tracking-tight text-foreground">
              {ar ? "غير مصرح بالدخول (403)" : "Access Denied (403)"}
            </h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {ar
                ? "ليس لديك صلاحية لعرض أو استخدام هذه الصفحة. تم إغلاق هذا الموديول لحسابك. يرجى التواصل مع مسؤول النظام لطلب الصلاحية."
                : "You don't have permission to access this page. This module is restricted for your account. Contact your administrator to request access."}
            </p>
          </div>
          <div className="flex gap-3 mt-2">
            <a
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-all shadow-sm"
            >
              {ar ? "العودة للرئيسية" : "Go to Home"}
            </a>
          </div>
        </div>
      </AppLayout>
    );
  }

  return <AppLayout>{children}</AppLayout>;
}

interface AppRouteDef {
  path: string;
  module?: Module;
  modules?: Module[];
  action?: Action;
  component: React.ComponentType;
}

const APP_ROUTES: AppRouteDef[] = [
  { path: "/dashboard", module: "dashboard", component: Dashboard },
  { path: "/room-space-view", module: "housing", component: Housing },
  { path: "/housing", module: "housing", component: Housing },
  {
    path: "/housing/rooms/:id",
    module: "housing",
    component: lazy(() => import("@/pages/housing/room-detail")),
  },
  { path: "/profiles/:id", module: "profiles", component: ProfileDetail },
  { path: "/profiles", module: "profiles", component: Profiles },
  {
    path: "/accommodation/reservations",
    module: "reservations",
    component: Reservations,
  },
  {
    path: "/accommodation/in-house",
    module: "accommodation",
    component: InHouse,
  },
  { path: "/gate-scanner", module: "gate", component: GateScanner },
  {
    path: "/accommodation/room-assignment",
    module: "accommodation",
    component: RoomAssignment,
  },
  {
    path: "/accommodation/guest-hosting",
    module: "guest_hosting",
    component: GuestHosting,
  },
  {
    path: "/accommodation/history",
    module: "accommodation",
    component: History,
  },
  { path: "/housekeeping", module: "housekeeping", component: Housekeeping },
  {
    path: "/maintenance/:id",
    modules: ["maintenance", "housekeeping"],
    component: MaintenanceDetails,
  },
  {
    path: "/maintenance",
    modules: ["maintenance", "housekeeping"],
    component: Maintenance,
  },
  {
    path: "/reports/configuration",
    module: "reports",
    action: "config",
    component: ReportConfiguration,
  },
  {
    path: "/front-office/billing",
    module: "front_office",
    component: FrontOfficeBilling,
  },
  {
    path: "/front-office/availability",
    module: "front_office",
    component: FrontOfficeAvailability,
  },
  {
    path: "/front-office/rates",
    module: "front_office",
    component: FrontOfficeRates,
  },
  {
    path: "/front-office/business-date",
    module: "front_office",
    component: FrontOfficeBusinessDate,
  },
  {
    path: "/front-desk/arrivals",
    module: "front_office",
    component: DeskPages.Arrivals,
  },
  {
    path: "/front-desk/departures",
    module: "front_office",
    component: DeskPages.Departures,
  },
  {
    path: "/front-desk/in-house",
    module: "front_office",
    component: DeskPages.InHouse,
  },
  {
    path: "/front-desk/room-assignment",
    module: "front_office",
    component: DeskPages.RoomAssignment,
  },
  {
    path: "/front-desk/manage-reservation",
    module: "front_office",
    component: DeskPages.ManageReservation,
  },
  {
    path: "/front-office/end-of-day",
    module: "front_office",
    component: ManageEndOfDay,
  },
  {
    path: "/front-office/end-of-day-reports",
    module: "front_office",
    component: EndOfDayReports,
  },
  { path: "/front-office", module: "front_office", component: FrontOffice },
  { path: "/reports", module: "reports", component: Reports },
  { path: "/users/:id", module: "users", component: UserDetail },
  { path: "/users", module: "users", component: Users },
  { path: "/properties", module: "properties", component: Properties },
  {
    path: "/properties/:id",
    module: "properties",
    component: lazy(() => import("@/pages/properties/property-detail")),
  },
  { path: "/licenses", module: "properties", component: Licenses },
  // ERP · suppliers module
  {
    path: "/suppliers/cost-centers",
    module: "suppliers",
    component: CostCentersPage,
  },
  { path: "/suppliers", module: "suppliers", component: SuppliersPage },
  {
    path: "/suppliers/:id",
    module: "suppliers",
    component: lazy(() => import("@/pages/suppliers/detail")),
  },
  {
    path: "/memberships",
    module: "memberships",
    action: "view",
    component: MembersPage,
  },
  {
    path: "/memberships/tiers",
    module: "memberships",
    action: "view",
    component: MembershipTiersPage,
  },
  {
    path: "/memberships/tiers/:id",
    module: "memberships",
    component: lazy(() => import("@/pages/memberships/tier-detail")),
  },
  {
    path: "/memberships/subscriptions/:id",
    module: "memberships",
    action: "view",
    component: SubscriptionPage,
  },
  {
    path: "/memberships/:id",
    module: "memberships",
    action: "view",
    component: MemberDetailPage,
  },
  {
    path: "/sports",
    module: "sports",
    action: "view",
    component: SportsPage,
  },
  {
    path: "/sports/enrollments/:id",
    module: "sports",
    action: "view",
    component: SportEnrolmentPage,
  },
  {
    path: "/sports/:id",
    module: "sports",
    action: "view",
    component: SportActivityPage,
  },
  {
    path: "/restaurant",
    module: "restaurant",
    action: "view",
    component: RestaurantBoardPage,
  },
  {
    path: "/restaurant/menu",
    module: "restaurant",
    action: "view",
    component: RestaurantMenuPage,
  },
  {
    path: "/restaurant/menu/:id",
    module: "restaurant",
    action: "view",
    component: lazy(() => import("@/pages/restaurant/menu-item-detail")),
  },
  {
    path: "/restaurant/check/:id",
    module: "restaurant",
    action: "view",
    component: RestaurantCheckPage,
  },
  // ERP · accounting module
  {
    path: "/accounting",
    module: "accounting",
    action: "view",
    component: AccountingEntriesPage,
  },
  {
    path: "/accounting/accounts",
    module: "accounting",
    action: "view",
    component: AccountingAccountsPage,
  },
  {
    path: "/accounting/accounts/:id",
    module: "accounting",
    action: "view",
    component: AccountingAccountPage,
  },
  // ERP · HR module
  {
    path: "/hr",
    module: "hr",
    action: "view",
    component: HrEmployeesPage,
  },
  {
    path: "/hr/employees/:id",
    module: "hr",
    action: "view",
    component: HrEmployeePage,
  },
  {
    path: "/hr/departments",
    module: "hr",
    action: "view",
    component: HrDepartmentsPage,
  },
  {
    path: "/hr/attendance",
    module: "hr",
    action: "view",
    component: HrAttendancePage,
  },
  {
    path: "/hr/payroll/:id",
    module: "hr",
    action: "view_salary",
    component: HrPayrollRunPage,
  },
  {
    path: "/hr/leave",
    module: "hr",
    component: HrLeavePage,
  },
  {
    path: "/hr/payroll",
    module: "hr",
    action: "view_salary",
    component: HrPayrollPage,
  },
  // ERP · procurement module
  {
    path: "/procurement/requests",
    module: "procurement",
    component: PurchaseRequestsPage,
  },
  {
    path: "/procurement/requests/:id",
    module: "procurement",
    component: lazy(() => import("@/pages/procurement/request-detail")),
  },
  {
    path: "/procurement/orders/:id",
    module: "procurement",
    component: PurchaseOrderDetailPage,
  },
  {
    path: "/procurement/orders",
    module: "procurement",
    component: PurchaseOrdersPage,
  },
  {
    path: "/procurement/invoices/:id",
    module: "procurement",
    component: SupplierInvoiceDetailPage,
  },
  {
    path: "/procurement/invoices",
    module: "procurement",
    component: SupplierInvoicesPage,
  },
  {
    path: "/procurement/match",
    module: "procurement",
    component: ThreeWayMatchPage,
  },
  {
    path: "/procurement/spend",
    module: "procurement",
    component: lazy(() => import("@/pages/procurement/spend")),
  },
  {
    path: "/procurement",
    module: "procurement",
    component: PurchaseRequestsPage,
  },
  // ERP · inventory module (the hotel store)
  {
    path: "/inventory/requisitions",
    module: "inventory",
    component: StoreRequisitionsPage,
  },
  {
    path: "/inventory/reorder",
    module: "inventory",
    component: ReorderPage,
  },
  {
    path: "/inventory/items",
    module: "inventory",
    component: StoreItemsPage,
  },
  {
    path: "/inventory/items/:id",
    module: "inventory",
    component: lazy(() => import("@/pages/inventory/item-detail")),
  },
  {
    path: "/inventory/locations",
    module: "inventory",
    component: StoreLocationsPage,
  },
  {
    path: "/inventory/locations/:id",
    module: "inventory",
    component: lazy(() => import("@/pages/inventory/location-detail")),
  },
  {
    path: "/inventory/moves",
    module: "inventory",
    component: StockLedgerPage,
  },
  { path: "/inventory", module: "inventory", component: InventoryOverviewPage },
  { path: "/portal", module: "portal_content", component: Portal },
  { path: "/settings", module: "settings", component: Settings },
  { path: "/activity-log", module: "activity_log", component: ActivityLog },
  {
    path: "/hosting-requests/create",
    module: "hosting_requests",
    action: "create",
    component: CreateHostingRequest,
  },
  {
    path: "/hosting-requests/:id/edit",
    module: "hosting_requests",
    action: "edit",
    component: EditHostingRequest,
  },
  {
    path: "/hosting-requests/:id",
    module: "hosting_requests",
    action: "view",
    component: HostingRequestDetail,
  },
  {
    path: "/hosting-requests",
    module: "hosting_requests",
    action: "view",
    component: HostingRequestsList,
  },
];

/** Redirects unprefixed paths (e.g. /dashboard) to /:currentProperty/dashboard */
/**
 * The URL follows the property the user is actually on.
 *
 * A user whose account allows one hotel can still arrive on a URL that names
 * another - a stored property from the last session, or a shared link. The
 * context corrects the active property, and the switcher shows the right one,
 * but the address bar kept the old slug, so the screen and the URL disagreed
 * about which hotel the person was looking at. This rewrites the path to match.
 */
function PropertySlugSync() {
  const { propertySlug, properties, canSeeAllProperties } = useProperty();
  const [location, setLocation] = useLocation();

  const match = /^\/([^/?#]+)(.*)$/.exec(location);
  const segment = match ? match[1] : "";
  const rest = match ? match[2] : "";
  const isReserved =
    !segment || RESERVED_FIRST_SEGMENTS.has(segment.toLowerCase());

  // Only a segment that names no property the user can open is rewritten. A
  // deep link that names a real property - /test_demo/profiles - must survive a
  // hard load: rewriting it before the property list has loaded is how a tab
  // ended up in the wrong hotel, offering to import into it.
  const segmentIsAProperty = Boolean(
    findPropertyBySlug(properties, segment.toLowerCase()),
  );
  const loaded = properties.length > 0;
  // "all" is a real choice for whoever the switcher offers it to, not a slug to
  // be corrected. Before this, opening /all/... on a cold load was rewritten to
  // the first hotel the moment the page mounted.
  const segmentIsAll =
    segment.toLowerCase() === "all" && Boolean(canSeeAllProperties);

  useEffect(() => {
    if (!loaded || !propertySlug || isReserved) return;
    if (segment === propertySlug || segmentIsAProperty || segmentIsAll) return;
    setLocation(`/${propertySlug}${rest}`, { replace: true });
  }, [
    loaded,
    propertySlug,
    isReserved,
    segment,
    segmentIsAProperty,
    segmentIsAll,
    rest,
    setLocation,
  ]);

  return null;
}

function UnprefixedRedirect({ targetPath }: { targetPath: string }) {
  const { propertySlug } = useProperty();
  const slug = propertySlug || "all";
  return <Redirect to={`/${slug}${targetPath}`} />;
}

/** Dynamically redirects user to their first available module based on permissions */
function RootRedirect() {
  const { can } = usePermission();
  const { isAuthenticated, isLoading } = useAuth();
  const { propertySlug } = useProperty();
  if (isLoading) return <AppShellSkeleton />;
  if (!isAuthenticated) return <Redirect to="/login" />;

  const slug = propertySlug || "all";

  const candidates: Array<{ module: Module; href: string }> = [
    { module: "dashboard", href: "/dashboard" },
    { module: "housing", href: "/housing" },
    { module: "profiles", href: "/profiles" },
    { module: "reservations", href: "/accommodation/reservations" },
    { module: "front_office", href: "/front-office/billing" },
    { module: "accommodation", href: "/accommodation/in-house" },
    { module: "guest_hosting", href: "/accommodation/guest-hosting" },
    { module: "hosting_requests", href: "/hosting-requests" },
    { module: "housekeeping", href: "/housekeeping" },
    { module: "maintenance", href: "/maintenance" },
    { module: "reports", href: "/reports" },
    { module: "users", href: "/users" },
    { module: "portal_content", href: "/portal" },
    { module: "settings", href: "/settings" },
    { module: "activity_log", href: "/activity-log" },
    { module: "accounting", href: "/accounting" },
    { module: "procurement", href: "/procurement/requests" },
    { module: "suppliers", href: "/suppliers" },
    { module: "inventory", href: "/inventory" },
    { module: "hr", href: "/hr" },
    { module: "restaurant", href: "/restaurant" },
    { module: "memberships", href: "/memberships" },
    { module: "sports", href: "/sports" },
    { module: "gate", href: "/gate-scanner" },
    { module: "properties", href: "/properties" },
  ];

  for (const c of candidates) {
    if (can(c.module, "view")) {
      return <Redirect to={`/${slug}${c.href}`} />;
    }
  }

  return <Redirect to={`/${slug}/dashboard`} />;
}

function Router() {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <PropertySlugSync />
      <Switch>
        {/* 1. Login is always non-prefixed */}
        <Route path="/login">
          <Login />
        </Route>

        {/* Public: linked from the login screen, so no session is needed */}
        <Route path="/privacy">
          <Privacy />
        </Route>

        {/* Public Room Service via Door QR Code */}
        <Route path="/room-service">
          <RoomServiceLandingPage />
        </Route>

        {/* 2. Root redirects to active property home */}
        <Route path="/">
          <RootRedirect />
        </Route>

        {/* 3. Property-prefixed application routes (/:property/:route) */}
        {APP_ROUTES.map((r, i) => (
          <Route key={`prop-${r.path}-${i}`} path={`/:property${r.path}`}>
            <PermissionLayout
              module={r.module}
              modules={r.modules}
              action={r.action}
            >
              <r.component />
            </PermissionLayout>
          </Route>
        ))}

        {/* Accommodation sub-route shortcut under property */}
        <Route path="/:property/accommodation">
          {(params) => (
            <Redirect to={`/${params.property}/accommodation/reservations`} />
          )}
        </Route>

        {/* 4. Unprefixed fallback routes for backward compatibility */}
        {APP_ROUTES.map((r, i) => (
          <Route key={`unprefixed-${r.path}-${i}`} path={r.path}>
            {(params: any) => {
              let resolved = r.path;
              if (params && params.id) {
                resolved = resolved.replace(":id", params.id);
              }
              return <UnprefixedRedirect targetPath={resolved} />;
            }}
          </Route>
        ))}

        <Route path="/accommodation">
          <UnprefixedRedirect targetPath="/accommodation/reservations" />
        </Route>

        {/* 5. Property root alone (e.g. /taal_housing or /all) redirects to /:property/dashboard */}
        <Route path="/:property">
          {(params) => {
            if (RESERVED_FIRST_SEGMENTS.has(params.property.toLowerCase())) {
              return <RootRedirect />;
            }
            return <Redirect to={`/${params.property}/dashboard`} />;
          }}
        </Route>

        {/* 6. Catch-all 404 */}
        <Route>
          <ProtectedLayout>
            <NotFound />
          </ProtectedLayout>
        </Route>
      </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
        >
          <LanguageProvider>
            <AuthProvider>
              <PropertyProvider>
                <WebSocketProvider>
                  <TooltipProvider>
                    <WouterRouter>
                      <Router />
                    </WouterRouter>
                    <Toaster />
                    <SonnerToaster />
                    <PrintPreviewHost />
                  </TooltipProvider>
                </WebSocketProvider>
              </PropertyProvider>
            </AuthProvider>
          </LanguageProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
