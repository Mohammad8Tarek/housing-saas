/**
 * Sports · Activities.
 *
 * What the club runs: the class, its coach, its venue, its prices for a member
 * and for a walk-in, how many weekly slots it has and how many people are
 * booked. A row opens the activity page, where the slots, the roster and the
 * attendance live.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "wouter";
import {
  CalendarClock,
  Download,
  Dumbbell,
  Plus,
  RefreshCw,
  Search,
  Upload,
  Users,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import { getApiBaseUrl } from "@/lib/api-origin";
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
import { DataPagination } from "@/components/DataPagination";
import { useDebounce } from "@/hooks/use-debounce";
import { usePager } from "@/hooks/use-pager";
import { PageHeader } from "@/components/ui/page-header";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import {
import { showApiError } from "@/lib/api-error";
  ACTIVITY_STATUS_LABELS,
  CATEGORIES,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type SportActivity,
} from "./shared";

const emptyForm = {
  code: "",
  nameAr: "",
  nameEn: "",
  descriptionAr: "",
  descriptionEn: "",
  category: "fitness",
  coachName: "",
  venue: "",
  capacity: "20",
  durationMinutes: "60",
  memberPrice: "0",
  nonMemberPrice: "0",
  includedInTiers: false,
  status: "running",
  isActive: true,
};

export default function SportsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([debouncedSearch]);
  const [open, setOpen] = useState(false);
  // null = new activity, an id = correcting that activity.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...emptyForm });

  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const [importPlan, setImportPlan] = useState<any>(null);

  const base = getApiBaseUrl();
  const withProperty = (path: string) =>
    propertyId
      ? `${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`
      : path;

  const download = async (path: string, filename: string) => {
    const response = await fetch(`${base}${withProperty(path)}`, {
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
        "/api/sports/activities/import",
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
        queryClient.invalidateQueries({ queryKey: ["/api/sports"] });
      }
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل الاستيراد" : "Import failed")),
  });

  const activities = useQuery({
    queryKey: [
      "/api/sports/activities",
      propertyId,
      "list",
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: SportActivity[];
        pagination?: { total: number };
      }>(
        `/api/sports/activities?page=${page}&limit=${pageSize}&search=${encodeURIComponent(debouncedSearch)}`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
    retry: false,
  });

  const summary = useQuery({
    queryKey: ["/api/sports/summary", propertyId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          activities: { running: number; total: number };
          sessions: { total: number };
          enrollments: { active: number; collected: number; booked: number };
          attendance: { todayMarked: number; todayPresent: number };
        };
      }>("/api/sports/summary", propertyId),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const create = useMutation({
    mutationFn: () =>
      apiSend(
        editingId
          ? `/api/sports/activities/${editingId}`
          : "/api/sports/activities",
        editingId ? "PATCH" : "POST",
        {
          ...form,
          capacity: Number(form.capacity || 0),
          durationMinutes: Number(form.durationMinutes || 60),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(
        editingId
          ? ar
            ? "تم تحديث النشاط"
            : "Activity updated"
          : ar
            ? "تم إنشاء النشاط"
            : "Activity created",
      );
      setOpen(false);
      setEditingId(null);
      setForm({ ...emptyForm });
      queryClient.invalidateQueries({ queryKey: ["/api/sports"] });
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل الحفظ" : "Failed to save")),
  });

  const rows = activities.data?.data ?? [];
  const total = activities.data?.pagination?.total ?? rows.length;
  const s = summary.data?.data;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "النادي والعضويات" : "Club & Memberships"}
        title={pageName("sports", ar)}
        subtitle={
          ar
            ? "الحصص والتدريب: النشاط، المدرب، الملعب، سعر العضو والزائر، والمواعيد الأسبوعية."
            : "Classes and coaching: the activity, its coach, venue, member and walk-in prices, and the weekly slots."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                queryClient.invalidateQueries({ queryKey: ["/api/sports"] })
              }
            >
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("sports", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/sports/activities/export.csv",
                    `sports-activities-${new Date().toISOString().slice(0, 10)}.csv`,
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("sports", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="h-4 w-4 me-2" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("sports", "create") && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "نشاط جديد" : "New activity"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label={ar ? "أنشطة سارية" : "Running activities"}
          value={String(s?.activities.running ?? 0)}
          icon={Dumbbell}
          tone="gold"
          hint={
            ar
              ? `من ${s?.activities.total ?? 0}`
              : `of ${s?.activities.total ?? 0}`
          }
        />
        <KpiCard
          label={ar ? "مواعيد أسبوعية" : "Weekly slots"}
          value={String(s?.sessions.total ?? 0)}
          icon={CalendarClock}
        />
        <KpiCard
          label={ar ? "مسجلون" : "Enrolled"}
          value={String(s?.enrollments.active ?? 0)}
          icon={Users}
          hint={
            ar
              ? `محصّل ${money(s?.enrollments.collected ?? 0)} من ${money(s?.enrollments.booked ?? 0)}`
              : `${money(s?.enrollments.collected ?? 0)} of ${money(s?.enrollments.booked ?? 0)} collected`
          }
        />
        <KpiCard
          label={ar ? "حضور اليوم" : "Present today"}
          value={`${s?.attendance.todayPresent ?? 0}/${s?.attendance.todayMarked ?? 0}`}
          icon={CalendarClock}
        />
      </div>

      <TableShell
        toolbar={
          <>
            <div className="relative">
              <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  ar ? "ابحث بالاسم أو المدرب" : "Search name or coach"
                }
                className="ps-9 w-64"
              />
            </div>
            <span className="ms-auto text-xs text-muted-foreground">
              {total} {ar ? "نشاط" : "activities"}
            </span>
          </>
        }
        loading={activities.isLoading}
        isEmpty={rows.length === 0}
        footer={
          <DataPagination
            total={total}
            pageSize={pageSize}
            currentPage={page}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        }
        skeletonRows={5}
        empty={
          <EmptyState
            title={ar ? "لا توجد أنشطة بعد" : "No activities yet"}
            description={
              ar
                ? "أضف أول نشاط بسعره ومواعيده، ثم سجّل الأعضاء والزوار عليه."
                : "Add the first activity with its prices and slots, then enrol members and walk-ins."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "النشاط" : "Activity"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "التصنيف" : "Category"}
              </th>
              <th className="p-3 text-start w-32">{ar ? "المدرب" : "Coach"}</th>
              <th className="p-3 text-start w-28">{ar ? "الملعب" : "Venue"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "سعر العضو" : "Member"}
              </th>
              <th className="p-3 text-start w-24">
                {ar ? "سعر الزائر" : "Guest"}
              </th>
              <th className="p-3 text-start w-24">
                {ar ? "مسجلون" : "Enrolled"}
              </th>
              <th className="p-3 text-start w-24">{ar ? "مواعيد" : "Slots"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "الحالة" : "Status"}
              </th>
              {can("sports", "edit") && (
                <th className="p-3 text-start w-20">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr
                key={a.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">
                  <Link
                    href={`/${propertySlug || "all"}/sports/${a.id}`}
                    className="text-primary hover:underline"
                  >
                    {a.code}
                  </Link>
                </td>
                <td className="p-3">
                  <div className="font-medium">
                    {ar ? a.nameAr || a.nameEn : a.nameEn || a.nameAr}
                    {a.capacity > 0 && (
                      <span className="ms-2 text-xs text-muted-foreground">
                        / {a.capacity}
                      </span>
                    )}
                  </div>
                  {(ar ? a.nameEn : a.nameAr) && (
                    <div className="text-[11px] text-muted-foreground">
                      {ar ? a.nameEn : a.nameAr}
                    </div>
                  )}
                </td>
                <td className="p-3">
                  {
                    (CATEGORIES[a.category] ?? CATEGORIES.other)[
                      ar ? "ar" : "en"
                    ]
                  }
                </td>
                <td className="p-3">{a.coachName || "—"}</td>
                <td className="p-3">{a.venue || "—"}</td>
                <td className="p-3 tabular-nums">{money(a.memberPrice)}</td>
                <td className="p-3 tabular-nums">{money(a.nonMemberPrice)}</td>
                <td className="p-3 tabular-nums">{a.enrolled ?? 0}</td>
                <td className="p-3 tabular-nums">{a.sessions ?? 0}</td>
                <td className="p-3">
                  <StatusChip
                    status={a.isActive ? "active" : "inactive"}
                    label={
                      (ACTIVITY_STATUS_LABELS[a.status] ??
                        ACTIVITY_STATUS_LABELS.planned)[ar ? "ar" : "en"]
                    }
                  />
                </td>
                {can("sports", "edit") && (
                  <td className="p-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={ar ? "تعديل" : "Edit"}
                      onClick={() => {
                        setEditingId(a.id);
                        setForm({
                          code: a.code ?? "",
                          nameAr: a.nameAr ?? "",
                          nameEn: a.nameEn ?? "",
                          descriptionAr: a.descriptionAr ?? "",
                          descriptionEn: a.descriptionEn ?? "",
                          category: a.category ?? "fitness",
                          coachName: a.coachName ?? "",
                          venue: a.venue ?? "",
                          capacity: String(a.capacity ?? 0),
                          durationMinutes: String(a.durationMinutes ?? 60),
                          memberPrice: String(a.memberPrice ?? "0"),
                          nonMemberPrice: String(a.nonMemberPrice ?? "0"),
                          includedInTiers: Boolean(a.includedInTiers),
                          status: a.status ?? "running",
                          isActive: a.isActive !== false,
                        });
                        setOpen(true);
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) setEditingId(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingId
                ? ar
                  ? "تعديل النشاط"
                  : "Edit activity"
                : ar
                  ? "نشاط جديد"
                  : "New activity"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "المواعيد الأسبوعية والمسجلون من صفحة النشاط بعد الحفظ."
                : "Weekly slots and enrolments are added from the activity page after saving."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="AQUA"
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "التصنيف" : "Category"}</Label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                {Object.entries(CATEGORIES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={form.nameAr}
                onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالإنجليزية" : "English name"}</Label>
              <Input
                value={form.nameEn}
                onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "المدرب" : "Coach"}</Label>
              <Input
                value={form.coachName}
                onChange={(e) =>
                  setForm({ ...form, coachName: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الملعب" : "Venue"}</Label>
              <Input
                value={form.venue}
                onChange={(e) => setForm({ ...form, venue: e.target.value })}
                placeholder={ar ? "حمام السباحة" : "Main pool"}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "السعة" : "Capacity"}</Label>
              <Input
                type="number"
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "المدة (دقيقة)" : "Duration (min)"}</Label>
              <Input
                type="number"
                value={form.durationMinutes}
                onChange={(e) =>
                  setForm({ ...form, durationMinutes: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "سعر العضو" : "Member price"}</Label>
              <Input
                type="number"
                value={form.memberPrice}
                onChange={(e) =>
                  setForm({ ...form, memberPrice: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "سعر الزائر" : "Walk-in price"}</Label>
              <Input
                type="number"
                value={form.nonMemberPrice}
                onChange={(e) =>
                  setForm({ ...form, nonMemberPrice: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الحالة" : "Status"}</Label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                {Object.entries(ACTIVITY_STATUS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "مفتوح للتسجيل" : "Open for enrolment"}</Label>
              <label className="flex h-9 items-center gap-2 text-[12.5px]">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm({ ...form, isActive: e.target.checked })
                  }
                />
                {ar ? "النشاط متاح للتسجيل" : "Activity accepts enrolments"}
              </label>
            </div>
            <div className="col-span-2 flex items-center gap-4">
              <label className="flex items-center gap-2 text-[12.5px]">
                <input
                  type="checkbox"
                  checked={form.includedInTiers}
                  onChange={(e) =>
                    setForm({ ...form, includedInTiers: e.target.checked })
                  }
                />
                {ar
                  ? "مجاني للعضويات التي تشمل الأنشطة"
                  : "Free for tiers that include activities"}
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button onClick={() => create.mutate()} disabled={create.isPending}>
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد الأنشطة" : "Import activities"}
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
                    "/api/sports/activities/template.csv",
                    "sports-activities-template.csv",
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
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
