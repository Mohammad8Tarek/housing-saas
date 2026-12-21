import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { loadStyledXlsx, writeSunriseWorkbook } from "@/lib/xlsx-brand";
import { ReportPrintStudioModal } from "./ReportPrintStudioModal";
import type { ReportColumnConfig } from "./PrintableReportDocument";
import {
  HeartHandshake,
  Star,
  Smile,
  Meh,
  Frown,
  Building2,
  Lock,
  Search,
  CheckCircle2,
  TrendingUp,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { formatDate, getExportFileName } from "@/lib/date-utils";
import { DataPagination } from "@/components/DataPagination";

interface HousingRatingsTabProps {
  ar: boolean;
  activePropertyId?: number | string | null;
  properties?: any[];
  onRegisterExport?: (actions: {
    exportExcel?: () => void;
    exportPDF?: () => void;
  }) => void;
}

export function HousingRatingsTab({
  ar,
  activePropertyId,
  properties = [],
  onRegisterExport,
}: HousingRatingsTabProps) {
  const [selectedProp, setSelectedProp] = useState<string>(
    activePropertyId && activePropertyId !== "all"
      ? String(activePropertyId)
      : "all",
  );
  const [ratingFilter, setRatingFilter] = useState<string>("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [searchComment, setSearchComment] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);

  const queryPropertyId =
    selectedProp !== "all"
      ? selectedProp
      : activePropertyId && activePropertyId !== "all"
        ? String(activePropertyId)
        : "all";

  const {
    data: responseData,
    isLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: [
      "housing-ratings-report",
      queryPropertyId,
      ratingFilter,
      fromDate,
      toDate,
      currentPage,
      pageSize,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (queryPropertyId && queryPropertyId !== "all")
        params.append("propertyId", queryPropertyId);
      if (ratingFilter && ratingFilter !== "all")
        params.append("rating", ratingFilter);
      if (fromDate) params.append("fromDate", fromDate);
      if (toDate) params.append("toDate", toDate);
      params.append("page", String(currentPage));
      params.append("limit", String(pageSize));

      const res = await fetch(
        `/api/reports/housing-ratings?${params.toString()}`,
      );
      if (!res.ok) {
        throw new Error("Failed to fetch housing ratings report");
      }
      return res.json();
    },
  });

  const stats = responseData?.stats || {
    totalRatings: 0,
    satisfiedCount: 0,
    neutralCount: 0,
    dissatisfiedCount: 0,
    satisfiedPct: 0,
    neutralPct: 0,
    dissatisfiedPct: 0,
    satisfactionRate: 0,
    averageScore: 0,
    commentsCount: 0,
  };

  const propertyBreakdown: any[] = responseData?.propertyBreakdown || [];
  const commentsList: any[] = responseData?.comments || [];

  // Full comment set fetched on demand for exports (not shipped on every page).
  const fetchAllRows = async (): Promise<any[]> => {
    const params = new URLSearchParams();
    if (queryPropertyId && queryPropertyId !== "all")
      params.append("propertyId", queryPropertyId);
    if (ratingFilter && ratingFilter !== "all")
      params.append("rating", ratingFilter);
    if (fromDate) params.append("fromDate", fromDate);
    if (toDate) params.append("toDate", toDate);
    params.append("all", "1");
    try {
      const res = await fetch(
        `/api/reports/housing-ratings?${params.toString()}`,
      );
      if (!res.ok) throw new Error("fetch failed");
      const json = await res.json();
      return json.allComments || json.comments || [];
    } catch {
      return commentsList;
    }
  };

  const filteredComments = useMemo(() => {
    if (!searchComment.trim()) return commentsList;
    const s = searchComment.toLowerCase().trim();
    return commentsList.filter(
      (c) =>
        (c.comment && c.comment.toLowerCase().includes(s)) ||
        (c.propertyName && c.propertyName.toLowerCase().includes(s)),
    );
  }, [commentsList, searchComment]);

  const handleExportExcel = async () => {
    const rowsToExport = await fetchAllRows();
    const excelRows = rowsToExport.map((r: any, idx: number) => ({
      "#": idx + 1,
      [ar ? "السكن / الفندق" : "Property"]: r.propertyName || "-",
      [ar ? "التقييم" : "Rating"]:
        r.rating === "satisfied"
          ? ar
            ? "راضي"
            : "Satisfied"
          : r.rating === "neutral"
            ? ar
              ? "متوسط"
              : "Neutral"
            : ar
              ? "غير راضي"
              : "Dissatisfied",
      [ar ? "الدرجة (من 5)" : "Score (out of 5)"]: r.score || "-",
      [ar
        ? "الملاحظة / المقترح (سري ومجهول)"
        : "Feedback / Comment (Anonymous)"]: r.comment || "-",
      [ar ? "تاريخ التقييم" : "Date"]: formatDate(r.createdAt),
    }));

    const XLSX = await loadStyledXlsx();
    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Housing Pulse Ratings");

    const propName =
      properties.find((p) => String(p.id) === String(queryPropertyId))?.name ||
      "All_Properties";
    await writeSunriseWorkbook(
      wb,
      getExportFileName(`Housing_Pulse_Ratings_${propName}`, "xlsx"),
      { rtl: ar },
    );
  };

  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [studioRows, setStudioRows] = useState<Record<string, any>[]>([]);

  const studioColumns: ReportColumnConfig[] = [
    { key: "property", header: "Property", headerAr: "السكن" },
    { key: "rating", header: "Rating", headerAr: "التقييم" },
    { key: "score", header: "Score", headerAr: "الدرجة" },
    {
      key: "comment",
      header: "Feedback / Comment",
      headerAr: "الملاحظة (سرية ومجهولة)",
    },
    { key: "date", header: "Date", headerAr: "التاريخ", type: "date" },
  ];

  const handlePrintReport = async () => {
    const rows = (await fetchAllRows()).map((r: any) => ({
      property: r.propertyName || "-",
      rating:
        r.rating === "satisfied"
          ? ar
            ? "راضي"
            : "Satisfied"
          : r.rating === "neutral"
            ? ar
              ? "متوسط"
              : "Neutral"
            : ar
              ? "غير راضي"
              : "Dissatisfied",
      score: `${r.score} / 5`,
      comment: r.comment || "-",
      date: formatDate(r.createdAt),
    }));

    if (!rows.length) {
      toast.warning(
        ar
          ? "لا توجد بيانات تقييم متاحة للطباعة"
          : "No evaluation data available to print",
      );
      return;
    }
    setStudioRows(rows);
    setIsStudioOpen(true);
  };

  useEffect(() => {
    if (onRegisterExport) {
      onRegisterExport({
        exportExcel: handleExportExcel,
        exportPDF: handlePrintReport,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onRegisterExport, queryPropertyId, ar, stats]);

  const resetFilters = () => {
    setSelectedProp("all");
    setRatingFilter("all");
    setFromDate("");
    setToDate("");
    setSearchComment("");
    setCurrentPage(1);
  };

  return (
    <div className="space-y-6">
      {/* ── TOP KPI METRIC CARDS ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Overall Satisfaction */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "نسبة الرضا العامة" : "Satisfaction Rate"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-status-approved-text/10 text-status-approved-text flex items-center justify-center">
              <HeartHandshake className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-foreground flex items-baseline gap-2">
              <span>{stats.satisfactionRate}%</span>
              <span className="text-xs font-medium text-status-approved-text flex items-center gap-0.5">
                <Smile className="w-3.5 h-3.5" />
                {stats.satisfiedCount} {ar ? "راضي" : "Satisfied"}
              </span>
            </div>
            <Progress
              value={stats.satisfactionRate}
              className="h-2 mt-3 bg-muted"
            />
          </div>
        </div>

        {/* KPI 2: Average Score */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "متوسط التقييم العام" : "Average Score"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-status-low-text/10 text-status-low-text flex items-center justify-center">
              <Star className="w-5 h-5 fill-status-low-text text-status-low-text" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-foreground flex items-baseline gap-1.5">
              <span>{stats.averageScore}</span>
              <span className="text-sm font-medium text-muted-foreground">
                / 5.0
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-status-low-text" />
              <span>
                {ar
                  ? "مقياس جودة السكن الأسبوعي"
                  : "Weekly Housing Quality Index"}
              </span>
            </p>
          </div>
        </div>

        {/* KPI 3: Total Submissions */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "إجمالي التقييمات المستلمة" : "Total Ratings"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-foreground">
              {stats.totalRatings}
            </div>
            <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-muted-foreground/70" />
              <span>
                {ar ? "تحديث تلقائي كل 7 أيام" : "Auto-recurring every 7 days"}
              </span>
            </p>
          </div>
        </div>

        {/* KPI 4: Feedback Comments Count */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "الملاحظات والمقترحات" : "Written Feedback"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
              <MessageSquare className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-foreground">
              {stats.commentsCount}
            </div>
            <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
              <span>
                {ar
                  ? "ملاحظات سرية لتحسين الخدمات"
                  : "Anonymous suggestions for improvement"}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* ── SATISFACTION DISTRIBUTION BREAKDOWN BAR ── */}
      <div className="rounded-2xl border bg-card p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <span>
              {ar
                ? "توزيع نسب الرضا (استطلاع الـ 7 أيام)"
                : "Satisfaction Distribution (7-Day Pulse)"}
            </span>
          </h3>
          <span className="text-xs text-muted-foreground font-mono">
            {stats.totalRatings} {ar ? "مشارك" : "responses"}
          </span>
        </div>

        <div className="h-4 w-full rounded-full overflow-hidden flex bg-muted">
          {stats.satisfiedPct > 0 && (
            <div
              style={{ width: `${stats.satisfiedPct}%` }}
              className="bg-status-approved-text transition-all duration-500"
              title={`${ar ? "راضي" : "Satisfied"}: ${stats.satisfiedCount} (${stats.satisfiedPct}%)`}
            />
          )}
          {stats.neutralPct > 0 && (
            <div
              style={{ width: `${stats.neutralPct}%` }}
              className="bg-status-low-text transition-all duration-500"
              title={`${ar ? "متوسط" : "Neutral"}: ${stats.neutralCount} (${stats.neutralPct}%)`}
            />
          )}
          {stats.dissatisfiedPct > 0 && (
            <div
              style={{ width: `${stats.dissatisfiedPct}%` }}
              className="bg-status-rejected-text transition-all duration-500"
              title={`${ar ? "غير راضي" : "Dissatisfied"}: ${stats.dissatisfiedCount} (${stats.dissatisfiedPct}%)`}
            />
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs">
          <div className="p-2 rounded-xl bg-status-approved-text/10 border border-status-approved-text/20">
            <div className="font-bold text-status-approved-text flex items-center justify-center gap-1">
              <Smile className="w-3.5 h-3.5" />
              <span>{ar ? "راضي" : "Satisfied"}</span>
            </div>
            <div className="text-sm font-extrabold text-foreground mt-0.5">
              {stats.satisfiedCount} ({stats.satisfiedPct}%)
            </div>
          </div>

          <div className="p-2 rounded-xl bg-status-low-text/10 border border-status-low-text/20">
            <div className="font-bold text-status-low-text flex items-center justify-center gap-1">
              <Meh className="w-3.5 h-3.5" />
              <span>{ar ? "متوسط" : "Neutral"}</span>
            </div>
            <div className="text-sm font-extrabold text-foreground mt-0.5">
              {stats.neutralCount} ({stats.neutralPct}%)
            </div>
          </div>

          <div className="p-2 rounded-xl bg-status-rejected-text/10 border border-status-rejected-text/20">
            <div className="font-bold text-status-rejected-text flex items-center justify-center gap-1">
              <Frown className="w-3.5 h-3.5" />
              <span>{ar ? "غير راضي" : "Dissatisfied"}</span>
            </div>
            <div className="text-sm font-extrabold text-foreground mt-0.5">
              {stats.dissatisfiedCount} ({stats.dissatisfiedPct}%)
            </div>
          </div>
        </div>
      </div>

      {/* ── PROPERTY BREAKDOWN COMPARISON ── */}
      {propertyBreakdown.length > 0 && (
        <div className="rounded-2xl border bg-card p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Building2 className="w-4 h-4 text-primary" />
              <span>
                {ar
                  ? "مقارنة مستويات الرضا بين السكنات والفنادق"
                  : "Property Satisfaction Benchmark"}
              </span>
            </h3>
          </div>

          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="font-bold">
                    {ar ? "السكن / الخاصية" : "Property"}
                  </TableHead>
                  <TableHead className="text-center font-bold">
                    {ar ? "إجمالي التقييمات" : "Total Ratings"}
                  </TableHead>
                  <TableHead className="text-center font-bold text-status-approved-text">
                    {ar ? "راضي" : "Satisfied"}
                  </TableHead>
                  <TableHead className="text-center font-bold text-status-low-text">
                    {ar ? "متوسط" : "Neutral"}
                  </TableHead>
                  <TableHead className="text-center font-bold text-status-rejected-text">
                    {ar ? "غير راضي" : "Dissatisfied"}
                  </TableHead>
                  <TableHead className="text-center font-bold">
                    {ar ? "متوسط الدرجة" : "Avg Score"}
                  </TableHead>
                  <TableHead className="font-bold">
                    {ar ? "مؤشر الرضا" : "Satisfaction Index"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {propertyBreakdown.map((pb) => (
                  <TableRow key={pb.propertyId}>
                    <TableCell className="font-bold text-foreground flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-primary" />
                      <span>{pb.propertyName}</span>
                    </TableCell>
                    <TableCell className="text-center font-mono font-medium">
                      {pb.total}
                    </TableCell>
                    <TableCell className="text-center font-medium text-status-approved-text">
                      {pb.satisfied} (
                      {pb.total > 0
                        ? Math.round((pb.satisfied / pb.total) * 100)
                        : 0}
                      %)
                    </TableCell>
                    <TableCell className="text-center font-medium text-status-low-text">
                      {pb.neutral} (
                      {pb.total > 0
                        ? Math.round((pb.neutral / pb.total) * 100)
                        : 0}
                      %)
                    </TableCell>
                    <TableCell className="text-center font-medium text-status-rejected-text">
                      {pb.dissatisfied} (
                      {pb.total > 0
                        ? Math.round((pb.dissatisfied / pb.total) * 100)
                        : 0}
                      %)
                    </TableCell>
                    <TableCell className="text-center font-bold">
                      <Badge
                        variant="outline"
                        className="font-mono bg-status-low-text/10 text-status-low-text border-status-low-text/40"
                      >
                        {pb.averageScore} / 5
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Progress
                          value={pb.satisfactionRate}
                          className="h-2 w-24"
                        />
                        <span className="text-xs font-bold">
                          {pb.satisfactionRate}%
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* ── FILTER & SEARCH TOOLBAR ── */}
      <div className="rounded-2xl border bg-card p-4 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 flex-1">
            {/* Property Selector */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {ar ? "تصفية بالسكن" : "Filter Property"}
              </Label>
              <Select
                value={selectedProp}
                onValueChange={(val) => {
                  setSelectedProp(val);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="text-xs h-9">
                  <SelectValue
                    placeholder={ar ? "كافة السكنات" : "All Properties"}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {ar ? "كافة السكنات والفنادق" : "All Properties"}
                  </SelectItem>
                  {properties.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.displayName || p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Rating Filter */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {ar ? "تصفية بالتقييم" : "Filter Rating"}
              </Label>
              <Select
                value={ratingFilter}
                onValueChange={(val) => {
                  setRatingFilter(val);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="text-xs h-9">
                  <SelectValue
                    placeholder={ar ? "كافة التقييمات" : "All Ratings"}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {ar ? "كافة التقييمات" : "All Ratings"}
                  </SelectItem>
                  <SelectItem value="satisfied">
                    {ar ? "راضي فقط" : "Satisfied Only"}
                  </SelectItem>
                  <SelectItem value="neutral">
                    {ar ? "متوسط فقط" : "Neutral Only"}
                  </SelectItem>
                  <SelectItem value="dissatisfied">
                    {ar ? "غير راضي فقط" : "Dissatisfied Only"}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Date From */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {ar ? "من تاريخ" : "From Date"}
              </Label>
              <DateInput
                value={fromDate}
                onChange={(iso) => {
                  setFromDate(iso);
                  setCurrentPage(1);
                }}
                className="text-xs h-9"
              />
            </div>

            {/* Date To */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {ar ? "إلى تاريخ" : "To Date"}
              </Label>
              <DateInput
                value={toDate}
                onChange={(iso) => {
                  setToDate(iso);
                  setCurrentPage(1);
                }}
                className="text-xs h-9"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="text-xs h-9"
              title={ar ? "إعادة ضبط الفلاتر" : "Reset Filters"}
            >
              <RefreshCw className="w-3.5 h-3.5 me-1" />
              <span>{ar ? "إعادة ضبط" : "Reset"}</span>
            </Button>
          </div>
        </div>

        {/* Search in comments */}
        <div className="relative">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-muted-foreground" />
          <Input
            type="text"
            value={searchComment}
            onChange={(e) => setSearchComment(e.target.value)}
            placeholder={
              ar
                ? "ابحث في نصوص الملاحظات والمقترحات المكتوبة من السكان..."
                : "Search written resident feedback and comments..."
            }
            className="text-xs ps-9 h-9"
          />
        </div>
      </div>

      {/* ── ANONYMOUS COMMENTS FEED TABLE ── */}
      <div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
        <div className="p-4 border-b bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-primary" />
              <span>
                {ar
                  ? "سجل التقييمات والملاحظات المجهولة (سرية السكان 100%)"
                  : "Anonymous Feedback & Comments Stream"}
              </span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-muted-foreground/70" />
              <span>
                {ar
                  ? "يتم تشفير وتجهيل هوية الساكن والغرفة بالكامل لتشجيع الصراحة التامة."
                  : "All resident IDs, names, and room numbers are strictly masked for confidentiality."}
              </span>
            </p>
          </div>
          <span className="text-xs font-mono font-medium text-muted-foreground">
            {stats.commentsCount} {ar ? "ملاحظة مسجلة" : "written comments"}
          </span>
        </div>

        {filteredComments.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground text-xs space-y-2">
            <MessageSquare className="w-8 h-8 mx-auto opacity-30" />
            <p>
              {ar
                ? "لا توجد تقييمات تطابق معايير البحث الحالية."
                : "No ratings found matching current filters."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40">
                  <TableHead className="w-14 text-center font-bold">
                    #
                  </TableHead>
                  <TableHead className="w-40 font-bold">
                    {ar ? "السكن" : "Property"}
                  </TableHead>
                  <TableHead className="w-32 text-center font-bold">
                    {ar ? "التقييم" : "Rating"}
                  </TableHead>
                  <TableHead className="w-24 text-center font-bold">
                    {ar ? "الدرجة" : "Score"}
                  </TableHead>
                  <TableHead className="font-bold">
                    {ar ? "الملاحظة / المقترح المكتوب" : "Resident Feedback"}
                  </TableHead>
                  <TableHead className="w-32 text-end font-bold">
                    {ar ? "التاريخ" : "Date"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredComments.map((r: any, idx: number) => {
                  const isSatisfied = r.rating === "satisfied";
                  const isNeutral = r.rating === "neutral";

                  return (
                    <TableRow key={r.id || idx} className="hover:bg-muted/30">
                      <TableCell className="text-center font-mono text-xs text-muted-foreground">
                        {(currentPage - 1) * pageSize + idx + 1}
                      </TableCell>
                      <TableCell className="text-xs font-semibold">
                        <Badge
                          variant="outline"
                          className="font-normal text-xs bg-background"
                        >
                          {r.propertyName}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        {isSatisfied ? (
                          <Badge className="bg-status-approved-text/15 text-status-approved-text border-status-approved-text/30 font-medium text-xs gap-1">
                            <Smile className="w-3 h-3" />
                            <span>{ar ? "راضي" : "Satisfied"}</span>
                          </Badge>
                        ) : isNeutral ? (
                          <Badge className="bg-status-low-text/15 text-status-low-text border-status-low-text/30 font-medium text-xs gap-1">
                            <Meh className="w-3 h-3" />
                            <span>{ar ? "متوسط" : "Neutral"}</span>
                          </Badge>
                        ) : (
                          <Badge className="bg-status-rejected-text/15 text-status-rejected-text border-status-rejected-text/30 font-medium text-xs gap-1">
                            <Frown className="w-3 h-3" />
                            <span>{ar ? "غير راضي" : "Dissatisfied"}</span>
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs font-bold text-foreground">
                        {r.score} / 5
                      </TableCell>
                      <TableCell className="text-xs">
                        {r.comment ? (
                          <div className="p-2.5 rounded-xl bg-muted/40 border border-border/50 text-foreground leading-relaxed italic">
                            "{r.comment}"
                          </div>
                        ) : (
                          <span className="text-muted-foreground italic text-xs">
                            {ar ? "بدون ملاحظة مكتوبة" : "No written comment"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-end font-mono text-xs text-muted-foreground whitespace-nowrap">
                        {formatDate(r.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {/* Pagination */}
        <div className="p-3 border-t bg-muted/10">
          <DataPagination
            total={stats.commentsCount || stats.totalRatings}
            pageSize={pageSize}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setCurrentPage(1);
            }}
          />
        </div>
      </div>

      <ReportPrintStudioModal
        open={isStudioOpen}
        onOpenChange={setIsStudioOpen}
        title="Weekly Housing Quality Pulse Report (Anonymous)"
        titleAr="تقرير استطلاع جودة السكن الأسبوعي (سري تماماً)"
        subtitle={
          ar
            ? "نتائج قياس رضا السكان الدوري عن جودة السكن والخدمات"
            : "Periodic accommodation satisfaction metrics & anonymous feedback"
        }
        propertyName={
          queryPropertyId !== "all"
            ? properties.find(
                (p: any) => String(p.id) === String(queryPropertyId),
              )?.name
            : undefined
        }
        availableColumns={studioColumns}
        allRows={studioRows}
        kpis={[
          {
            label: "Total Ratings",
            labelAr: "إجمالي التقييمات",
            value: stats.totalRatings,
          },
          {
            label: "Satisfaction Rate",
            labelAr: "نسبة الرضا العامة",
            value: `${stats.satisfactionRate}%`,
          },
          {
            label: "Average Score",
            labelAr: "متوسط التقييم",
            value: `${stats.averageScore} / 5`,
          },
          {
            label: "Written Comments",
            labelAr: "عدد الملاحظات المكتوبة",
            value: stats.commentsCount,
          },
        ]}
        initialLanguage={ar ? "ar" : "en"}
      />
    </div>
  );
}
