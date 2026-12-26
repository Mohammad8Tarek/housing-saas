import { useState, useMemo, useEffect } from "react";
import {
  CalendarRange,
  TrendingUp,
  Users,
  LogOut,
  BedDouble,
  ArrowUpRight,
  ArrowDownRight,
  Building,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import {
  computeOccupancyForecast,
  type OccupancyForecast,
} from "@workspace/report-rows";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const BROWSER_TIME_ZONE = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
})();

const emptyForecast = (ar: boolean) =>
  computeOccupancyForecast({
    ar,
    rooms: [],
    assignments: [],
    reservations: [],
    horizonDays: 0,
    buildingId: "all",
  });
const EMPTY_FORECAST_AR = emptyForecast(true);
const EMPTY_FORECAST_EN = emptyForecast(false);

interface OccupancyForecastTabProps {
  ar: boolean;
  isLoading: boolean;
  properties: any[];
  activePropertyId?: string | number | null;
  /** Property the API computes the forecast for (GET /api/reports/occupancy-forecast). */
  propId?: number;
  /** Building choices for the filter. */
  buildings: any[];
  onExportPDF?: () => void;
  onExportExcel?: () => void;
  onRegisterExport?: (actions: {
    exportExcel?: () => void;
    exportPDF?: () => void;
  }) => void;
}

export function OccupancyForecastTab({
  ar,
  isLoading,
  properties = [],
  activePropertyId,
  propId,
  buildings = [],
  onExportPDF,
  onExportExcel,
  onRegisterExport,
}: OccupancyForecastTabProps) {
  useEffect(() => {
    onRegisterExport?.({
      exportExcel: onExportExcel,
      exportPDF: onExportPDF,
    });
  }, [onExportExcel, onExportPDF, onRegisterExport]);

  // Horizon: 7, 14, or 30 days
  const [horizonDays, setHorizonDays] = useState<number>(7);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>("all");

  const activePropObj = useMemo(() => {
    return properties.find(
      (p: any) => String(p.id) === String(activePropertyId),
    );
  }, [properties, activePropertyId]);

  // Computed by the API in the browser's time zone (same code as before, now
  // in @workspace/report-rows), so this tab needs no stay/reservation lists.
  const forecastQuery = useQuery({
    queryKey: [
      "report-occupancy-forecast",
      propId,
      horizonDays,
      selectedBuildingId,
      ar,
    ],
    queryFn: () => {
      const qs = new URLSearchParams({
        propertyId: String(propId),
        lang: ar ? "ar" : "en",
        horizon: String(horizonDays),
        buildingId: selectedBuildingId,
      });
      if (BROWSER_TIME_ZONE) qs.set("tz", BROWSER_TIME_ZONE);
      return customFetch<OccupancyForecast>(
        `/api/reports/occupancy-forecast?${qs}`,
      );
    },
    enabled: !!propId,
    placeholderData: keepPreviousData,
  });
  const { totalCapacity, forecastData, aggregateMetrics } =
    forecastQuery.data ?? (ar ? EMPTY_FORECAST_AR : EMPTY_FORECAST_EN);
  isLoading = isLoading || forecastQuery.isLoading;

  if (isLoading) {
    return (
      <div className="space-y-4 p-4">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Banner & Horizon Switcher */}
      <div className="bg-gradient-to-r from-primary via-navy-hover to-primary text-white rounded-2xl p-5 shadow-sm border border-gold/30 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-96 bg-gold/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-gold/20 text-gold rounded-xl border border-gold/30 backdrop-blur-md">
              <CalendarRange className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight">
                  {ar
                    ? "توقعات الإشغال والأسرة المتاحة"
                    : "Occupancy & Bed Availability Forecast"}
                </h2>
                <Badge
                  variant="outline"
                  className="text-xs border-gold/40 text-gold bg-gold/10"
                >
                  {ar
                    ? `أفق ${horizonDays} يوماً`
                    : `${horizonDays}-Day Horizon`}
                </Badge>
              </div>
              <p className="text-xs text-gold/80 mt-1">
                {ar
                  ? `توقعات يومية لحركة النزلاء والمقيمين والقادمين والمغادرين لمنتجع ${activePropObj?.name || "الفندق"}.`
                  : `Day-by-day projected occupancy, arrivals, and departures for ${activePropObj?.name || "Property"}.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Building filter */}
            <select
              value={selectedBuildingId}
              onChange={(e) => setSelectedBuildingId(e.target.value)}
              aria-label={ar ? "تصفية حسب المبنى" : "Filter by building"}
              className="bg-black/25 text-white text-xs border border-gold/30 rounded-lg px-3 py-1.5 focus:outline-hidden focus:ring-2 focus:ring-gold/40"
            >
              <option value="all">
                {ar ? "كافة المباني (السكن بالكامل)" : "All Buildings"}
              </option>
              {buildings.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>

            {/* Horizon Selector */}
            <div className="inline-flex rounded-lg bg-black/30 p-1 border border-gold/30">
              <button
                type="button"
                onClick={() => setHorizonDays(7)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                  horizonDays === 7
                    ? "bg-gold text-primary shadow-xs"
                    : "text-gold hover:text-white"
                }`}
              >
                {ar ? "7 أيام" : "7 Days"}
              </button>
              <button
                type="button"
                onClick={() => setHorizonDays(14)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                  horizonDays === 14
                    ? "bg-gold text-primary shadow-xs"
                    : "text-gold hover:text-white"
                }`}
              >
                {ar ? "14 يوماً" : "14 Days"}
              </button>
              <button
                type="button"
                onClick={() => setHorizonDays(30)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-all ${
                  horizonDays === 30
                    ? "bg-gold text-primary shadow-xs"
                    : "text-gold hover:text-white"
                }`}
              >
                {ar ? "30 يوماً" : "30 Days"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 6 Summary Metric Cards for Horizon */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="border rounded-2xl p-3.5 bg-card/75 shadow-xs border-border/50 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground mb-1">
            <span>
              {ar ? "متوسط الإشغال المتوقع" : "Avg Projected Occupancy"}
            </span>
            <div className="p-1.5 rounded-lg bg-primary/10 text-gold-muted">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold tracking-tight text-gold-muted text-gold-muted">
            {aggregateMetrics.avgOcc}%
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {ar
              ? `خلال ${horizonDays} يوماً مقبلة`
              : `Across ${horizonDays} days`}
          </p>
        </div>

        <div className="border rounded-2xl p-3.5 bg-status-rejected-text/5 shadow-xs border-status-rejected-text/20 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-status-rejected-text mb-1">
            <span>{ar ? "أعلى إشغال (الذروة)" : "Peak Occupancy"}</span>
            <div className="p-1.5 rounded-lg bg-status-rejected-text/10 text-status-rejected-text">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold tracking-tight text-status-rejected-text">
            {aggregateMetrics.peakOcc}%
          </p>
          <p
            className="text-xs text-muted-foreground mt-0.5 truncate"
            title={aggregateMetrics.peakDate}
          >
            {aggregateMetrics.peakDate}
          </p>
        </div>

        <div className="border rounded-2xl p-3.5 bg-status-approved-text/5 shadow-xs border-status-approved-text/20 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-status-approved-text mb-1">
            <span>{ar ? "إجمالي القادمين" : "Total Due In"}</span>
            <div className="p-1.5 rounded-lg bg-status-approved-text/10 text-status-approved-text">
              <Users className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold tracking-tight text-status-approved-text">
            +{aggregateMetrics.totalArrivals}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {ar ? "حجوزات مؤكدة قادمة" : "Confirmed bookings"}
          </p>
        </div>

        <div className="border rounded-2xl p-3.5 bg-status-low-text/5 shadow-xs border-status-low-text/20 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-status-low-text mb-1">
            <span>{ar ? "إجمالي المغادرين" : "Total Due Out"}</span>
            <div className="p-1.5 rounded-lg bg-status-low-text/10 text-status-low-text">
              <LogOut className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold tracking-tight text-status-low-text">
            -{aggregateMetrics.totalDepartures}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {ar ? "تصفيات ومغادرات مجدولة" : "Scheduled checkouts"}
          </p>
        </div>

        <div className="border rounded-2xl p-3.5 bg-sky-500/5 shadow-xs border-sky-500/20 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-700 dark:text-sky-300 mb-1">
            <span>{ar ? "أدنى أسرة شاغرة متاحة" : "Lowest Availability"}</span>
            <div className="p-1.5 rounded-lg bg-sky-500/10 text-sky-600">
              <BedDouble className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-2xl font-extrabold tracking-tight text-sky-600 dark:text-sky-400">
            {aggregateMetrics.minVacant}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {ar
              ? `من إجمالي ${totalCapacity} سرير`
              : `Of ${totalCapacity} total beds`}
          </p>
        </div>

        <div className="border rounded-2xl p-3.5 bg-purple-500/5 shadow-xs border-purple-500/20 backdrop-blur-xl flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-purple-700 dark:text-purple-300 mb-1">
            <span>{ar ? "صافي حركة الفترة" : "Net Horizon Shift"}</span>
            <div className="p-1.5 rounded-lg bg-purple-500/10 text-purple-600">
              {aggregateMetrics.netChange >= 0 ? (
                <ArrowUpRight className="w-3.5 h-3.5" />
              ) : (
                <ArrowDownRight className="w-3.5 h-3.5" />
              )}
            </div>
          </div>
          <p
            className={`text-2xl font-extrabold tracking-tight ${
              aggregateMetrics.netChange > 0
                ? "text-status-approved-text"
                : aggregateMetrics.netChange < 0
                  ? "text-status-low-text"
                  : "text-foreground"
            }`}
          >
            {aggregateMetrics.netChange > 0
              ? `+${aggregateMetrics.netChange}`
              : aggregateMetrics.netChange}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {ar ? "فارق القادمين عن المغادرين" : "Arrivals minus departures"}
          </p>
        </div>
      </div>

      {/* Visual Day-by-Day Forecast Trend Bar Chart */}
      <div className="border rounded-2xl bg-card p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-gold-muted" />
            <h3 className="font-bold text-sm text-foreground">
              {ar
                ? `المسار البياني لنسبة الإشغال المتوقعة (${horizonDays} يوماً)`
                : `Projected Occupancy Trendline (${horizonDays} Days)`}
            </h3>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-status-approved-text" />
              {ar ? "طبيعي (<75%)" : "Normal"}
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-status-low-text" />
              {ar ? "مرتفع (75-89%)" : "Busy"}
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-status-rejected-text" />
              {ar ? "ذروة (>=90%)" : "Peak"}
            </span>
          </div>
        </div>

        {/* Visual Columns Bar */}
        <div className="grid grid-cols-7 sm:grid-cols-7 lg:grid-cols-14 gap-2 pt-2">
          {forecastData.slice(0, 14).map((d) => {
            const barColor =
              d.occPercent >= 90
                ? "bg-status-rejected-text"
                : d.occPercent >= 75
                  ? "bg-status-low-text"
                  : "bg-status-approved-text";
            return (
              <div
                key={d.dateIso}
                className="flex flex-col items-center justify-end h-32 p-2 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800 group hover:border-gold/40 transition-all"
              >
                <span className="text-xs font-bold font-mono text-foreground mb-1">
                  {d.occPercent}%
                </span>
                <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-t h-16 flex items-end overflow-hidden">
                  <div
                    className={`w-full transition-all duration-500 rounded-t ${barColor}`}
                    style={{
                      height: `${Math.max(10, Math.min(100, d.occPercent))}%`,
                    }}
                  />
                </div>
                <div className="text-center mt-2">
                  <p className="text-xs font-semibold text-foreground truncate">
                    {d.dayName.slice(0, 3)}
                  </p>
                  <p className="text-xs font-mono text-muted-foreground">
                    {d.dateDisplay.slice(0, 5)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Day-by-Day Forecast Ledger Table */}
      <div className="border rounded-2xl bg-card overflow-hidden shadow-xs">
        <div className="p-4 border-b bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building className="w-4 h-4 text-gold-muted" />
            <h3 className="font-bold text-sm text-foreground">
              {ar
                ? "جدول سجل التوقعات اليومية (Daily Forecast Ledger)"
                : "Daily Forecast Ledger"}
            </h3>
          </div>
          <span className="text-xs text-muted-foreground">
            {ar
              ? `إجمالي السعة المتاحة: ${totalCapacity} سرير`
              : `Total Capacity: ${totalCapacity} Beds`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-sidebar hover:bg-sidebar text-white">
                <TableHead className="text-white">
                  {ar ? "التاريخ واليوم" : "Date & Day"}
                </TableHead>
                <TableHead className="text-white text-center">
                  {ar ? "الوصول المتوقع (+ Due In)" : "Expected Arrivals"}
                </TableHead>
                <TableHead className="text-white text-center">
                  {ar ? "المغادرة المتوقعة (- Due Out)" : "Expected Departures"}
                </TableHead>
                <TableHead className="text-white text-center">
                  {ar ? "صافي الحركة" : "Net Shift"}
                </TableHead>
                <TableHead className="text-white text-center">
                  {ar ? "الأسرة المشغولة" : "Projected Occupied"}
                </TableHead>
                <TableHead className="text-white text-center">
                  {ar ? "الأسرة الشاغرة" : "Projected Vacant"}
                </TableHead>
                <TableHead className="text-white text-center min-w-[140px]">
                  {ar ? "نسبة الإشغال" : "Occupancy Rate"}
                </TableHead>
                <TableHead className="text-white text-center">
                  {ar ? "مستوى الضغط" : "Demand Level"}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {forecastData.map((row) => (
                <TableRow
                  key={row.dateIso}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                >
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-primary/5 dark:bg-gold/10 border border-border border-gold/30 flex flex-col items-center justify-center text-xs font-bold text-gold-muted dark:text-gold shrink-0">
                        <span>{row.dateDisplay.slice(0, 2)}</span>
                      </div>
                      <div>
                        <p className="font-bold text-sm text-foreground">
                          {row.dayName}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          {row.dateDisplay}
                        </p>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="text-center">
                    {row.dayArrivals > 0 ? (
                      <Badge
                        variant="secondary"
                        className="font-mono bg-status-approved-bg text-status-approved-text border-status-approved-text/40 font-bold"
                      >
                        +{row.dayArrivals}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground font-mono">
                        0
                      </span>
                    )}
                  </TableCell>

                  <TableCell className="text-center">
                    {row.dayDepartures > 0 ? (
                      <Badge
                        variant="secondary"
                        className="font-mono bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40 font-bold"
                      >
                        -{row.dayDepartures}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground font-mono">
                        0
                      </span>
                    )}
                  </TableCell>

                  <TableCell className="text-center">
                    <span
                      className={`font-mono text-xs font-bold ${
                        row.netMovement > 0
                          ? "text-status-approved-text"
                          : row.netMovement < 0
                            ? "text-status-rejected-text"
                            : "text-muted-foreground"
                      }`}
                    >
                      {row.netMovement > 0
                        ? `+${row.netMovement}`
                        : row.netMovement}
                    </span>
                  </TableCell>

                  <TableCell className="text-center font-mono font-bold text-sm text-foreground">
                    {row.projectedOccupied}
                  </TableCell>

                  <TableCell className="text-center font-mono text-sm font-semibold text-status-approved-text">
                    {row.projectedVacant}
                  </TableCell>

                  <TableCell className="text-center">
                    <div className="flex items-center gap-2 justify-center">
                      <span className="font-mono font-bold text-xs w-10 text-right">
                        {row.occPercent}%
                      </span>
                      <Progress value={row.occPercent} className="w-20 h-2" />
                    </div>
                  </TableCell>

                  <TableCell className="text-center">
                    <Badge
                      variant="outline"
                      className={
                        row.demand === "CRITICAL"
                          ? "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40 font-bold"
                          : row.demand === "HIGH"
                            ? "bg-status-low-bg text-status-low-text border-status-low-text/40 font-semibold"
                            : row.demand === "LOW"
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : "bg-status-approved-bg text-status-approved-text border-status-approved-text/40"
                      }
                    >
                      {row.demand === "CRITICAL"
                        ? ar
                          ? "ذروة إشغال"
                          : "Peak Demand"
                        : row.demand === "HIGH"
                          ? ar
                            ? "إشغال مرتفع"
                            : "High Demand"
                          : row.demand === "LOW"
                            ? ar
                              ? "إشغال منخفض"
                              : "Low Demand"
                            : ar
                              ? "إشغال طبيعي"
                              : "Normal Demand"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}
