/**
 * HR · Attendance.
 *
 * One day at a time, the whole staff on one screen, because that is how a
 * supervisor actually marks it: pick the date, set each person, save once. A
 * saved day is an upsert, so correcting an entry never creates a second row.
 */
import { pageName } from "@/config/page-names";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { CalendarCheck, Download, Save, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { getApiBaseUrl } from "@/lib/api-origin";
import { apiErrorMessage } from "@/lib/api-error";
import {
  ATTENDANCE_STATUS,
  apiGet,
  apiSend,
  useActivePropertyId,
} from "./shared";

type Row = {
  employeeId: number;
  code: string;
  fullNameAr: string;
  jobTitleAr: string;
  departmentNameAr: string | null;
  employeeStatus: string;
  attendanceId: number | null;
  status: string | null;
  checkIn: string | null;
  checkOut: string | null;
  lateMinutes: number | null;
  overtimeMinutes: number | null;
  notes: string | null;
};

type Draft = Record<
  number,
  { status: string; checkIn: string; checkOut: string }
>;

export default function HrAttendancePage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const queryClient = useQueryClient();
  const { can } = usePermission();

  const [workDate, setWorkDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [draft, setDraft] = useState<Draft>({});

  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const [importPlan, setImportPlan] = useState<any>(null);

  const base = getApiBaseUrl();
  const withPropertyParam = (path: string) =>
    propertyId
      ? `${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`
      : path;

  const download = async (path: string, filename: string) => {
    const response = await fetch(`${base}${withPropertyParam(path)}`, {
      credentials: "include",
    });
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const runImport = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiSend<{ success: boolean; data: any }>(
        "/api/hr/attendance/import",
        "POST",
        { csv: importCsv, dryRun },
        propertyId,
      ),
    onSuccess: (result: any, dryRun: boolean) => {
      const plan = result?.data ?? null;
      setImportPlan({ ...(plan ?? {}), dryRun });
      if (!dryRun) {
        toast.success(
          ar
            ? `تم الاستيراد: ${plan?.toCreate ?? 0} جديد، ${plan?.toUpdate ?? 0} تحديث`
            : `Imported: ${plan?.toCreate ?? 0} new, ${plan?.toUpdate ?? 0} updated`,
        );
        setImportOpen(false);
        setImportCsv("");
        setImportFileName("");
        setImportPlan(null);
        queryClient.invalidateQueries({ queryKey: ["hr", "attendance"] });
      }
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الاستيراد" : "Import failed")),
  });

  const attendanceQuery = useQuery({
    queryKey: ["hr", "attendance", propertyId, workDate],
    queryFn: () =>
      apiGet<{ success: boolean; data: { workDate: string; rows: Row[] } }>(
        `/api/hr/attendance?date=${workDate}`,
        propertyId,
      ),
    enabled: Boolean(propertyId),
  });

  // The answer is not always shaped the way the success case is: a property
  // with no attendance module, or a body without `data`, made this line throw
  // and took the whole screen to the React error page. Read it defensively.
  const rows = attendanceQuery.data?.data?.rows ?? [];

  useEffect(() => {
    const next: Draft = {};
    for (const row of rows) {
      next[row.employeeId] = {
        status:
          row.status ??
          (row.employeeStatus === "on_leave" ? "leave" : "present"),
        checkIn: row.checkIn ?? "",
        checkOut: row.checkOut ?? "",
      };
    }
    setDraft(next);
  }, [attendanceQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/hr/attendance",
        "POST",
        {
          workDate,
          rows: Object.entries(draft).map(([employeeId, value]) => ({
            employeeId: Number(employeeId),
            ...value,
          })),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل الحضور" : "Attendance saved");
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const update = (employeeId: number, patch: Partial<Draft[number]>) =>
    setDraft((current) => ({
      ...current,
      [employeeId]: { ...current[employeeId], ...patch },
    }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={pageName("attendance", ar)}
        subtitle={
          ar
            ? "سجّل حضور اليوم لكل المشتركين مرة واحدة."
            : "Mark every member for one day, then save once."
        }
        actions={
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="w-40"
            />
            {can("hr", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const month = workDate.slice(0, 7);
                  download(
                    `/api/hr/attendance/export.csv?from=${month}-01&to=${workDate}`,
                    `hr-attendance-${month}.csv`,
                  );
                }}
              >
                <Download className="me-2 h-4 w-4" />
                {ar ? "تصدير الشهر" : "Export month"}
              </Button>
            )}
            {can("hr", "edit") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setImportPlan(null);
                  setImportOpen(true);
                }}
              >
                <Upload className="me-2 h-4 w-4" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("hr", "edit") && (
              <Button
                size="sm"
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending || rows.length === 0}
              >
                <Save className="me-2 h-4 w-4" />
                {ar ? "حفظ اليوم" : "Save day"}
              </Button>
            )}
          </div>
        }
      />

      {attendanceQuery.isError && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          {ar ? "تعذّر تحميل كشف الحضور: " : "Could not load attendance: "}
          {apiErrorMessage(attendanceQuery.error) ||
            (ar ? "أعد المحاولة" : "try again")}
        </div>
      )}

      <TableShell
        loading={attendanceQuery.isLoading}
        isEmpty={rows.length === 0}
        empty={
          <EmptyState
            title={ar ? "لا يوجد مشتركون نشطون" : "No active members"}
            description={
              ar
                ? "أضف المشتركين أولاً ليظهروا في كشف الحضور."
                : "Add members first and they will appear here."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-40">
                {ar ? "الإدارة" : "Department"}
              </th>
              <th className="p-3 text-start w-32">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "حضور" : "Check in"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "انصراف" : "Check out"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.employeeId}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">
                  <Link
                    href={`/${propertySlug || "all"}/hr/employees/${row.employeeId}`}
                    className="text-primary hover:underline"
                  >
                    {row.code}
                  </Link>
                </td>
                {/* The employee this attendance line belongs to, one click
                    away; the department links to the departments screen. */}
                <td className="p-3 font-medium">
                  <Link
                    href={`/${propertySlug || "all"}/hr/employees/${row.employeeId}`}
                    className="hover:underline"
                  >
                    {row.fullNameAr}
                  </Link>
                  {row.jobTitleAr && (
                    <div className="text-[11px] text-muted-foreground">
                      {row.jobTitleAr}
                    </div>
                  )}
                </td>
                <td className="p-3 text-sm">
                  {row.departmentNameAr ? (
                    <Link
                      href={`/${propertySlug || "all"}/hr/departments`}
                      className="text-primary hover:underline"
                    >
                      {row.departmentNameAr}
                    </Link>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="p-3">
                  <select
                    value={draft[row.employeeId]?.status ?? "present"}
                    onChange={(e) =>
                      update(row.employeeId, { status: e.target.value })
                    }
                    className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                  >
                    {Object.entries(ATTENDANCE_STATUS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {ar ? label.ar : label.en}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-3">
                  <Input
                    type="time"
                    value={draft[row.employeeId]?.checkIn ?? ""}
                    onChange={(e) =>
                      update(row.employeeId, { checkIn: e.target.value })
                    }
                    className="h-8 w-28"
                  />
                </td>
                <td className="p-3">
                  <Input
                    type="time"
                    value={draft[row.employeeId]?.checkOut ?? ""}
                    onChange={(e) =>
                      update(row.employeeId, { checkOut: e.target.value })
                    }
                    className="h-8 w-28"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد الحضور" : "Import attendance"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "نزّل القالب، املأه، ثم ارفعه. المعاينة تعرض كل صف فيه مشكلة قبل أي حفظ."
                : "Download the template, fill it in, then upload it. The preview lists every bad row before anything is written."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/hr/attendance/template.csv",
                    "hr-attendance-template.csv",
                  )
                }
              >
                <Download className="me-2 h-4 w-4" />
                {ar ? "تنزيل القالب" : "Download template"}
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-[12.5px]">
                <Upload className="h-4 w-4" />
                {importFileName || (ar ? "اختر ملف CSV" : "Choose a CSV file")}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setImportFileName(file.name);
                    setImportCsv(await file.text());
                    setImportPlan(null);
                  }}
                />
              </label>
            </div>

            {importPlan && (
              <div className="rounded-md border border-border p-3 text-[12.5px]">
                <div className="flex flex-wrap gap-4">
                  <span>
                    {ar ? "صفوف الملف" : "Rows"}: <b>{importPlan.total}</b>
                  </span>
                  <span>
                    {ar ? "جديد" : "New"}: <b>{importPlan.toCreate}</b>
                  </span>
                  <span>
                    {ar ? "تحديث" : "Update"}: <b>{importPlan.toUpdate}</b>
                  </span>
                  <span>
                    {ar ? "أخطاء" : "Errors"}:{" "}
                    <b>{importPlan.issues?.length ?? 0}</b>
                  </span>
                </div>
                {(importPlan.issues?.length ?? 0) > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto">
                    <table className="w-full text-[12px]">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="w-12 p-1 text-start">
                            {ar ? "سطر" : "Line"}
                          </th>
                          <th className="w-32 p-1 text-start">
                            {ar ? "العمود" : "Column"}
                          </th>
                          <th className="p-1 text-start">
                            {ar ? "السبب" : "Reason"}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {importPlan.issues.map((row: any, index: number) => (
                          <tr key={index} className="border-t border-border">
                            <td className="p-1 tabular-nums">{row.line}</td>
                            <td className="p-1">{row.column}</td>
                            <td className="p-1">
                              {ar ? row.messageAr : row.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setImportOpen(false)}>
              {ar ? "إغلاق" : "Close"}
            </Button>
            <Button
              variant="outline"
              onClick={() => runImport.mutate(true)}
              disabled={!importCsv || runImport.isPending}
            >
              {ar ? "معاينة" : "Preview"}
            </Button>
            <Button
              onClick={() => runImport.mutate(false)}
              disabled={
                !importCsv ||
                runImport.isPending ||
                !importPlan ||
                importPlan.dryRun === false ||
                (importPlan?.issues?.length ?? 0) > 0
              }
            >
              {ar ? "تنفيذ الاستيراد" : "Commit import"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
