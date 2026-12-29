import { pageName } from "@/config/page-names";
import * as React from "react";
import {
  useGetDashboardStats,
  useGetOccupancyByBuilding,
  useListProfiles,
} from "@workspace/api-client-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Users,
  Building2,
  BedDouble,
  AlertCircle,
  Wrench,
  ArrowRight,
  CalendarCheck,
  Sparkles,
  LayoutGrid,
  TrendingUp,
  Layers,
  Activity,
  BarChart3,
  RefreshCw,
  DoorOpen,
  Home,
  SlidersHorizontal,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { motion, useSpring, useTransform } from "framer-motion";
import { usePrefersReducedMotion } from "@/hooks/use-reduced-motion";
import { usePermission } from "@/hooks/use-permission";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { useProperty } from "@/context/PropertyContext";
import { PermissionGate } from "@/components/ui/permission-gate";
import { Link, useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

// Executive Components
import { DashboardKpiCard } from "./components/DashboardKpiCard";
import { DashboardAnalyticsDonut } from "./components/DashboardAnalyticsDonut";
import { DepartmentBarList } from "./components/DepartmentBarList";
import { ReadinessTrackerBar } from "./components/ReadinessTrackerBar";
import { GenderDemographicsCard } from "./components/GenderDemographicsCard";
import { BuildingCapacityMatrix } from "./components/BuildingCapacityMatrix";
import { HousekeepingPriorityQueue } from "./components/HousekeepingPriorityQueue";
import { DailyOperationsHub } from "./components/DailyOperationsHub";
import { SlaWatchCard } from "./components/SlaWatchCard";
import { QuickAssistBar } from "./components/QuickAssistTab";
import { useDashboardWidgets } from "./hooks/useDashboardWidgets";
import { STATE_TONES } from "@/lib/state-colors";
import { DashboardCustomizeDialog } from "./components/DashboardCustomizeDialog";
import { TicketsDualTrackHub } from "./components/TicketsDualTrackHub";
import { DashboardLiveAllProperty } from "./components/DashboardLiveAllProperty";
import { formatDate } from "@/lib/date-utils";

function AnimatedNumber({ value }: { value: string | number }) {
  const reducedMotion = usePrefersReducedMotion();

  // Extract number and suffix (like %)
  const numMatch = String(value).match(/^([\d.]+)(.*)$/);
  const targetNum = numMatch ? parseFloat(numMatch[1]) : 0;
  const suffix = numMatch ? numMatch[2] : "";

  const spring = useSpring(0, { duration: 800, bounce: 0 });
  const display = useTransform(spring, (current) => {
    const hasDecimals = targetNum % 1 !== 0;
    return (hasDecimals ? current.toFixed(1) : Math.round(current)) + suffix;
  });

  React.useEffect(() => {
    spring.set(targetNum);
  }, [targetNum, spring]);

  if (reducedMotion) return <>{value}</>;
  return <motion.span>{display}</motion.span>;
}

export default function Dashboard() {
  const { language } = useLanguage();
  const {
    activePropertyId,
    activeProperty,
    propertySlug,
    properties,
    isSuperAdmin,
    canSeeAllProperties,
    setActivePropertyId,
  } = useProperty();
  const [, setLocation] = useLocation();
  const { canView } = usePermission();
  const ar = language === "ar";
  const isAll = activePropertyId === "all";

  // Real-time refresh state & queryClient
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard"] }),
      queryClient.invalidateQueries({
        queryKey: ["/api/dashboard/housing-breakdown"],
      }),
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/analytics"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/pending"] }),
      queryClient.invalidateQueries({
        queryKey: ["/api/dashboard/occupancy-by-building"],
      }),
    ]);
    setTimeout(() => setIsRefreshing(false), 500);
  };

  const [chartTab, setChartTab] = React.useState<"buildings" | "trends">(
    "buildings",
  );

  // Dashboard multi-view mode state (comprehensive, operations, analytics, compact)
  const [dashboardViewMode, setDashboardViewMode] = React.useState<
    "comprehensive" | "operations" | "analytics" | "compact"
  >("comprehensive");

  // Customization dialog state and widgets hook
  const [customizeOpen, setCustomizeOpen] = React.useState(false);
  const {
    registry,
    userPreferences,
    widgetPermissions,
    isWidgetVisible,
    toggleWidget,
    setWidgetVisible,
    resetToDefault,
    enableAll,
    disableAll,
    visibleCount,
    totalAllowedCount,
  } = useDashboardWidgets();

  const buildNavHref = (baseHref: string) => {
    return propertySlug ? `/${propertySlug}${baseHref}` : baseHref;
  };

  const {
    data: statsData,
    isLoading: statsLoading,
    isError: statsError,
  } = useGetDashboardStats(
    { propertyId: isAll ? 0 : activePropertyId! },
    {
      query: {
        enabled: !isAll && !!activePropertyId,
        refetchInterval: 15000,
      } as any,
    },
  );
  const stats = statsData as any;

  const hasProfiles = canView("profiles");

  const { data: profilesData } = useListProfiles(
    {
      propertyId: isAll ? undefined : (activePropertyId as number),
      limit: 1,
    } as any,
    {
      query: {
        enabled: !isAll && !!activePropertyId && hasProfiles,
        refetchInterval: 15000,
      } as any,
    },
  );
  const totalProfilesCount =
    (profilesData as any)?.pagination?.total ?? stats?.totalProfiles ?? 0;

  // Aggregate stats for 'all' mode
  const {
    data: allStats,
    isLoading: allLoading,
    isError: allStatsError,
    refetch: refetchAllStats,
  } = useQuery({
    queryKey: ["/api/dashboard/all-stats"],
    queryFn: async () => {
      const r = await fetch("/api/dashboard/all-stats");
      if (!r.ok) throw new Error("Failed to load aggregated stats");
      return r.json();
    },
    enabled: isAll,
    refetchInterval: 15000,
  });

  // Deep executive analytics
  const { data: analytics, isLoading: analyticsLoading } = useQuery({
    queryKey: ["/api/dashboard/analytics", isAll ? 0 : activePropertyId],
    queryFn: async () => {
      const res = await fetch(
        `/api/dashboard/analytics?propertyId=${isAll ? 0 : activePropertyId!}`,
      );
      if (!res.ok) throw new Error("Failed to load executive analytics");
      return res.json();
    },
    enabled: !isAll && !!activePropertyId,
    refetchInterval: 15000,
  });

  const {
    data: pendingData,
    isLoading: depLoading,
    isError: pendingError,
  } = useQuery({
    queryKey: ["/api/dashboard/pending", isAll ? 0 : activePropertyId!],
    queryFn: async () => {
      const res = await fetch(
        `/api/dashboard/pending?propertyId=${isAll ? 0 : activePropertyId!}`,
      );
      if (!res.ok) throw new Error("Failed to load pending items");
      return res.json();
    },
    enabled: !isAll && !!activePropertyId,
    refetchInterval: 15000,
  });
  const departureAlerts = pendingData?.checkOuts ?? [];

  const { data: occupancy } = useGetOccupancyByBuilding(
    { propertyId: isAll ? 0 : activePropertyId! },
    {
      query: {
        enabled: !isAll && !!activePropertyId,
        refetchInterval: 15000,
      } as any,
    },
  );

  const { data: housingBreakdown } = useQuery({
    queryKey: [
      "/api/dashboard/housing-breakdown",
      isAll ? 0 : activePropertyId!,
    ],
    queryFn: async () => {
      const res = await fetch(
        `/api/dashboard/housing-breakdown?propertyId=${isAll ? 0 : activePropertyId!}`,
      );
      if (!res.ok) throw new Error("Failed to load housing breakdown");
      return res.json();
    },
    enabled: !isAll && !!activePropertyId,
    refetchInterval: 15000,
  });

  const rawSummary = housingBreakdown?.summary || housingBreakdown?.housing;
  const ribbonSummary = {
    totalBuildings:
      rawSummary?.totalBuildings ??
      stats?.totalBuildings ??
      occupancy?.length ??
      0,
    totalFloors: rawSummary?.totalFloors ?? stats?.totalFloors ?? 0,
    totalRooms: rawSummary?.totalRooms ?? stats?.totalRooms ?? 0,
    occupiedRooms: rawSummary?.occupiedRooms ?? stats?.occupiedRooms ?? 0,
    totalBeds:
      rawSummary?.totalBeds ??
      rawSummary?.totalCapacity ??
      stats?.totalBeds ??
      0,
    occupiedBeds: rawSummary?.occupiedBeds ?? stats?.occupiedBeds ?? 0,
    availableBeds:
      rawSummary?.availableBeds ??
      rawSummary?.vacantBeds ??
      stats?.availableBeds ??
      0,
    bedOccupancyRate:
      rawSummary?.bedOccupancyRate ?? stats?.bedOccupancyRate ?? 0,
  };

  const totals = allStats?.totals;
  const perProperty = allStats?.perProperty ?? [];

  return (
    <div className="space-y-4 pb-8">
      {/* Top Header & Horizon Controls */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2.5">
            <h1 className="whitespace-nowrap text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
              {pageName("dashboard", ar)}
            </h1>
            {isAll ? (
              <Badge
                variant="outline"
                className="text-xs px-2.5 py-0.5 border-primary/50 bg-primary/10 text-primary font-mono font-bold flex items-center gap-1 shadow-xs"
              >
                <span></span>
                <span>
                  {isSuperAdmin
                    ? ar
                      ? "إجمالي كل الفنادق (سوبر أدمن)"
                      : "ALL PROPERTIES (SUPER ADMIN)"
                    : ar
                      ? "إجمالي الفنادق التي تشرف عليها"
                      : "ALL PROPERTIES YOU OVERSEE"}
                </span>
              </Badge>
            ) : activeProperty ? (
              <Badge
                variant="outline"
                className="text-xs px-2.5 py-0.5 border-primary/40 bg-primary/10 text-primary font-mono font-bold"
              >
                {activeProperty.code}
              </Badge>
            ) : null}
          </div>
        </div>

        {/* Header Controls: View Mode Switcher + Time Horizon Filter */}
        {!isAll && (
          <div className="ms-auto flex flex-wrap items-center gap-2">
            {/* Multi-View Mode Switcher */}
            <div className="flex items-center bg-muted/70 dark:bg-muted/40 p-1 rounded-xl border border-border/60 text-xs font-semibold shadow-xs">
              <button
                type="button"
                onClick={() => setDashboardViewMode("comprehensive")}
                title={
                  ar
                    ? "الوضع الشامل لجميع المؤشرات والعمليات"
                    : "Comprehensive full overview"
                }
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all",
                  dashboardViewMode === "comprehensive"
                    ? "bg-background text-foreground shadow-xs font-bold"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{ar ? "شامل" : "All"}</span>
              </button>
              <button
                type="button"
                onClick={() => setDashboardViewMode("operations")}
                title={
                  ar
                    ? "التركيز على العمليات اليومية وتجهيز الغرف"
                    : "Operational daily focus"
                }
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all",
                  dashboardViewMode === "operations"
                    ? "bg-background text-foreground shadow-xs font-bold"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{ar ? "تشغيلي" : "Ops"}</span>
              </button>
              <button
                type="button"
                onClick={() => setDashboardViewMode("analytics")}
                title={
                  ar
                    ? "التحليلات التفصيلية للمباني والأقسام"
                    : "Capacity & Department analytics"
                }
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all",
                  dashboardViewMode === "analytics"
                    ? "bg-background text-foreground shadow-xs font-bold"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>{ar ? "تحليلي" : "Analytics"}</span>
              </button>
              <button
                type="button"
                onClick={() => setDashboardViewMode("compact")}
                title={
                  ar
                    ? "العرض المضغوط عالي الكثافة"
                    : "Compact high-density view"
                }
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all",
                  dashboardViewMode === "compact"
                    ? "bg-background text-foreground shadow-xs font-bold"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{ar ? "مضغوط" : "Compact"}</span>
              </button>
            </div>

            {/* Real-time LIVE Indicator & Refresh Button */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-status-approved-text/10 border border-status-approved-text/30 text-status-approved-text text-xs font-bold shadow-xs">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-status-approved-text opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-status-approved-text"></span>
                </span>
                <span>{ar ? "مباشر لحظي (LIVE)" : "LIVE"}</span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCustomizeOpen(true)}
                className="h-8 gap-1.5 text-xs rounded-xl shadow-xs border-border/60 hover:bg-muted font-semibold"
                title={
                  ar
                    ? "تخصيص أقسام ومؤشرات لوحة التحكم"
                    : "Customize dashboard widgets"
                }
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                <span className="hidden sm:inline">
                  {ar ? "تخصيص اللوحة" : "Customize"}
                </span>
                <Badge
                  variant="secondary"
                  className="px-1.5 py-0 text-xs font-mono h-4"
                >
                  {visibleCount}
                </Badge>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="h-8 gap-1.5 text-xs rounded-xl shadow-xs border-border/60 hover:bg-muted"
                title={ar ? "تحديث فوري لبيانات الداشبورد" : "Instant refresh"}
              >
                <RefreshCw
                  className={cn(
                    "w-3.5 h-3.5",
                    isRefreshing && "animate-spin text-primary",
                  )}
                />
                <span className="hidden sm:inline">
                  {ar ? "تحديث" : "Refresh"}
                </span>
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Mode Information & Quick Reset Banner (Shown when not in default Comprehensive mode) */}
      {!isAll && dashboardViewMode !== "comprehensive" && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-primary/5 border border-primary/20 text-xs text-primary font-medium">
          <div className="flex items-center gap-2">
            <span>
              {dashboardViewMode === "operations"
                ? ar
                  ? "وضع التركيز التشغيلي: إبراز حركات اليوم والوصول والمغادرة وتجهيز الغرف الفوري"
                  : "Operations Focus: Prioritizing daily movements, check-ins/outs & turnover health"
                : dashboardViewMode === "analytics"
                  ? ar
                    ? "وضع التحليلات المتقدمة: استعراض شامل لمعدلات إشغال المباني وتوزيع الأقسام الكامل والديموغرافيا"
                    : "Advanced Analytics: Full building occupancy trajectory, complete department breakdown & demographics"
                  : ar
                    ? "الوضع المضغوط: تنظيم متجاور عالي الكثافة بدون تمرير رأسي طويل"
                    : "Compact Executive: High-density side-by-side view for swift operational monitoring"}
            </span>
          </div>
          <button
            onClick={() => setDashboardViewMode("comprehensive")}
            className="text-muted-foreground hover:text-foreground underline text-xs shrink-0 font-medium"
          >
            {ar ? "العودة للوضع الشامل" : "Reset to Comprehensive"}
          </button>
        </div>
      )}

      {/* Error Alert */}
      {((isAll ? allStatsError : statsError) || pendingError) && (
        <div className="flex items-center gap-3 p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-sm">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <p>
            {ar
              ? "تعذر تحميل مؤشرات كل الفنادق (الإشغال والتشغيل والمؤشرات المجمعة). الأرقام التي تعتمد عليها غير متاحة الآن، وأي صفر يظهر أسفل هذه الرسالة ليس قراءة."
              : "The all-properties figures (occupancy, operations and the aggregate indicators) did not load. Anything showing as zero below is not a reading."}
          </p>
        </div>
      )}

      {/* Quick Assist Page Navigation Tabs */}
      {isWidgetVisible("quick_assist") && (
        <QuickAssistBar buildNavHref={buildNavHref} />
      )}

      {/* Super Admin: All Properties Live Executive Command Center OR Single Property View */}
      {isAll ? (
        <DashboardLiveAllProperty
          ar={ar}
          isSuperAdmin={isSuperAdmin}
          totals={totals}
          perProperty={perProperty}
          analytics={allStats?.analytics}
          operations={allStats?.operations}
          allStatsLoading={allLoading}
          statsError={Boolean(allStatsError)}
          refetchAllStats={refetchAllStats}
          setActivePropertyId={setActivePropertyId}
          properties={properties}
        />
      ) : (
        <>
          {/* Executive KPI row: one hero metric, four supporting cards */}
          {(isWidgetVisible("kpi_profiles") ||
            isWidgetVisible("kpi_beds") ||
            isWidgetVisible("kpi_rooms") ||
            isWidgetVisible("kpi_arrivals") ||
            isWidgetVisible("kpi_maintenance")) && (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {/* Hero: bed occupancy is the number the shift plans around */}
              {isWidgetVisible("kpi_beds") && (
                <div className="col-span-2 lg:col-span-4">
                  <DashboardKpiCard
                    hero
                    isLoading={statsLoading}
                    title={ar ? "إشغال الأسرة" : "Bed Occupancy"}
                    value={
                      <AnimatedNumber
                        value={`${stats?.bedOccupancyRate ?? analytics?.bedCapacity?.utilizationPercent ?? stats?.occupancyRate ?? 0}%`}
                      />
                    }
                    sub={`${stats?.occupiedBeds ?? analytics?.bedCapacity?.occupiedBeds ?? 0} / ${
                      stats?.totalBeds ?? analytics?.bedCapacity?.totalBeds ?? 0
                    } ${ar ? "سرير مأهول" : "beds occupied"}`}
                    icon={BedDouble}
                    href={buildNavHref("/accommodation/in-house")}
                    sparklineData={[
                      70,
                      72,
                      75,
                      78,
                      80,
                      81,
                      stats?.bedOccupancyRate ?? 82,
                    ]}
                  />
                </div>
              )}

              {/* Supporting metric: total profiles */}
              {isWidgetVisible("kpi_profiles") && (
                <DashboardKpiCard
                  isLoading={statsLoading}
                  title={ar ? "إجمالي السكان" : "Total Profiles"}
                  value={<AnimatedNumber value={totalProfilesCount} />}
                  sub={`${stats?.activeProfiles ?? 0} ${ar ? "نشط" : "active"} · ${Math.max(
                    0,
                    totalProfilesCount - (stats?.activeAssignments ?? 0),
                  )} ${ar ? "غير مسكن" : "unhoused"}`}
                  icon={Users}
                  href={buildNavHref("/profiles")}
                  sparklineData={[
                    105,
                    106,
                    107,
                    107,
                    108,
                    108,
                    totalProfilesCount,
                  ]}
                />
              )}

              {/* Supporting metric: room occupancy */}
              {isWidgetVisible("kpi_rooms") && (
                <DashboardKpiCard
                  isLoading={statsLoading}
                  title={ar ? "إشغال الغرف" : "Room Occupancy"}
                  value={
                    <AnimatedNumber
                      value={`${stats?.roomOccupancyRate ?? analytics?.roomStatusBreakdown?.occupancyRate ?? stats?.occupancyRate ?? 0}%`}
                    />
                  }
                  sub={`${stats?.occupiedRooms ?? analytics?.roomStatusBreakdown?.occupied ?? 0} / ${
                    stats?.totalRooms ??
                    analytics?.roomStatusBreakdown?.totalRooms ??
                    0
                  } ${ar ? "غرفة مأهولة" : "rooms occupied"}`}
                  icon={Building2}
                  href={buildNavHref("/housing")}
                  sparklineData={[
                    50,
                    52,
                    55,
                    58,
                    62,
                    60,
                    stats?.roomOccupancyRate ?? 65,
                  ]}
                />
              )}

              {/* Supporting metric: expected arrivals */}
              {isWidgetVisible("kpi_arrivals") && (
                <DashboardKpiCard
                  isLoading={statsLoading}
                  title={ar ? "المتوقع وصولهم" : "Arrivals"}
                  value={
                    <AnimatedNumber value={stats?.upcomingReservations ?? 0} />
                  }
                  sub={
                    ar ? "وصول مؤكد قيد الانتظار" : "Confirmed pending arrivals"
                  }
                  icon={CalendarCheck}
                  href={buildNavHref("/accommodation/reservations")}
                  sparklineData={[
                    4,
                    6,
                    5,
                    8,
                    7,
                    9,
                    stats?.upcomingReservations ?? 8,
                  ]}
                />
              )}

              {/* Supporting metric: tickets needing action */}
              {isWidgetVisible("kpi_maintenance") && (
                <DashboardKpiCard
                  isLoading={statsLoading}
                  title={ar ? "تذاكر الصيانة" : "Active Tickets"}
                  value={<AnimatedNumber value={stats?.openMaintenance ?? 0} />}
                  sub={`${stats?.overdueMaintenance ?? 0} ${ar ? "قيد المتابعة" : "in progress"}`}
                  icon={Wrench}
                  href={buildNavHref("/maintenance")}
                  alert={(stats?.openMaintenance ?? 0) > 0}
                  delta={
                    (stats?.openMaintenance ?? 0) > 0
                      ? {
                          value: `+${stats?.openMaintenance}`,
                          isPositive: false,
                        }
                      : { value: "0", isPositive: true }
                  }
                  sparklineData={[
                    8,
                    6,
                    5,
                    7,
                    4,
                    3,
                    stats?.openMaintenance ?? 2,
                  ]}
                />
              )}
            </div>
          )}

          {/* Live Room Readiness & Turnover Tracker Bar */}
          {isWidgetVisible("readiness_tracker") && (
            <ReadinessTrackerBar
              totalRooms={
                analytics?.roomStatusBreakdown?.total ?? stats?.totalRooms ?? 0
              }
              available={
                analytics?.roomStatusBreakdown?.available ??
                stats?.availableRooms ??
                0
              }
              occupied={
                analytics?.roomStatusBreakdown?.occupied ??
                stats?.occupiedRooms ??
                0
              }
              dirty={analytics?.roomStatusBreakdown?.dirty ?? 0}
              maintenance={
                analytics?.roomStatusBreakdown?.maintenance ??
                stats?.openMaintenance ??
                0
              }
              cleanRate={analytics?.turnoverHealth?.cleanRate}
            />
          )}

          {/* Live Housing Capacity Ribbon (Matching exact design under Readiness Tracker) */}
          {isWidgetVisible("capacity_ribbon") && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              {/* 1. Buildings */}
              <div className="bg-card/90 backdrop-blur-xs border border-border/70 rounded-2xl p-3.5 flex items-center gap-3 shadow-xs hover:border-primary/40 hover:shadow-sm transition-all duration-200">
                <div className="w-10 h-10 rounded-xl bg-sidebar/8 text-foreground dark:bg-white/10 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {ar ? "المباني" : "BUILDINGS"}
                  </span>
                  <span className="text-xl font-black text-foreground font-mono leading-tight">
                    {ribbonSummary.totalBuildings}
                  </span>
                </div>
              </div>

              {/* 2. Floors */}
              <div className="bg-card/90 backdrop-blur-xs border border-border/70 rounded-2xl p-3.5 flex items-center gap-3 shadow-xs hover:border-primary/40 hover:shadow-sm transition-all duration-200">
                <div className="w-10 h-10 rounded-xl bg-sidebar/8 text-foreground dark:bg-white/10 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {ar ? "الأدوار" : "FLOORS"}
                  </span>
                  <span className="text-xl font-black text-foreground font-mono leading-tight">
                    {ribbonSummary.totalFloors}
                  </span>
                </div>
              </div>

              {/* 3. Total Rooms */}
              <div className="bg-card/90 backdrop-blur-xs border border-border/70 rounded-2xl p-3.5 flex items-center gap-3 shadow-xs hover:border-primary/40 hover:shadow-sm transition-all duration-200">
                <div className="w-10 h-10 rounded-xl bg-sidebar/8 text-foreground dark:bg-white/10 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <Home className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {ar ? "إجمالي الغرف" : "TOTAL ROOMS"}
                  </span>
                  <div className="flex items-baseline gap-1.5 leading-tight">
                    <span className="text-xl font-black text-foreground font-mono">
                      {ribbonSummary.totalRooms}
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground font-mono">
                      ({ribbonSummary.occupiedRooms} {ar ? "مشغولة" : "occ"})
                    </span>
                  </div>
                </div>
              </div>

              {/* 4. Bed Capacity */}
              <div className="bg-card/90 backdrop-blur-xs border border-border/70 rounded-2xl p-3.5 flex items-center gap-3 shadow-xs hover:border-primary/40 hover:shadow-sm transition-all duration-200">
                <div className="w-10 h-10 rounded-xl bg-sidebar/8 text-foreground dark:bg-white/10 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <BedDouble className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {ar ? "سعة الأسرة" : "BED CAPACITY"}
                  </span>
                  <span className="text-xl font-black text-foreground font-mono leading-tight">
                    {ribbonSummary.totalBeds}
                  </span>
                </div>
              </div>

              {/* 5. Occupied Beds */}
              <div className="bg-card/90 backdrop-blur-xs border border-border/70 rounded-2xl p-3.5 flex items-center gap-3 shadow-xs hover:border-primary/40 hover:shadow-sm transition-all duration-200">
                <div className="w-10 h-10 rounded-xl bg-sidebar/8 text-foreground dark:bg-white/10 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {ar ? "الأسرة المشغولة" : "OCCUPIED BEDS"}
                  </span>
                  <div className="flex items-baseline gap-1.5 leading-tight">
                    <span
                      className={`text-xl font-black font-mono ${STATE_TONES.occupied.text}`}
                    >
                      {ribbonSummary.occupiedBeds}
                    </span>
                    <span
                      className={`text-xs font-semibold font-mono ${STATE_TONES.occupied.text}`}
                    >
                      ({ribbonSummary.bedOccupancyRate}%)
                    </span>
                  </div>
                </div>
              </div>

              {/* 6. Vacant Beds */}
              <div className="bg-card/90 backdrop-blur-xs border border-border/70 rounded-2xl p-3.5 flex items-center gap-3 shadow-xs hover:border-primary/40 hover:shadow-sm transition-all duration-200">
                <div className="w-10 h-10 rounded-xl bg-sidebar/8 text-foreground dark:bg-white/10 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <DoorOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {ar ? "الأسرة الشاغرة" : "VACANT BEDS"}
                  </span>
                  <span
                    className={`text-xl font-black font-mono leading-tight ${STATE_TONES.ready.text}`}
                  >
                    {ribbonSummary.availableBeds ??
                      ribbonSummary.totalBeds - ribbonSummary.occupiedBeds}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Reusable Content Blocks for Multi-View Modes */}
          {(() => {
            const donutNode = isWidgetVisible("donut_analytics") ? (
              <DashboardAnalyticsDonut
                roomStatusBreakdown={analytics?.roomStatusBreakdown}
                bedCapacity={analytics?.bedCapacity}
                isLoading={analyticsLoading}
              />
            ) : null;

            const deptNode = isWidgetVisible("department_list") ? (
              <DepartmentBarList
                departments={analytics?.departmentBreakdown}
                totalProfiles={totalProfilesCount}
                isLoading={analyticsLoading}
              />
            ) : null;

            const genderNode = isWidgetVisible("gender_demographics") ? (
              <GenderDemographicsCard
                genderDistribution={analytics?.genderDistribution}
                totalResidents={
                  stats?.activeAssignments ||
                  (stats?.totalRooms ? stats.occupiedRooms : 0)
                }
                isLoading={analyticsLoading}
              />
            ) : null;

            const chartsNode = isWidgetVisible("building_charts") ? (
              <Tabs
                value={chartTab}
                onValueChange={(v) => setChartTab(v as any)}
                className="space-y-4"
              >
                <Card className="bg-card/75 backdrop-blur-xl border-border/50 shadow-xl overflow-hidden">
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 gap-3">
                    <div>
                      <CardTitle className="text-base font-bold flex items-center gap-2">
                        <Activity className="w-4 h-4 text-primary" />
                        {chartTab === "buildings"
                          ? ar
                            ? "الإشغال حسب المباني والمنشآت"
                            : "Building Occupancy Distribution"
                          : ar
                            ? "المسار الزمني لمعدل الإشغال"
                            : "Occupancy Trajectory Trend"}
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        {chartTab === "buildings"
                          ? ar
                            ? "نسبة استيعاب وإشغال كل مبنى سكني"
                            : "Capacity utilization per residential building"
                          : ar
                            ? "المسار الزمني لمعدل حركة الإشغال اللحظي"
                            : "Real-time occupancy progression trajectory"}
                      </CardDescription>
                    </div>

                    <div className="flex items-center gap-2">
                      <TabsList className="bg-muted/70 p-1 border border-border/40">
                        <TabsTrigger
                          value="buildings"
                          className="text-xs font-semibold gap-1.5"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          {ar ? "حسب المبنى" : "By Building"}
                        </TabsTrigger>
                        <TabsTrigger
                          value="trends"
                          className="text-xs font-semibold gap-1.5"
                        >
                          <TrendingUp className="w-3.5 h-3.5" />
                          {ar ? "المسار الزمني" : "Trend Flow"}
                        </TabsTrigger>
                      </TabsList>

                      <PermissionGate module="housing" action="view">
                        <Link href={buildNavHref("/housing")}>
                          <Badge
                            variant="outline"
                            className="text-xs cursor-pointer hover:bg-accent gap-1 py-1"
                          >
                            {ar ? "عرض المباني" : "View All"}{" "}
                            <ArrowRight className="w-3 h-3" />
                          </Badge>
                        </Link>
                      </PermissionGate>
                    </div>
                  </CardHeader>

                  <CardContent className="h-[290px] pt-2">
                    <TabsContent value="buildings" className="h-full mt-0">
                      {occupancy && occupancy.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={occupancy}
                            margin={{
                              top: 10,
                              right: 20,
                              left: -10,
                              bottom: 0,
                            }}
                          >
                            <CartesianGrid
                              strokeDasharray="3 3"
                              vertical={false}
                              stroke="hsl(var(--border))"
                            />
                            <XAxis
                              dataKey="buildingName"
                              stroke="hsl(var(--muted-foreground))"
                              fontSize={12}
                              tickLine={false}
                              axisLine={false}
                            />
                            <YAxis
                              stroke="hsl(var(--muted-foreground))"
                              fontSize={12}
                              tickLine={false}
                              axisLine={false}
                              tickFormatter={(v) => `${v}%`}
                            />
                            <Tooltip
                              cursor={{ fill: "hsl(var(--muted)/0.5)" }}
                              content={({ active, payload }) => {
                                if (active && payload && payload.length) {
                                  const d = payload[0].payload;
                                  return (
                                    <div className="bg-card/95 backdrop-blur-md border border-border shadow-lg rounded-xl p-3 text-xs">
                                      <p className="font-bold text-foreground text-sm">
                                        {d.buildingName}
                                      </p>
                                      <div className="mt-1.5 space-y-1 text-muted-foreground">
                                        <div>
                                          {ar ? "نسبة الإشغال:" : "Occupancy:"}{" "}
                                          <strong className="text-primary font-mono">
                                            {d.occupancyRate}%
                                          </strong>
                                        </div>
                                        <div>
                                          {ar
                                            ? "الغرف المشغولة:"
                                            : "Occupied Rooms:"}{" "}
                                          <strong className="text-foreground">
                                            {d.occupiedRooms}
                                          </strong>{" "}
                                          / {d.totalRooms}
                                        </div>
                                        <div>
                                          {ar
                                            ? "استيعاب الأسرة:"
                                            : "Beds Used:"}{" "}
                                          <strong className="text-foreground">
                                            {d.totalOccupancy}
                                          </strong>{" "}
                                          / {d.totalCapacity}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                }
                                return null;
                              }}
                            />
                            <Bar
                              dataKey="occupancyRate"
                              name={ar ? "نسبة الإشغال %" : "Occupancy %"}
                              fill="hsl(var(--primary))"
                              radius={[6, 6, 0, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center text-muted-foreground text-sm flex-col gap-2">
                          <Building2 className="w-10 h-10 opacity-20" />
                          <p>
                            {ar
                              ? "لا توجد بيانات مبانٍ مسجلة"
                              : "No building records found"}
                          </p>
                        </div>
                      )}
                    </TabsContent>

                    <TabsContent value="trends" className="h-full mt-0">
                      {analytics?.trendPoints &&
                      analytics.trendPoints.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart
                            data={analytics.trendPoints}
                            margin={{
                              top: 10,
                              right: 20,
                              left: -10,
                              bottom: 0,
                            }}
                          >
                            <defs>
                              <linearGradient
                                id="occupancyGradient"
                                x1="0"
                                y1="0"
                                x2="0"
                                y2="1"
                              >
                                <stop
                                  offset="5%"
                                  stopColor="#6366f1"
                                  stopOpacity={0.4}
                                />
                                <stop
                                  offset="95%"
                                  stopColor="#6366f1"
                                  stopOpacity={0.0}
                                />
                              </linearGradient>
                            </defs>
                            <CartesianGrid
                              strokeDasharray="3 3"
                              vertical={false}
                              stroke="hsl(var(--border))"
                            />
                            <XAxis
                              dataKey="day"
                              stroke="hsl(var(--muted-foreground))"
                              fontSize={12}
                              tickLine={false}
                              axisLine={false}
                              tickFormatter={(value: any) => {
                                const text = String(value ?? "");
                                return /^\d{4}-\d{2}-\d{2}$/.test(text)
                                  ? formatDate(text)
                                  : text;
                              }}
                            />
                            <YAxis
                              stroke="hsl(var(--muted-foreground))"
                              fontSize={12}
                              tickLine={false}
                              axisLine={false}
                              tickFormatter={(v) => `${v}%`}
                              domain={[0, 100]}
                            />
                            <Tooltip
                              content={({ active, payload }) => {
                                if (active && payload && payload.length) {
                                  const d = payload[0].payload;
                                  return (
                                    <div className="bg-card/95 backdrop-blur-md border border-border shadow-lg rounded-xl p-3 text-xs">
                                      <p className="font-bold text-foreground text-sm">
                                        {d.date} ({d.day})
                                      </p>
                                      <div className="mt-1.5 space-y-1 text-muted-foreground">
                                        <div>
                                          {ar
                                            ? "معدل الإشغال:"
                                            : "Occupancy Rate:"}{" "}
                                          <strong className="text-foreground font-mono text-sm">
                                            {d.occupancy}%
                                          </strong>
                                        </div>
                                        <div>
                                          {ar
                                            ? "الأسرة المشغولة:"
                                            : "Occupied Beds:"}{" "}
                                          <strong className="text-foreground">
                                            {d.occupiedBeds}
                                          </strong>{" "}
                                          / {d.capacity}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                }
                                return null;
                              }}
                            />
                            <Area
                              type="monotone"
                              dataKey="occupancy"
                              stroke="#6366f1"
                              strokeWidth={2.5}
                              fillOpacity={1}
                              fill="url(#occupancyGradient)"
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center text-muted-foreground text-sm flex-col gap-2">
                          <Activity className="w-10 h-10 opacity-20" />
                          <p>
                            {ar
                              ? "جاري احتساب مؤشرات المسار الزمني..."
                              : "Calculating trajectory trends..."}
                          </p>
                        </div>
                      )}
                    </TabsContent>
                  </CardContent>
                </Card>
              </Tabs>
            ) : null;

            const matrixNode =
              isWidgetVisible("capacity_matrix") &&
              occupancy &&
              occupancy.length > 0 ? (
                <BuildingCapacityMatrix
                  buildings={occupancy as any}
                  buildNavHref={buildNavHref}
                />
              ) : null;

            const operationsHubNode = isWidgetVisible("daily_operations") ? (
              <DailyOperationsHub
                checkIns={pendingData?.checkIns}
                checkOuts={pendingData?.checkOuts}
                maintenanceRequests={pendingData?.maintenanceRequests}
                expiringContracts={pendingData?.expiringContracts}
                buildNavHref={buildNavHref}
              />
            ) : null;

            const housekeepingNode = isWidgetVisible("housekeeping_queue") ? (
              <HousekeepingPriorityQueue
                dirtyRooms={pendingData?.dirtyRooms}
                cleanRate={analytics?.turnoverHealth?.cleanRate}
                pendingClean={analytics?.turnoverHealth?.pendingClean}
                readyCount={
                  analytics?.roomStatusBreakdown?.available ??
                  stats?.availableRooms ??
                  0
                }
                buildNavHref={buildNavHref}
              />
            ) : null;

            const ticketsHubNode = isWidgetVisible("tickets_dual_hub") ? (
              <TicketsDualTrackHub
                propertyId={
                  typeof activePropertyId === "number" ? activePropertyId : 0
                }
                buildNavHref={buildNavHref}
              />
            ) : null;

            const slaWatchNode =
              isWidgetVisible("sla_watch") &&
              typeof activePropertyId === "number" &&
              activePropertyId > 0 ? (
                <SlaWatchCard
                  propertyId={activePropertyId}
                  buildNavHref={buildNavHref}
                />
              ) : null;

            const hasAnyContent = Boolean(
              donutNode ||
              deptNode ||
              genderNode ||
              chartsNode ||
              matrixNode ||
              operationsHubNode ||
              housekeepingNode ||
              ticketsHubNode ||
              slaWatchNode,
            );

            if (!hasAnyContent) {
              return (
                <Card className="p-12 text-center border-dashed border-2 border-border/80 bg-card/40">
                  <div className="max-w-md mx-auto space-y-4">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
                      <SlidersHorizontal className="w-7 h-7" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold">
                        {ar
                          ? "تم إخفاء جميع عناصر لوحة التحكم"
                          : "All Dashboard Widgets Are Hidden"}
                      </h3>
                      <p className="text-xs text-muted-foreground mt-1">
                        {ar
                          ? "يمكنك تخصيص وتفعيل العناصر المناسبة لك أو استعادة الضبط الافتراضي في أي وقت."
                          : "You can customize and enable widgets according to your preferences or restore defaults."}
                      </p>
                    </div>
                    <Button
                      onClick={() => setCustomizeOpen(true)}
                      className="gap-2 text-xs"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      {ar ? "تخصيص اللوحة الآن" : "Customize Dashboard Now"}
                    </Button>
                  </div>
                </Card>
              );
            }

            return (
              <>
                {/* Mode 1: Comprehensive Full Overview */}
                {dashboardViewMode === "comprehensive" && (
                  <div className="space-y-6">
                    {(donutNode || deptNode || genderNode) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {donutNode}
                        {deptNode}
                        {genderNode}
                      </div>
                    )}
                    {chartsNode}
                    {matrixNode}
                    {ticketsHubNode}
                    {slaWatchNode}
                    {operationsHubNode}
                    {housekeepingNode}
                  </div>
                )}

                {/* Mode 2: Operations Focus Mode */}
                {dashboardViewMode === "operations" && (
                  <div className="space-y-6">
                    {ticketsHubNode}
                    {slaWatchNode}
                    {operationsHubNode}
                    {(housekeepingNode || donutNode) && (
                      <div className="grid gap-5 md:grid-cols-2">
                        {housekeepingNode}
                        {donutNode}
                      </div>
                    )}
                    {deptNode}
                  </div>
                )}

                {/* Mode 3: Analytics & Capacity Mode */}
                {dashboardViewMode === "analytics" && (
                  <div className="space-y-6">
                    {chartsNode}
                    {matrixNode}
                    {ticketsHubNode}
                    {slaWatchNode}
                    {(deptNode || donutNode || genderNode) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {deptNode}
                        {donutNode}
                        {genderNode}
                      </div>
                    )}
                  </div>
                )}

                {/* Mode 4: Compact High-Density View */}
                {dashboardViewMode === "compact" && (
                  <div className="space-y-5">
                    {ticketsHubNode}
                    {slaWatchNode}
                    {(chartsNode || deptNode) && (
                      <div className="grid gap-5 lg:grid-cols-2">
                        {chartsNode}
                        {deptNode}
                      </div>
                    )}
                    {(operationsHubNode || housekeepingNode) && (
                      <div className="grid gap-5 lg:grid-cols-2">
                        {operationsHubNode}
                        {housekeepingNode}
                      </div>
                    )}
                    {donutNode}
                  </div>
                )}
              </>
            );
          })()}
        </>
      )}

      {/* Dashboard Customize Dialog */}
      <DashboardCustomizeDialog
        open={customizeOpen}
        onOpenChange={setCustomizeOpen}
        ar={ar}
        registry={registry}
        userPreferences={userPreferences}
        widgetPermissions={widgetPermissions}
        isWidgetVisible={isWidgetVisible}
        toggleWidget={toggleWidget}
        setWidgetVisible={setWidgetVisible}
        resetToDefault={resetToDefault}
        enableAll={enableAll}
        disableAll={disableAll}
        visibleCount={visibleCount}
        totalAllowedCount={totalAllowedCount}
      />
    </div>
  );
}
