/**
 * Inventory · Stores.
 *
 * A hotel does not have one store: it has the main store, the housekeeping
 * store, the engineering workshop, the F&B store. Each is a location the ledger
 * posts against, which is what makes "how much linen is in housekeeping" a
 * question with an answer.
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
  apiGet,
  apiSend,
  kindLabel,
  LOCATION_KINDS,
  useActivePropertyId,
  type StoreLocation,
} from "./shared";

import { showApiError } from "@/lib/api-error";
export default function StoreLocationsPage() {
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
        "/api/inventory/locations/import",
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
        queryClient.invalidateQueries({
          queryKey: ["/api/inventory/locations"],
        });
        locations.refetch();
      }
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الاستيراد" : "Import failed"),
  });

  const [creating, setCreating] = useState(false);
  // null = creating, an id = correcting that store.
  const [editingId, setEditingId] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [kind, setKind] = useState("main");
  const [department, setDepartment] = useState("");
  const [notes, setNotes] = useState("");

  const locations = useQuery({
    queryKey: ["/api/inventory/locations", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: StoreLocation[] }>(
        "/api/inventory/locations",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 30_000,
    retry: false,
  });

  const create = useMutation({
    mutationFn: () =>
      editingId
        ? apiSend(
            `/api/inventory/locations/${editingId}`,
            "PATCH",
            {
              name: name.trim(),
              nameAr: nameAr.trim(),
              kind,
              department: department.trim(),
              notes: notes.trim(),
            },
            propertyId,
          )
        : apiSend(
            "/api/inventory/locations",
            "POST",
            {
              code: code.trim(),
              name: name.trim(),
              nameAr: nameAr.trim(),
              kind,
              department: department.trim(),
              notes: notes.trim(),
            },
            propertyId,
          ),
    onSuccess: () => {
      toast.success(
        editingId
          ? ar
            ? "تم تحديث المخزن"
            : "Store updated"
          : ar
            ? "تم إنشاء المخزن"
            : "Store created",
      );
      setCreating(false);
      setEditingId(null);
      setCode("");
      setName("");
      setNameAr("");
      setKind("main");
      setDepartment("");
      setNotes("");
      queryClient.invalidateQueries({
        queryKey: ["/api/inventory/locations"],
      });
    },
    onError: (err) => showApiError(err),
  });

  const rows = locations.data?.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={ar ? "المخزن" : "Store"}
        title={pageName("stores", ar)}
        subtitle={
          ar
            ? "كل مخزن في الفندق: الرئيسي، النظافة، الصيانة، الأغذية والمشروبات."
            : "Every store in the property: main, housekeeping, engineering, F&B."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => locations.refetch()}
              disabled={locations.isFetching}
            >
              <RefreshCw className="w-4 h-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("inventory", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/inventory/locations/export.csv",
                    "store-locations.csv",
                  )
                }
              >
                <Download className="w-4 h-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("inventory", "create") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setImportPlan(null);
                  setImportOpen(true);
                }}
              >
                <Upload className="w-4 h-4 me-2" />
                {ar ? "استيراد" : "Import"}
              </Button>
            )}
            {can("inventory", "create") && (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="w-4 h-4 me-2" />
                {ar ? "مخزن جديد" : "New store"}
              </Button>
            )}
          </>
        }
      />

      <TableShell
        loading={locations.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={4}
        empty={
          <EmptyState
            title={ar ? "لا توجد مخازن بعد" : "No stores yet"}
            description={
              ar
                ? "أضف مخزناً رئيسياً وآخر للنظافة ليبدأ السجل في الترحيل عليه."
                : "Add the main store and the housekeeping store, and the ledger starts posting against them."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-start px-4 py-2">{ar ? "الكود" : "Code"}</th>
              <th className="text-start px-4 py-2">
                {ar ? "المخزن" : "Store"}
              </th>
              <th className="text-start px-4 py-2">{ar ? "النوع" : "Kind"}</th>
              <th className="text-start px-4 py-2">
                {ar ? "الإدارة" : "Department"}
              </th>
              <th className="text-start px-4 py-2">
                {ar ? "الحالة" : "Status"}
              </th>
              {can("inventory", "edit") && (
                <th className="text-start px-4 py-2">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-t border-border/70 hover:bg-muted/40"
              >
                <td className="px-4 py-2 font-mono text-xs text-muted-foreground">
                  {row.code}
                </td>
                {/* Both names, so a rename in the other language shows up. */}
                <td className="px-4 py-2 text-foreground">
                  {/* The store's page holds what is in it and what moved
                      through it; the list is only the register. */}
                  <Link
                    href={`/${propertySlug || "all"}/inventory/locations/${row.id}`}
                    className="font-medium hover:underline"
                  >
                    {ar ? row.nameAr || row.name : row.name || row.nameAr}
                  </Link>
                  {(ar ? row.name : row.nameAr) && (
                    <div className="text-[11px] text-muted-foreground">
                      {ar ? row.name : row.nameAr}
                    </div>
                  )}
                </td>
                <td className="px-4 py-2 text-muted-foreground">
                  {kindLabel(row.kind, ar)}
                </td>
                <td className="px-4 py-2 text-muted-foreground">
                  {row.department || "-"}
                </td>
                <td className="px-4 py-2">
                  <StatusChip
                    status={row.status}
                    label={
                      row.status === "active"
                        ? ar
                          ? "نشط"
                          : "Active"
                        : ar
                          ? "موقوف"
                          : "Inactive"
                    }
                  />
                </td>
                {can("inventory", "edit") && (
                  <td className="px-4 py-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={ar ? "تعديل" : "Edit"}
                      onClick={() => {
                        setEditingId(row.id);
                        setCode(row.code);
                        setName(row.name);
                        setNameAr(row.nameAr ?? "");
                        setKind(row.kind);
                        setDepartment(row.department ?? "");
                        setNotes(row.notes ?? "");
                        setCreating(true);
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
        open={creating}
        onOpenChange={(v) => {
          setCreating(v);
          if (!v) setEditingId(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingId
                ? ar
                  ? "تعديل المخزن"
                  : "Edit store"
                : ar
                  ? "مخزن جديد"
                  : "New store"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "المخزن هو المكان الذي تُسجَّل عليه الحركة."
                : "A store is a location the ledger posts against."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div>
              <Label>{ar ? "الاسم" : "Name"}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
              />
            </div>
            <div>
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                {LOCATION_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {kindLabel(k, ar)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "الإدارة" : "Department"}</Label>
              <Input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreating(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => create.mutate()}
              disabled={create.isPending || !code.trim() || !name.trim()}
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
              {ar ? "استيراد المخازن" : "Import stores"}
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
                    "/api/inventory/locations/template.csv",
                    "store-locations-template.csv",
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
