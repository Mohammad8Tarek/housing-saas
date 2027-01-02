/**
 * Suppliers · Directory.
 *
 * The supplier master for the property: who we buy from, what they supply, their
 * terms, and — optionally — the cost centre they are kept against. Procurement
 * reads this list when an approved request becomes a purchase order.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { Link } from "wouter";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Upload,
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
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { useDebounce } from "@/hooks/use-debounce";
import { usePager } from "@/hooks/use-pager";
import {
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  useCostCenters,
  type Supplier,
} from "../procurement/shared";

import { showApiError } from "@/lib/api-error";
/** What is owed to suppliers, sorted by how far past due it is. */
type AgeingTotals = {
  current: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  over90: number;
  total: number;
};

/** The category the screen shows, in words, for the code the API stores. */
const SUPPLIER_CATEGORY_LABELS: Record<string, { ar: string; en: string }> = {
  general: { ar: "عام", en: "General" },
  maintenance: { ar: "صيانة", en: "Maintenance" },
  housekeeping: { ar: "نظافة", en: "Housekeeping" },
  food: { ar: "أغذية", en: "Food" },
  services: { ar: "خدمات", en: "Services" },
  other: { ar: "أخرى", en: "Other" },
};

const supplierCategoryLabel = (key: string, ar: boolean): string => {
  const label = SUPPLIER_CATEGORY_LABELS[String(key || "").toLowerCase()];
  if (!label) return key;
  return ar ? label.ar : label.en;
};

const emptyForm = {
  code: "",
  name: "",
  nameAr: "",
  category: "general",
  contactName: "",
  phone: "",
  email: "",
  address: "",
  taxId: "",
  currency: "EGP",
  paymentTermsDays: "30",
  costCenterId: "",
  notes: "",
  status: "active",
};

type FormState = typeof emptyForm;

export default function SuppliersPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const debouncedSearch = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([
    debouncedSearch,
    status,
  ]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>({ ...emptyForm });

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
        "/api/suppliers/suppliers/import",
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
        queryClient.invalidateQueries({ queryKey: ["/api/suppliers/list"] });
      }
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الاستيراد" : "Import failed"),
  });

  const suppliers = useQuery({
    queryKey: [
      "/api/suppliers/list",
      propertyId,
      debouncedSearch,
      status,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: Supplier[];
        pagination: { total: number };
      }>(
        `/api/suppliers/suppliers?page=${page}&limit=${pageSize}&status=${status}&search=${encodeURIComponent(
          debouncedSearch,
        )}`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
    retry: false,
  });

  const costCenters = useCostCenters(propertyId);

  // What the whole list of suppliers is owed, by how late it is: the same
  // ageing each supplier's own page shows, summed.
  const ageing = useQuery({
    queryKey: ["/api/suppliers/ageing", propertyId],
    queryFn: () =>
      apiGet<{ data: { asOf: string; total: AgeingTotals } }>(
        "/api/suppliers/ageing",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const body = {
        code: form.code,
        name: form.name,
        nameAr: form.nameAr || null,
        category: form.category,
        contactName: form.contactName || null,
        phone: form.phone || null,
        email: form.email || null,
        address: form.address || null,
        taxId: form.taxId || null,
        currency: form.currency || "EGP",
        paymentTermsDays: Number(form.paymentTermsDays || 0),
        costCenterId: form.costCenterId ? Number(form.costCenterId) : null,
        notes: form.notes || null,
        status: form.status,
      };
      return editingId
        ? apiSend(
            `/api/suppliers/suppliers/${editingId}`,
            "PATCH",
            body,
            propertyId,
          )
        : apiSend("/api/suppliers/suppliers", "POST", body, propertyId);
    },
    onSuccess: () => {
      toast.success(ar ? "تم الحفظ" : "Saved");
      setDialogOpen(false);
      setEditingId(null);
      setForm({ ...emptyForm });
      queryClient.invalidateQueries({ queryKey: ["/api/suppliers/list"] });
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الحفظ" : "Failed to save"),
  });

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm });
    setDialogOpen(true);
  };

  const openEdit = (supplier: Supplier) => {
    setEditingId(supplier.id);
    setForm({
      code: supplier.code,
      name: supplier.name,
      nameAr: supplier.nameAr ?? "",
      category: supplier.category,
      contactName: supplier.contactName ?? "",
      phone: supplier.phone ?? "",
      email: supplier.email ?? "",
      address: "",
      taxId: "",
      currency: supplier.currency ?? "EGP",
      paymentTermsDays: String(supplier.paymentTermsDays ?? 30),
      costCenterId: supplier.costCenterId ? String(supplier.costCenterId) : "",
      notes: supplier.notes ?? "",
      status: supplier.status,
    });
    setDialogOpen(true);
  };

  const rows = suppliers.data?.data ?? [];
  const total = suppliers.data?.pagination?.total ?? rows.length;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد" : "Supply chain"}
        title={pageName("suppliers", ar)}
        subtitle={
          ar
            ? "من نشتري منهم، وشروطهم، ومركز التكلفة المرتبط بكل مورد."
            : "Who we buy from, their terms, and the cost centre each one is kept against."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                queryClient.invalidateQueries({
                  queryKey: ["/api/suppliers/list"],
                })
              }
            >
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("suppliers", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    `/api/suppliers/suppliers/export.csv?status=${status}`,
                    `suppliers-${new Date().toISOString().slice(0, 10)}.csv`,
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("suppliers", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="h-4 w-4 me-2" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("suppliers", "create") && (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "مورد جديد" : "New supplier"}
              </Button>
            )}
          </>
        }
      />

      {(ageing.data?.data.total.total ?? 0) > 0 && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { key: "total", ar: "إجمالي المستحق", en: "Outstanding" },
            { key: "current", ar: "غير مستحق", en: "Not due" },
            { key: "days1to30", ar: "1-30 يوم", en: "1-30 days" },
            { key: "days31to60", ar: "31-60 يوم", en: "31-60 days" },
            { key: "days61to90", ar: "61-90 يوم", en: "61-90 days" },
            { key: "over90", ar: "أكثر من 90 يوم", en: "Over 90 days" },
          ].map((bucket) => (
            <div
              key={bucket.key}
              className="rounded-xl border border-border/70 bg-card p-3"
            >
              <p className="text-xs text-muted-foreground">
                {ar ? bucket.ar : bucket.en}
              </p>
              <p
                className={`text-sm font-semibold ${
                  bucket.key !== "total" && bucket.key !== "current"
                    ? "text-amber-600"
                    : ""
                }`}
              >
                {money(
                  ageing.data?.data.total[bucket.key as keyof AgeingTotals],
                  "EGP",
                )}
              </p>
            </div>
          ))}
        </div>
      )}

      <TableShell
        toolbar={
          <>
            <div className="relative">
              <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  ar ? "ابحث بالاسم أو الكود" : "Search name or code"
                }
                className="ps-9 w-64"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 rounded-md border bg-border bg-card px-3 text-[12.5px] text-muted-foreground"
            >
              <option value="all">{ar ? "الكل" : "All"}</option>
              <option value="active">{ar ? "نشط" : "Active"}</option>
              <option value="inactive">{ar ? "موقوف" : "Inactive"}</option>
            </select>
            <span className="ms-auto text-xs text-muted-foreground">
              {total} {ar ? "سطر" : "rows"}
            </span>
          </>
        }
        loading={suppliers.isLoading}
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
            title={ar ? "لا يوجد موردون بعد" : "No suppliers yet"}
            description={
              ar
                ? "أضف من نشتري منهم، ثم اربط كل مورد بمركز تكلفة ليعرف التقرير أين ذهب المال."
                : "Add who we buy from, then tie each one to a cost centre so the reports know where the money went."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-28">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "التصنيف" : "Category"}
              </th>
              <th className="p-3 text-start w-36">
                {ar ? "الاتصال" : "Contact"}
              </th>
              <th className="p-3 text-start w-32">{ar ? "الشروط" : "Terms"}</th>
              <th className="p-3 text-start w-32">
                {ar ? "مركز التكلفة" : "Cost centre"}
              </th>
              <th className="p-3 text-start w-24">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 w-16" />
            </tr>
          </thead>
          <tbody>
            {rows.map((supplier) => (
              <tr
                key={supplier.id}
                className="border-t border-border/70 hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-xs">{supplier.code}</td>
                <td className="p-3 truncate">
                  <Link
                    href={`/${propertySlug || "all"}/suppliers/${supplier.id}`}
                    className="text-primary hover:underline"
                  >
                    {ar && supplier.nameAr ? supplier.nameAr : supplier.name}
                  </Link>
                </td>
                <td className="p-3 truncate">
                  {supplierCategoryLabel(supplier.category, ar)}
                </td>
                <td className="p-3 truncate text-xs">
                  {supplier.contactName || "—"}
                  {supplier.phone ? ` · ${supplier.phone}` : ""}
                </td>
                <td className="p-3 text-xs">
                  {supplier.paymentTermsDays} {ar ? "يوم" : "days"}
                </td>
                <td className="p-3 truncate text-xs">
                  {supplier.costCenterName || "—"}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={supplier.status}
                    label={
                      supplier.status === "active"
                        ? ar
                          ? "نشط"
                          : "Active"
                        : ar
                          ? "موقوف"
                          : "Inactive"
                    }
                  />
                </td>
                <td className="p-3">
                  {can("suppliers", "edit") && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openEdit(supplier)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingId
                ? ar
                  ? "تعديل مورد"
                  : "Edit supplier"
                : ar
                  ? "مورد جديد"
                  : "New supplier"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "الكود والاسم إلزاميان. باقي البيانات اختيارية."
                : "Code and name are required; the rest is optional."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                value={form.code}
                disabled={!!editingId}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الاسم" : "Name"}</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={form.nameAr}
                onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "التصنيف" : "Category"}</Label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="general">{ar ? "عام" : "General"}</option>
                <option value="maintenance">
                  {ar ? "صيانة" : "Maintenance"}
                </option>
                <option value="housekeeping">
                  {ar ? "نظافة" : "Housekeeping"}
                </option>
                <option value="food">{ar ? "أغذية" : "Food"}</option>
                <option value="services">{ar ? "خدمات" : "Services"}</option>
                <option value="other">{ar ? "أخرى" : "Other"}</option>
              </select>
            </div>
            <div>
              <Label>{ar ? "الحالة" : "Status"}</Label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="active">{ar ? "نشط" : "Active"}</option>
                <option value="inactive">{ar ? "موقوف" : "Inactive"}</option>
              </select>
              <p className="text-xs text-muted-foreground mt-1">
                {ar
                  ? "المورد الموقوف يبقى في السجل ولا يُستخدم في طلبات جديدة."
                  : "An inactive supplier stays on record and is not used for new requests."}
              </p>
            </div>
            <div>
              <Label>{ar ? "مسؤول التواصل" : "Contact"}</Label>
              <Input
                value={form.contactName}
                onChange={(e) =>
                  setForm({ ...form, contactName: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "الهاتف" : "Phone"}</Label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "البريد" : "Email"}</Label>
              <Input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "الرقم الضريبي" : "Tax ID"}</Label>
              <Input
                value={form.taxId}
                onChange={(e) => setForm({ ...form, taxId: e.target.value })}
              />
            </div>
            <div>
              <Label>{ar ? "مدة السداد (يوم)" : "Payment terms (days)"}</Label>
              <Input
                type="number"
                min="0"
                value={form.paymentTermsDays}
                onChange={(e) =>
                  setForm({ ...form, paymentTermsDays: e.target.value })
                }
              />
            </div>
            <div>
              <Label>{ar ? "مركز التكلفة" : "Cost centre"}</Label>
              <select
                value={form.costCenterId}
                onChange={(e) =>
                  setForm({ ...form, costCenterId: e.target.value })
                }
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="">{ar ? "بدون" : "None"}</option>
                {(costCenters.data?.data ?? []).map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {ar && cc.nameAr ? cc.nameAr : cc.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <Label>{ar ? "العنوان" : "Address"}</Label>
              <Input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
            <div className="col-span-2">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={
                !form.code.trim() || !form.name.trim() || saveMutation.isPending
              }
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد الموردين" : "Import suppliers"}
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
                    "/api/suppliers/suppliers/template.csv",
                    "suppliers-template.csv",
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
