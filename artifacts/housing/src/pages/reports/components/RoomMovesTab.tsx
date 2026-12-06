import { useState, useEffect } from "react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { loadStyledXlsx, writeSunriseWorkbook } from "@/lib/xlsx-brand";
import { ReportPrintStudioModal } from "./ReportPrintStudioModal";
import type { ReportColumnConfig } from "./PrintableReportDocument";
import {
  ArrowLeftRight,
  Clock,
  RefreshCw,
  ShieldCheck,
  User,
  Wrench,
  TrendingUp,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DebouncedSearchInput } from "@/components/ui/debounced-search-input";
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
import { getExportFileName } from "@/lib/date-utils";
import { DataPagination } from "@/components/DataPagination";
import {
  getProfileDisplayName,
  getProfileDisplayJobTitle,
  getProfileDisplayDepartment,
} from "@workspace/report-rows/profile-display-utils";

interface RoomMovesTabProps {
  ar: boolean;
  activePropertyId?: number | string | null;
  properties?: any[];
  buildings?: any[];
  onRegisterExport?: (actions: {
    exportExcel?: () => void;
    exportPDF?: () => void;
  }) => void;
}

export function RoomMovesTab({
  ar,
  activePropertyId,
  properties = [],
  buildings = [],
  onRegisterExport,
}: RoomMovesTabProps) {
  const [selectedProp, setSelectedProp] = useState<string>(
    activePropertyId && activePropertyId !== "all"
      ? String(activePropertyId)
      : "all",
  );
  const [selectedBuilding, setSelectedBuilding] = useState<string>("all");
  const [selectedReason, setSelectedReason] = useState<string>("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);
  const [isStudioOpen, setIsStudioOpen] = useState(false);
  const [studioRows, setStudioRows] = useState<Record<string, any>[]>([]);

  const studioColumns: ReportColumnConfig[] = [
    { key: "newRoom", header: "New Room", headerAr: "الغرفة الجديدة" },
    { key: "resident", header: "Resident Name", headerAr: "الموظف" },
    { key: "oldRoom", header: "Old Room", headerAr: "الغرفة السابقة" },
    { key: "reason", header: "Reason", headerAr: "سبب النقل" },
    { key: "user", header: "User", headerAr: "بواسطة" },
    {
      key: "datetime",
      header: "Date & Time",
      headerAr: "تاريخ ووقت النقل",
      type: "date",
    },
  ];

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
      "room-moves-report",
      queryPropertyId,
      selectedBuilding,
      selectedReason,
      fromDate,
      toDate,
      searchQuery,
      currentPage,
      pageSize,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (queryPropertyId && queryPropertyId !== "all")
        params.append("propertyId", queryPropertyId);
      if (selectedBuilding && selectedBuilding !== "all")
        params.append("building", selectedBuilding);
      if (selectedReason && selectedReason !== "all")
        params.append("reasonCode", selectedReason);
      if (fromDate) params.append("fromDate", fromDate);
      if (toDate) params.append("toDate", toDate);
      if (searchQuery.trim()) params.append("search", searchQuery.trim());
      params.append("page", String(currentPage));
      params.append("limit", String(pageSize));

      const res = await fetch(`/api/reports/room-moves?${params.toString()}`);
      if (!res.ok) {
        throw new Error("Failed to fetch room moves report");
      }
      return res.json();
    },
  });

  const stats = responseData?.stats || {
    totalMoves: 0,
    todayMoves: 0,
    reasonsBreakdown: {},
    usersBreakdown: {},
  };

  const movesList: any[] = responseData?.moves || [];

  // Resolve the snapshot name/department/job through the shared bilingual
  // helpers so Arabic mode shows Arabic even for moves recorded before the
  // employee had Arabic fields, and so department/job titles are
  // dictionary-translated — consistent with the rest of the reports.
  const moveName = (r: any) => {
    const dn = getProfileDisplayName(
      { nameAr: r.residentName, fullName: r.residentNameEn || r.residentName },
      ar,
    );
    return dn && dn !== "—" ? dn : r.residentName || r.residentNameEn || "-";
  };
  const moveDept = (r: any) =>
    getProfileDisplayDepartment({ department: r.department }, ar) || "-";
  const moveJob = (r: any) =>
    getProfileDisplayJobTitle({ jobTitle: r.jobTitle }, ar) || "-";

  // Fetch the full (unpaged) set on demand for exports, so routine paging does
  // not download the entire move history on every request.
  const fetchAllRows = async (): Promise<any[]> => {
    const params = new URLSearchParams();
    if (queryPropertyId && queryPropertyId !== "all")
      params.append("propertyId", queryPropertyId);
    if (selectedBuilding && selectedBuilding !== "all")
      params.append("building", selectedBuilding);
    if (selectedReason && selectedReason !== "all")
      params.append("reasonCode", selectedReason);
    if (fromDate) params.append("fromDate", fromDate);
    if (toDate) params.append("toDate", toDate);
    if (searchQuery.trim()) params.append("search", searchQuery.trim());
    params.append("all", "1");
    try {
      const res = await fetch(`/api/reports/room-moves?${params.toString()}`);
      if (!res.ok) throw new Error("fetch failed");
      const json = await res.json();
      return json.allMoves || json.moves || [];
    } catch {
      return movesList;
    }
  };

  const handleExportExcel = async () => {
    const rowsToExport = await fetchAllRows();
    const excelRows = rowsToExport.map((r: any, idx: number) => ({
      "#": idx + 1,
      [ar ? "السكن / الفندق" : "Property"]: r.propertyName || "-",
      [ar ? "اسم الموظف" : "Resident Name"]: moveName(r),
      [ar ? "الاسم بالإنجليزية" : "Name (EN)"]: r.residentNameEn || "-",
      [ar ? "كود الموظف" : "Staff ID"]: r.employeeId || "-",
      [ar ? "القسم" : "Department"]: moveDept(r),
      [ar ? "الوظيفة" : "Job Title"]: moveJob(r),
      [ar ? "الغرفة السابقة" : "Old Room"]: r.oldRoomNumber || "-",
      [ar ? "سرير قديم" : "Old Bed"]: r.oldBedNumber
        ? `#${r.oldBedNumber}`
        : "-",
      [ar ? "المبنى القديم" : "Old Building"]: r.oldBuildingName || "-",
      [ar ? "فئة الغرفة القديمة" : "Old Room Type"]: r.oldRoomType || "-",
      [ar ? "الغرفة الجديدة" : "New Room"]: r.newRoomNumber || "-",
      [ar ? "سرير جديد" : "New Bed"]: r.newBedNumber
        ? `#${r.newBedNumber}`
        : "-",
      [ar ? "المبنى الجديد" : "New Building"]: r.newBuildingName || "-",
      [ar ? "فئة الغرفة الجديدة" : "New Room Type"]: r.newRoomType || "-",
      [ar ? "كود السبب" : "Reason Code"]: r.reasonCode || "-",
      [ar ? "سبب النقل" : "Move Reason"]: r.moveReason || "-",
      [ar ? "منفذ الحركة (User)" : "Action By"]: r.actionByUsername || "-",
      [ar ? "تاريخ وتوقيت النقل" : "Date & Time"]: formatDateTimeCell(
        r.createdAt,
      ),
    }));

    const XLSX = await loadStyledXlsx();
    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Room Moves Report");

    const propName =
      properties.find((p) => String(p.id) === String(queryPropertyId))?.name ||
      "All_Properties";
    await writeSunriseWorkbook(
      wb,
      getExportFileName(`Room_Moves_Report_${propName}`, "xlsx"),
      { rtl: ar },
    );
  };

  function formatDateTimeCell(dt: string | Date | null | undefined): string {
    if (!dt) return "-";
    const d = new Date(dt);
    if (isNaN(d.getTime())) return "-";
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    const hours = String(d.getHours()).padStart(2, "0");
    const minutes = String(d.getMinutes()).padStart(2, "0");
    return `${day}/${month}/${year} ${hours}:${minutes}`;
  }

  const handlePrintReport = async () => {
    const allRows = await fetchAllRows();
    const rows = allRows.map((r: any, idx: number) => ({
      newRoom: r.newRoomNumber
        ? `Rm ${r.newRoomNumber}${r.newBedNumber ? ` (B#${r.newBedNumber})` : ""}`
        : "-",
      resident: moveName(r),
      oldRoom: r.oldRoomNumber
        ? `Rm ${r.oldRoomNumber}${r.oldBedNumber ? ` (B#${r.oldBedNumber})` : ""}`
        : "-",
      reason: r.moveReason || r.reasonCode || "-",
      user: r.actionByUsername || "System",
      datetime: formatDateTimeCell(r.createdAt),
    }));

    if (!rows.length) {
      toast.warning(
        ar ? "لا توجد بيانات متاحة للطباعة" : "No data available to print",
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
  }, [onRegisterExport, queryPropertyId, ar]);

  const resetFilters = () => {
    setSelectedProp("all");
    setSelectedBuilding("all");
    setSelectedReason("all");
    setFromDate("");
    setToDate("");
    setSearchQuery("");
    setCurrentPage(1);
  };

  const getReasonBadge = (code: string, text: string) => {
    const c = (code || "").toUpperCase();
    if (c === "MAINTENANCE") {
      return (
        <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 text-[11px] gap-1 font-medium">
          <Wrench className="w-3 h-3" />
          <span>{ar ? "صيانة وعطل" : "Maintenance"}</span>
        </Badge>
      );
    }
    if (c === "UPGRADE") {
      return (
        <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[11px] gap-1 font-medium">
          <TrendingUp className="w-3 h-3" />
          <span>{ar ? "ترقية فئة" : "Upgrade"}</span>
        </Badge>
      );
    }
    if (c === "SHIFT_CHANGE") {
      return (
        <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30 text-[11px] gap-1 font-medium">
          <Clock className="w-3 h-3" />
          <span>{ar ? "تغيير وردية" : "Shift Change"}</span>
        </Badge>
      );
    }
    if (c === "REQUEST") {
      return (
        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[11px] gap-1 font-medium">
          <span>{ar ? "طلب شخصي" : "Personal Request"}</span>
        </Badge>
      );
    }
    return (
      <Badge variant="outline" className="text-[11px] font-medium bg-muted/30">
        {ar ? "نقل إداري" : "Administrative"}
      </Badge>
    );
  };

  return (
    <div className="space-y-6">
      {/* ── TOP KPI SUMMARY CARDS ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Total Moves */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "إجمالي حركات النقل" : "Total Room Moves"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-foreground">
              {stats.totalMoves}
            </div>
            <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" />
              <span>
                {ar
                  ? "سجل تدقيق كامل للغرف والأسرة"
                  : "Full audit log of room transitions"}
              </span>
            </p>
          </div>
        </div>

        {/* KPI 2: Today's Moves */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "حركات اليوم" : "Today's Moves"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-emerald-600 dark:text-emerald-400">
              {stats.todayMoves}
            </div>
            <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
              <span>
                {ar
                  ? "تحركات مسجلة خلال تاريخ اليوم"
                  : "Room moves registered today"}
              </span>
            </p>
          </div>
        </div>

        {/* KPI 3: Maintenance Moves */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "نقل بسبب الصيانة والأعطال" : "Maintenance Moves"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Wrench className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-foreground">
              {stats.reasonsBreakdown?.MAINTENANCE || 0}
            </div>
            <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
              <span>
                {ar
                  ? "غرف تم إخلاؤها للصيانة العاجلة"
                  : "Rooms vacated for urgent repair"}
              </span>
            </p>
          </div>
        </div>

        {/* KPI 4: Upgrade / Reallocation */}
        <div className="rounded-2xl border bg-card p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {ar ? "ترقيات الفئات والدرجات" : "Upgrade & Reallocations"}
            </span>
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-3xl font-black tracking-tight text-foreground">
              {(stats.reasonsBreakdown?.UPGRADE || 0) +
                (stats.reasonsBreakdown?.SHIFT_CHANGE || 0)}
            </div>
            <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5">
              <span>
                {ar
                  ? "ترقية درجات وتوافق ورديات"
                  : "Job upgrades & shift changes"}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* ── FILTER TOOLBAR ── */}
      <div className="rounded-2xl border bg-card p-4 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 flex-1">
            {/* Property Filter */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {ar ? "السكن / الفندق" : "Property"}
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

            {/* Building Filter */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {ar ? "المبنى" : "Building"}
              </Label>
              <Select
                value={selectedBuilding}
                onValueChange={(val) => {
                  setSelectedBuilding(val);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="text-xs h-9">
                  <SelectValue
                    placeholder={ar ? "كافة المباني" : "All Buildings"}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {ar ? "كافة المباني" : "All Buildings"}
                  </SelectItem>
                  {buildings.map((b) => (
                    <SelectItem key={b.id} value={b.name}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Reason Code Filter */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                {ar ? "سبب النقل" : "Move Reason"}
              </Label>
              <Select
                value={selectedReason}
                onValueChange={(val) => {
                  setSelectedReason(val);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="text-xs h-9">
                  <SelectValue
                    placeholder={ar ? "كافة الأسباب" : "All Reasons"}
                  />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {ar ? "كافة الأسباب" : "All Reasons"}
                  </SelectItem>
                  <SelectItem value="MAINTENANCE">
                    {ar ? "صيانة وعطل (Maintenance)" : "Maintenance"}
                  </SelectItem>
                  <SelectItem value="UPGRADE">
                    {ar ? "ترقية فئة السكن (Upgrade)" : "Upgrade"}
                  </SelectItem>
                  <SelectItem value="SHIFT_CHANGE">
                    {ar ? "تغيير وردية (Shift Change)" : "Shift Change"}
                  </SelectItem>
                  <SelectItem value="REQUEST">
                    {ar ? "طلب شخصي (Request)" : "Personal Request"}
                  </SelectItem>
                  <SelectItem value="ADMINISTRATIVE">
                    {ar ? "إداري وتسكين عام" : "Administrative"}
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

        {/* Search */}
        <DebouncedSearchInput
          value={searchQuery}
          onDebouncedChange={(v) => {
            setSearchQuery(v);
            setCurrentPage(1);
          }}
          delay={300}
          placeholder={
            ar
              ? "ابحث برقم الغرفة (قديمة أو جديدة)، اسم الموظف، كود الموظف، أو اسم المشرف المنفذ..."
              : "Search by room number, resident name, staff ID, or supervisor username..."
          }
          inputClassName="text-xs h-9"
        />
      </div>

      {/* ── ROOM MOVES TABLE (PMS HOSPITALITY FORMAT) ── */}
      <div className="rounded-2xl border bg-card shadow-xs overflow-hidden">
        <div className="p-4 border-b bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-primary" />
              <span>
                {ar
                  ? "كشف سجل حركات نقل الغرف (Room Moves Log)"
                  : "Room Moves & Transfers Hotek Manifest"}
              </span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {ar
                ? "كشف تشغيلي يوثق بدقة كافة الانتقالات وتغييرات الغرف والأسرة وأسبابها والمشرف المنفذ."
                : "Official Hotek operational log documenting room & bed transfers with reason codes and audit trail."}
            </p>
          </div>
          <span className="text-xs font-mono font-medium text-muted-foreground">
            {stats.totalMoves} {ar ? "حركة نقل مسجلة" : "moves recorded"}
          </span>
        </div>

        {movesList.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground text-xs space-y-2">
            <ArrowLeftRight className="w-8 h-8 mx-auto opacity-30" />
            <p>
              {ar
                ? "لا توجد حركات نقل مسجلة مطابقة لمعايير البحث."
                : "No room moves found matching current criteria."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 text-xs">
                  <TableHead className="w-12 text-center font-bold">
                    #
                  </TableHead>
                  <TableHead className="w-44 font-bold">
                    {ar ? "الغرفة الجديدة (To)" : "New Room"}
                  </TableHead>
                  <TableHead className="w-56 font-bold">
                    {ar ? "الموظف والمقيم" : "Resident / Staff"}
                  </TableHead>
                  <TableHead className="w-44 font-bold">
                    {ar ? "الغرفة السابقة (From)" : "Old Room"}
                  </TableHead>
                  <TableHead className="font-bold">
                    {ar ? "سبب النقل (Reason Code)" : "Move Reason"}
                  </TableHead>
                  <TableHead className="w-36 font-bold">
                    {ar ? "المنفذ (User)" : "Action By"}
                  </TableHead>
                  <TableHead className="w-36 text-end font-bold">
                    {ar ? "التاريخ والوقت" : "Date & Time"}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movesList.map((m: any, idx: number) => {
                  return (
                    <TableRow
                      key={m.id || idx}
                      className="hover:bg-muted/30 text-xs"
                    >
                      {/* # Number */}
                      <TableCell className="text-center font-mono text-xs text-muted-foreground">
                        {(currentPage - 1) * pageSize + idx + 1}
                      </TableCell>

                      {/* New Room */}
                      <TableCell>
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 font-bold text-foreground">
                            <span className="text-sm font-mono text-primary font-black">
                              {m.newRoomNumber}
                            </span>
                            {m.newBedNumber && (
                              <Badge
                                variant="outline"
                                className="px-1.5 py-0 text-[10px] bg-primary/5 text-primary border-primary/30"
                              >
                                {ar
                                  ? `سرير ${m.newBedNumber}`
                                  : `Bed ${m.newBedNumber}`}
                              </Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {m.newBuildingName || m.propertyName || "-"}
                            {m.newRoomType && ` • ${m.newRoomType}`}
                          </div>
                        </div>
                      </TableCell>

                      {/* Resident Info */}
                      <TableCell>
                        <div className="space-y-0.5">
                          <div className="font-bold text-foreground truncate">
                            {moveName(m)}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 truncate">
                            {m.employeeId && (
                              <span className="font-mono text-[10px] px-1 py-0.2 rounded bg-muted">
                                {m.employeeId}
                              </span>
                            )}
                            <span>
                              {m.department ? moveDept(m) : moveJob(m)}
                            </span>
                          </div>
                        </div>
                      </TableCell>

                      {/* Old Room */}
                      <TableCell>
                        <div className="space-y-0.5 opacity-90">
                          <div className="flex items-center gap-1.5 font-semibold text-muted-foreground">
                            <span className="text-xs font-mono line-through text-rose-600 dark:text-rose-400">
                              {m.oldRoomNumber}
                            </span>
                            {m.oldBedNumber && (
                              <Badge
                                variant="outline"
                                className="px-1 py-0 text-[9px] bg-muted text-muted-foreground"
                              >
                                {ar
                                  ? `سرير ${m.oldBedNumber}`
                                  : `Bed ${m.oldBedNumber}`}
                              </Badge>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate">
                            {m.oldBuildingName || "-"}
                            {m.oldRoomType && ` • ${m.oldRoomType}`}
                          </div>
                        </div>
                      </TableCell>

                      {/* Move Reason */}
                      <TableCell>
                        <div className="space-y-1">
                          <div>
                            {getReasonBadge(m.reasonCode, m.moveReason)}
                          </div>
                          {m.moveReason && (
                            <p className="text-[11px] text-muted-foreground leading-snug truncate max-w-xs">
                              {m.moveReason}
                            </p>
                          )}
                        </div>
                      </TableCell>

                      {/* Action By User */}
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <div className="w-6 h-6 rounded-full bg-muted flex items-center justify-center shrink-0">
                            <User className="w-3 h-3 text-muted-foreground" />
                          </div>
                          <span className="font-mono text-xs text-foreground font-medium truncate">
                            {m.actionByUsername || "System"}
                          </span>
                        </div>
                      </TableCell>

                      {/* Date & Time */}
                      <TableCell className="text-end font-mono text-xs text-muted-foreground whitespace-nowrap">
                        {formatDateTimeCell(m.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        {/* Footer info matching reference image */}
        <div className="p-3 border-t bg-muted/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="font-mono">
              Filter: {fromDate || "All"} to {toDate || "All"}
            </span>
            <span>•</span>
            <span>Reason: {selectedReason}</span>
            <span>•</span>
            <span className="font-mono">Report: room_move</span>
          </div>

          <DataPagination
            total={stats.totalMoves}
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
        title="Room Moves & Transfers Report"
        titleAr="كشف حركات نقل وتغيير الغرف"
        subtitle={
          ar
            ? "سجل تدقيق وإدارة انتقالات الموظفين بين الغرف والأسرة"
            : "Hotek Room & Bed Movement Audit Trail"
        }
        propertyName={
          queryPropertyId !== "all"
            ? properties.find((p) => String(p.id) === String(queryPropertyId))
                ?.displayName ||
              properties.find((p) => String(p.id) === String(queryPropertyId))
                ?.name
            : undefined
        }
        availableColumns={studioColumns}
        allRows={studioRows}
        kpis={[
          {
            label: "Total Moves",
            labelAr: "إجمالي حركات النقل",
            value: stats.totalMoves,
          },
          {
            label: "Today's Moves",
            labelAr: "حركات اليوم",
            value: stats.todayMoves,
          },
          {
            label: "Maintenance",
            labelAr: "بسبب الصيانة",
            value: stats.reasonsBreakdown?.MAINTENANCE || 0,
          },
          {
            label: "Upgrades",
            labelAr: "بسبب الترقية",
            value: stats.reasonsBreakdown?.UPGRADE || 0,
          },
        ]}
        filtersSummary={{
          ...(fromDate ? { [ar ? "من تاريخ" : "From"]: fromDate } : {}),
          ...(toDate ? { [ar ? "إلى تاريخ" : "To"]: toDate } : {}),
          ...(selectedReason !== "all"
            ? { [ar ? "السبب" : "Reason"]: selectedReason }
            : {}),
        }}
        initialLanguage={ar ? "ar" : "en"}
      />
    </div>
  );
}
