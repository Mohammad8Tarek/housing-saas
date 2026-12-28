/**
 * Memberships · Tiers.
 *
 * The price list the club sells from: what a tier costs, how often it is billed,
 * whether it carries a family, whether activities are included, the outlet
 * discount and how many days a member may freeze. The member page reads this
 * list, so a price is edited in one place and every renewal picks it up.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, Plus, RefreshCw, Upload } from "lucide-react";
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
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
  KIND_LABELS,
  PERIOD_LABELS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type Tier,
} from "./shared";

import { showApiError } from "@/lib/api-error";
const emptyForm = {
  code: "",
  nameAr: "",
  nameEn: "",
  descriptionAr: "",
  descriptionEn: "",
  kind: "individual",
  price: "0",
  billingPeriod: "annual",
  maxFamilyMembers: "0",
  includesActivities: false,
  discountPercent: "0",
  freezeDaysPerYear: "0",
  isActive: true,
  sortOrder: "0",
};

export default function MembershipTiersPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();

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
        "/api/memberships/tiers/import",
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
        queryClient.invalidateQueries({ queryKey: ["/api/memberships/tiers"] });
      }
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الاستيراد" : "Import failed"),
  });

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...emptyForm });

  const tiers = useQuery({
    queryKey: ["/api/memberships/tiers", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Tier[] }>(
        "/api/memberships/tiers",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const save = useMutation({
    mutationFn: () => {
      const body = {
        code: form.code,
        nameAr: form.nameAr,
        nameEn: form.nameEn,
        descriptionAr: form.descriptionAr,
        descriptionEn: form.descriptionEn,
        kind: form.kind,
        price: form.price,
        billingPeriod: form.billingPeriod,
        maxFamilyMembers: Number(form.maxFamilyMembers || 0),
        includesActivities: form.includesActivities,
        discountPercent: form.discountPercent,
        freezeDaysPerYear: Number(form.freezeDaysPerYear || 0),
        isActive: form.isActive,
        sortOrder: Number(form.sortOrder || 0),
      };
      return editingId
        ? apiSend(
            `/api/memberships/tiers/${editingId}`,
            "PATCH",
            body,
            propertyId,
          )
        : apiSend("/api/memberships/tiers", "POST", body, propertyId);
    },
    onSuccess: () => {
      toast.success(ar ? "تم الحفظ" : "Saved");
      setOpen(false);
      setEditingId(null);
      setForm({ ...emptyForm });
      queryClient.invalidateQueries({ queryKey: ["/api/memberships/tiers"] });
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الحفظ" : "Failed to save"),
  });

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm });
    setOpen(true);
  };

  const openEdit = (tier: Tier) => {
    setEditingId(tier.id);
    setForm({
      code: tier.code,
      nameAr: tier.nameAr,
      nameEn: tier.nameEn,
      descriptionAr: tier.descriptionAr ?? "",
      descriptionEn: tier.descriptionEn ?? "",
      kind: tier.kind,
      price: String(tier.price ?? "0"),
      billingPeriod: tier.billingPeriod,
      maxFamilyMembers: String(tier.maxFamilyMembers ?? 0),
      includesActivities: tier.includesActivities,
      discountPercent: String(tier.discountPercent ?? "0"),
      freezeDaysPerYear: String(tier.freezeDaysPerYear ?? 0),
      isActive: tier.isActive,
      sortOrder: String(tier.sortOrder ?? 0),
    });
    setOpen(true);
  };

  const rows = tiers.data?.data ?? [];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "النادي والعضويات" : "Club & Memberships"}
        title={pageName("membershipTiers", ar)}
        subtitle={
          ar
            ? "قائمة الأسعار التي يبيع منها النادي: السعر ودورة الفحص والعائلة والأنشطة والخصم وأيام التجميد."
            : "The price list the club sells from: price, billing period, family allowance, activities, outlet discount and freeze days."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                queryClient.invalidateQueries({
                  queryKey: ["/api/memberships/tiers"],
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
                    "/api/memberships/tiers/export.csv",
                    "membership-tiers.csv",
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("memberships", "manage_tiers") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setImportPlan(null);
                  setImportOpen(true);
                }}
              >
                <Upload className="h-4 w-4 me-2" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("memberships", "manage_tiers") && (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "نوع عضوية جديد" : "New tier"}
              </Button>
            )}
          </>
        }
      />

      <TableShell
        loading={tiers.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={5}
        empty={
          <EmptyState
            title={ar ? "لا توجد أنواع عضوية بعد" : "No tiers yet"}
            description={
              ar
                ? "أضف أول نوع عضوية بسعره ودورته، ثم يسجّل الأعضاء عليه."
                : "Add the first tier with its price and period, then members subscribe against it."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الاسم" : "Name"}</th>
              <th className="p-3 text-start w-28">{ar ? "النوع" : "Kind"}</th>
              <th className="p-3 text-start w-28">{ar ? "السعر" : "Price"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "الدورة" : "Period"}
              </th>
              <th className="p-3 text-start w-24">{ar ? "عائلة" : "Family"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "أنشطة" : "Activities"}
              </th>
              <th className="p-3 text-start w-24">{ar ? "خصم" : "Discount"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-start w-16" />
            </tr>
          </thead>
          <tbody>
            {rows.map((tier) => (
              <tr
                key={tier.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{tier.code}</td>
                <td className="p-3">
                  {/* The tier's own page carries the members on it and what is
                      still owed; the list is only the price list. */}
                  <Link
                    href={`/${propertySlug || "all"}/memberships/tiers/${tier.id}`}
                    className="font-medium hover:underline"
                  >
                    {ar ? tier.nameAr : tier.nameEn || tier.nameAr}
                  </Link>
                  {(ar ? tier.descriptionAr : tier.descriptionEn) && (
                    <div className="text-xs text-muted-foreground">
                      {ar ? tier.descriptionAr : tier.descriptionEn}
                    </div>
                  )}
                </td>
                <td className="p-3">
                  {
                    (KIND_LABELS[tier.kind] ?? KIND_LABELS.individual)[
                      ar ? "ar" : "en"
                    ]
                  }
                </td>
                <td className="p-3 tabular-nums">{money(tier.price)}</td>
                <td className="p-3">
                  {
                    (PERIOD_LABELS[tier.billingPeriod] ?? PERIOD_LABELS.annual)[
                      ar ? "ar" : "en"
                    ]
                  }
                </td>
                <td className="p-3 tabular-nums">
                  {tier.maxFamilyMembers || "—"}
                </td>
                <td className="p-3">
                  {tier.includesActivities ? (ar ? "نعم" : "Yes") : "—"}
                </td>
                <td className="p-3 tabular-nums">
                  {Number(tier.discountPercent)
                    ? `${money(tier.discountPercent)}%`
                    : "—"}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={tier.isActive ? "active" : "inactive"}
                    label={
                      tier.isActive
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
                  {can("memberships", "manage_tiers") && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => openEdit(tier)}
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

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingId
                ? ar
                  ? "تعديل نوع العضوية"
                  : "Edit tier"
                : ar
                  ? "نوع عضوية جديد"
                  : "New tier"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "السعر هنا هو ما يقترحه النظام عند الاشتراك، ويمكن تعديله لكل اشتراك."
                : "The price here is what a subscription proposes; each subscription can still override it."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                value={form.code}
                disabled={!!editingId}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="GOLD"
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value })}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="individual">{ar ? "فردي" : "Individual"}</option>
                <option value="family">{ar ? "عائلي" : "Family"}</option>
                <option value="corporate">{ar ? "شركات" : "Corporate"}</option>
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
              <Label>{ar ? "السعر" : "Price"}</Label>
              <Input
                type="number"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الدورة" : "Billing period"}</Label>
              <select
                value={form.billingPeriod}
                onChange={(e) =>
                  setForm({ ...form, billingPeriod: e.target.value })
                }
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="monthly">{ar ? "شهري" : "Monthly"}</option>
                <option value="quarterly">
                  {ar ? "ربع سنوي" : "Quarterly"}
                </option>
                <option value="semi_annual">
                  {ar ? "نصف سنوي" : "Semi-annual"}
                </option>
                <option value="annual">{ar ? "سنوي" : "Annual"}</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "عدد أفراد العائلة" : "Family members"}</Label>
              <Input
                type="number"
                value={form.maxFamilyMembers}
                onChange={(e) =>
                  setForm({ ...form, maxFamilyMembers: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "خصم المنافذ %" : "Outlet discount %"}</Label>
              <Input
                type="number"
                value={form.discountPercent}
                onChange={(e) =>
                  setForm({ ...form, discountPercent: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>
                {ar ? "أيام التجميد في السنة" : "Freeze days / year"}
              </Label>
              <Input
                type="number"
                value={form.freezeDaysPerYear}
                onChange={(e) =>
                  setForm({ ...form, freezeDaysPerYear: e.target.value })
                }
              />
            </div>
            <div className="flex items-end gap-4">
              <label className="flex items-center gap-2 text-[12.5px]">
                <input
                  type="checkbox"
                  checked={form.includesActivities}
                  onChange={(e) =>
                    setForm({ ...form, includesActivities: e.target.checked })
                  }
                />
                {ar ? "يشمل الأنشطة" : "Includes activities"}
              </label>
              <label className="flex items-center gap-2 text-[12.5px]">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm({ ...form, isActive: e.target.checked })
                  }
                />
                {ar ? "نشط" : "Active"}
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "استيراد أنواع العضوية" : "Import membership tiers"}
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
                    "/api/memberships/tiers/template.csv",
                    "membership-tiers-template.csv",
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
