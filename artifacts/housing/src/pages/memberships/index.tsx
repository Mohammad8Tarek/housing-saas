/**
 * Memberships · Members.
 *
 * The club's register: who the members are, which tier each one holds, when it
 * expires and whether it is frozen. A row opens the member page, which is where
 * the subscriptions, the family and the cards live - the list never becomes the
 * place you edit those, because they are history rather than a field.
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
  CreditCard,
  Download,
  Plus,
  RefreshCw,
  Search,
  Upload,
  Users,
  UserCheck,
  Snowflake,
  CalendarClock,
  Pencil,
} from "lucide-react";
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
import { DataPagination } from "@/components/DataPagination";
import { PageHeader } from "@/components/ui/page-header";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useDebounce } from "@/hooks/use-debounce";
import { usePager } from "@/hooks/use-pager";
import { useProperty } from "@/context/PropertyContext";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
  KIND_LABELS,
  MEMBER_STATUS_LABELS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type Member,
} from "./shared";
import { formatDate } from "@/lib/date-utils";

import { showApiError } from "@/lib/api-error";
type Summary = {
  members: { active: number; frozen: number; total: number };
  subscriptions: {
    active: number;
    expiringSoon: number;
    collected: number;
    billed: number;
  };
  cards: { active: number; blocked: number };
  tiers: { active: number };
};

const emptyForm = {
  fullNameAr: "",
  fullNameEn: "",
  memberKind: "individual",
  phone: "",
  email: "",
  nationalId: "",
  address: "",
  companyName: "",
  joinDate: new Date().toISOString().slice(0, 10),
  status: "active",
  notes: "",
};

export default function MembersPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  // The KPI "expire in 30 days" is a number the register can open: this is the
  // window it asks the API for.
  const [expiringWithin, setExpiringWithin] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  // null = new member, an id = correcting that member.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState("");
  const [importPlan, setImportPlan] = useState<any>(null);
  const [importFileName, setImportFileName] = useState("");
  const [form, setForm] = useState({ ...emptyForm });
  const debouncedSearch = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([
    debouncedSearch,
    status,
  ]);

  const summary = useQuery({
    queryKey: ["/api/memberships/summary", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Summary }>(
        "/api/memberships/summary",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const members = useQuery({
    queryKey: [
      "/api/memberships/members",
      propertyId,
      debouncedSearch,
      status,
      expiringWithin,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: Member[];
        pagination?: { total: number };
      }>(
        `/api/memberships/members?status=${status}&search=${encodeURIComponent(debouncedSearch)}&page=${page}&limit=${pageSize}${
          expiringWithin ? `&expiringWithin=${expiringWithin}` : ""
        }`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
    retry: false,
  });

  const create = useMutation({
    mutationFn: () =>
      apiSend(
        editingId
          ? `/api/memberships/members/${editingId}`
          : "/api/memberships/members",
        editingId ? "PATCH" : "POST",
        {
          ...form,
          fullNameEn: form.fullNameEn || null,
          phone: form.phone || null,
          email: form.email || null,
          nationalId: form.nationalId || null,
          address: form.address || null,
          companyName: form.companyName || null,
          notes: form.notes || null,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(
        editingId
          ? ar
            ? "تم تحديث العضو"
            : "Member updated"
          : ar
            ? "تم تسجيل العضو"
            : "Member added",
      );
      setOpen(false);
      setEditingId(null);
      setForm({ ...emptyForm });
      queryClient.invalidateQueries({ queryKey: ["/api/memberships"] });
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الحفظ" : "Failed to save"),
  });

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
        "/api/memberships/members/import",
        "POST",
        { csv: importCsv, dryRun },
        propertyId,
      ),
    onSuccess: (result) => {
      setImportPlan(result.data);
      if (!result.data.dryRun) {
        toast.success(
          ar
            ? `تم الاستيراد: ${result.data.created} جديد و${result.data.updated} محدّث`
            : `Imported: ${result.data.created} created, ${result.data.updated} updated`,
        );
        setImportOpen(false);
        setImportCsv("");
        setImportPlan(null);
        queryClient.invalidateQueries({ queryKey: ["/api/memberships"] });
      }
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الاستيراد" : "Import failed"),
  });

  const rows = members.data?.data ?? [];
  const total = members.data?.pagination?.total ?? rows.length;
  const s = summary.data?.data;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "النادي والعضويات" : "Club & Memberships"}
        title={pageName("clubMembers", ar)}
        subtitle={
          ar
            ? "سجل النادي: العضو، ونوع عضويته، وتاريخ الانتهاء، وحالة الاشتراك."
            : "The club register: the member, the tier they hold, its expiry, and whether the subscription is frozen."
        }
        actions={
          <>
            <Link href={`/${propertySlug || "all"}/memberships/tiers`}>
              <Button variant="outline" size="sm">
                <CreditCard className="h-4 w-4 me-2" />
                {ar ? "أنواع العضوية" : "Tiers"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                queryClient.invalidateQueries({
                  queryKey: ["/api/memberships"],
                })
              }
            >
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("memberships", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    `/api/memberships/members/export.csv?status=${status}&search=${encodeURIComponent(search)}`,
                    `members-${new Date().toISOString().slice(0, 10)}.csv`,
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("memberships", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setImportPlan(null);
                  setImportCsv("");
                  setImportOpen(true);
                }}
              >
                <Upload className="h-4 w-4 me-2" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("memberships", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/memberships/members/subscriptions/export.csv",
                    `member-subscriptions-${new Date().toISOString().slice(0, 10)}.csv`,
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير الاشتراكات" : "Export subscriptions"}
              </Button>
            )}
            {can("memberships", "create") && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "عضو جديد" : "New member"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          className="text-start"
          title={
            ar
              ? "اعرض الأعضاء النشطين في السجل"
              : "Show the active members in the register"
          }
          onClick={() => {
            setStatus("active");
            setExpiringWithin(null);
          }}
        >
          <KpiCard
            label={ar ? "أعضاء نشطون" : "Active members"}
            value={String(s?.members.active ?? 0)}
            icon={UserCheck}
            tone="gold"
            hint={
              ar ? `من ${s?.members.total ?? 0}` : `of ${s?.members.total ?? 0}`
            }
          />
        </button>
        <button
          type="button"
          className="text-start"
          title={
            ar
              ? "اعرض الاشتراكات التي تنتهي خلال 30 يومًا"
              : "Show the subscriptions that end within 30 days"
          }
          onClick={() => {
            setStatus("active");
            setExpiringWithin(30);
          }}
        >
          <KpiCard
            label={ar ? "اشتراكات سارية" : "Live subscriptions"}
            value={String(s?.subscriptions.active ?? 0)}
            icon={Users}
            hint={
              ar
                ? `${s?.subscriptions.expiringSoon ?? 0} تنتهي خلال 30 يومًا — اضغط للعرض`
                : `${s?.subscriptions.expiringSoon ?? 0} expire in 30 days — click to list`
            }
          />
        </button>
        <button
          type="button"
          className="text-start"
          title={
            ar
              ? "اعرض الأعضاء المجمّدين في السجل"
              : "Show the frozen members in the register"
          }
          onClick={() => {
            setStatus("frozen");
            setExpiringWithin(null);
          }}
        >
          <KpiCard
            label={ar ? "مجمّد" : "Frozen"}
            value={String(s?.members.frozen ?? 0)}
            icon={Snowflake}
          />
        </button>
        <KpiCard
          label={ar ? "محصّل من الاشتراكات" : "Collected"}
          value={money(s?.subscriptions.collected ?? 0)}
          icon={CalendarClock}
          hint={
            ar
              ? `من ${money(s?.subscriptions.billed ?? 0)}`
              : `of ${money(s?.subscriptions.billed ?? 0)}`
          }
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
                  ar
                    ? "ابحث بالاسم أو الهاتف أو الرقم"
                    : "Search name, phone or number"
                }
                className="ps-9 w-72"
              />
            </div>
            <select
              value={expiringWithin ? "expiring" : status}
              onChange={(e) => {
                const next = e.target.value;
                if (next === "expiring") {
                  setStatus("active");
                  setExpiringWithin(30);
                } else {
                  setExpiringWithin(null);
                  setStatus(next);
                }
              }}
              className="h-9 rounded-md border bg-card px-3 text-[12.5px] text-muted-foreground"
            >
              <option value="all">{ar ? "الكل" : "All"}</option>
              <option value="active">{ar ? "نشط" : "Active"}</option>
              <option value="expiring">
                {ar ? "تنتهي خلال 30 يومًا" : "Expiring in 30 days"}
              </option>
              <option value="frozen">{ar ? "مجمّد" : "Frozen"}</option>
              <option value="expired">{ar ? "منتهي" : "Expired"}</option>
              <option value="cancelled">{ar ? "ملغي" : "Cancelled"}</option>
            </select>
            <span className="ms-auto text-xs text-muted-foreground">
              {total} {ar ? "عضو" : "members"}
            </span>
          </>
        }
        loading={members.isLoading}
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
        skeletonRows={6}
        empty={
          <EmptyState
            title={ar ? "لا يوجد أعضاء بعد" : "No members yet"}
            description={
              ar
                ? "سجّل أول عضو، ثم ابدأ له اشتراكاً من صفحته ليصبح له نوع عضوية وكارنيه."
                : "Add the first member, then start a subscription from their page so they hold a tier and a card."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-28">{ar ? "الرقم" : "Number"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-24">{ar ? "النوع" : "Kind"}</th>
              <th className="p-3 text-start w-36">{ar ? "الهاتف" : "Phone"}</th>
              <th className="p-3 text-start w-40">{ar ? "العضوية" : "Tier"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "تنتهي" : "Expires"}
              </th>
              <th className="p-3 text-start w-28">
                {ar ? "الحالة" : "Status"}
              </th>
              {can("memberships", "edit") && (
                <th className="p-3 text-start w-20">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr
                key={m.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">
                  <Link
                    href={`/${propertySlug || "all"}/memberships/${m.id}`}
                    className="text-primary hover:underline"
                  >
                    {m.memberNumber ?? `#${m.id}`}
                  </Link>
                </td>
                <td className="p-3">
                  <div className="font-medium">
                    {ar
                      ? m.fullNameAr || m.fullNameEn
                      : m.fullNameEn || m.fullNameAr}
                  </div>
                  {(ar ? m.fullNameEn : m.fullNameAr) && (
                    <div className="text-[11px] text-muted-foreground">
                      {ar ? m.fullNameEn : m.fullNameAr}
                    </div>
                  )}
                  {m.memberKind === "corporate" && m.companyName && (
                    <div className="text-xs text-muted-foreground">
                      {m.companyName}
                    </div>
                  )}
                </td>
                <td className="p-3">
                  {
                    (KIND_LABELS[m.memberKind] ?? KIND_LABELS.individual)[
                      ar ? "ar" : "en"
                    ]
                  }
                </td>
                <td className="p-3 tabular-nums">{m.phone || "—"}</td>
                <td className="p-3">
                  {m.subscription ? (
                    ar ? (
                      m.subscription.tierNameAr
                    ) : (
                      m.subscription.tierNameEn
                    )
                  ) : m.lastSubscription ? (
                    // The tier they held is still worth naming, but only as
                    // history: a lapsed subscription is not a tier they hold.
                    <span className="text-muted-foreground">
                      {ar
                        ? m.lastSubscription.tierNameAr
                        : m.lastSubscription.tierNameEn}{" "}
                      (
                      {
                        (MEMBER_STATUS_LABELS[m.lastSubscription.status] ??
                          MEMBER_STATUS_LABELS.expired)[ar ? "ar" : "en"]
                      }
                      )
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="p-3 tabular-nums">
                  {m.subscription?.endDate
                    ? formatDate(m.subscription.endDate)
                    : "—"}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={m.status}
                    label={
                      (MEMBER_STATUS_LABELS[m.status] ??
                        MEMBER_STATUS_LABELS.active)[ar ? "ar" : "en"]
                    }
                  />
                </td>
                {can("memberships", "edit") && (
                  <td className="p-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={ar ? "تعديل" : "Edit"}
                      onClick={() => {
                        setEditingId(m.id);
                        setForm({
                          fullNameAr: m.fullNameAr ?? "",
                          fullNameEn: m.fullNameEn ?? "",
                          memberKind: m.memberKind ?? "individual",
                          phone: m.phone ?? "",
                          email: m.email ?? "",
                          nationalId: m.nationalId ?? "",
                          address: m.address ?? "",
                          companyName: m.companyName ?? "",
                          joinDate: m.joinDate ?? "",
                          status: m.status ?? "active",
                          notes: m.notes ?? "",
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
                  ? "تعديل العضو"
                  : "Edit member"
                : ar
                  ? "عضو جديد"
                  : "New member"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "الاشتراك والكارنيه من صفحة العضو بعد الحفظ."
                : "The subscription and the card are started from the member's page after saving."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={form.fullNameAr}
                onChange={(e) =>
                  setForm({ ...form, fullNameAr: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالإنجليزية" : "English name"}</Label>
              <Input
                value={form.fullNameEn}
                onChange={(e) =>
                  setForm({ ...form, fullNameEn: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={form.memberKind}
                onChange={(e) =>
                  setForm({ ...form, memberKind: e.target.value })
                }
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="individual">{ar ? "فردي" : "Individual"}</option>
                <option value="family">{ar ? "عائلي" : "Family"}</option>
                <option value="corporate">{ar ? "شركات" : "Corporate"}</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الهاتف" : "Phone"}</Label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "البريد" : "Email"}</Label>
              <Input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الرقم القومي" : "National ID"}</Label>
              <Input
                value={form.nationalId}
                onChange={(e) =>
                  setForm({ ...form, nationalId: e.target.value })
                }
              />
            </div>
            {form.memberKind === "corporate" && (
              <div className="space-y-1 col-span-2">
                <Label>{ar ? "اسم الشركة" : "Company"}</Label>
                <Input
                  value={form.companyName}
                  onChange={(e) =>
                    setForm({ ...form, companyName: e.target.value })
                  }
                />
              </div>
            )}
            <div className="space-y-1">
              <Label>{ar ? "تاريخ الانضمام" : "Join date"}</Label>
              <Input
                type="date"
                value={form.joinDate}
                onChange={(e) => setForm({ ...form, joinDate: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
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
              {ar ? "استيراد الأعضاء" : "Import members"}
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
                    "/api/memberships/members/template.csv",
                    "members-template.csv",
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
                    {ar ? "أخطاء" : "Errors"}: <b>{importPlan.issues.length}</b>
                  </span>
                </div>
                {importPlan.issues.length > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto">
                    <table className="w-full text-[12px]">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="p-1 text-start w-12">
                            {ar ? "سطر" : "Line"}
                          </th>
                          <th className="p-1 text-start w-32">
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
