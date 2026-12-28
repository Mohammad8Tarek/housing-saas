/**
 * Inventory · Item master.
 *
 * What the hotel store carries: amenities, cleaning chemicals, linen,
 * engineering spares, F&B consumables, stationery. Each item carries its unit,
 * the minimum the store should hold (which drives the low-stock list) and the
 * store it normally lives in. Quantities are never typed here - they come from
 * the ledger.
 */
import { pageName } from "@/config/page-names";
import { useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Download, Plus, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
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
import { usePager } from "@/hooks/use-pager";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
import { showApiError } from "@/lib/api-error";
  apiGet,
  apiSend,
  CATEGORIES,
  categoryLabel,
  money,
  UNITS,
  unitLabel,
  useActivePropertyId,
  useCostCenters,
  type StoreItem,
  type StoreLocation,
} from "./shared";

export default function StoreItemsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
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
        "/api/inventory/items/import",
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
        queryClient.invalidateQueries({ queryKey: ["/api/inventory/items"] });
        items.refetch();
      }
    },
    onError: (err: any) =>
      showApiError(err, (ar ? "فشل الاستيراد" : "Import failed")),
  });

  // A link from the stock ledger or a purchase line can land here already
  // filtered, so the record someone came from is the one they see.
  const queryString = useSearch();
  const [search, setSearch] = useState(
    () => new URLSearchParams(queryString).get("search") ?? "",
  );
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<StoreItem | null>(null);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [category, setCategory] = useState("other");
  const [unit, setUnit] = useState("pcs");
  const [minLevel, setMinLevel] = useState("0");
  const [unitCost, setUnitCost] = useState("0");
  const [locationId, setLocationId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [notes, setNotes] = useState("");

  const { page, setPage, pageSize, setPageSize } = usePager([search]);

  const items = useQuery({
    queryKey: ["/api/inventory/items", propertyId, search, page, pageSize],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: StoreItem[];
        pagination?: { total: number };
      }>(
        `/api/inventory/items?page=${page}&limit=${pageSize}&search=${encodeURIComponent(search)}`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
    retry: false,
  });

  const locations = useQuery({
    queryKey: ["/api/inventory/locations", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: StoreLocation[] }>(
        "/api/inventory/locations",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });

  const costCenters = useCostCenters(propertyId);
  const rows = items.data?.data ?? [];
  const total = items.data?.pagination?.total ?? rows.length;
  const locationName = useMemo(() => {
    const map = new Map<number, string>();
    (locations.data?.data ?? []).forEach((l) => map.set(l.id, l.name));
    return map;
  }, [locations.data]);

  function reset() {
    setCode("");
    setName("");
    setNameAr("");
    setCategory("other");
    setUnit("pcs");
    setMinLevel("0");
    setUnitCost("0");
    setLocationId("");
    setCostCenterId("");
    setNotes("");
  }

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        code: code.trim(),
        name: name.trim(),
        nameAr: nameAr.trim(),
        category,
        unit,
        minLevel: Number(minLevel) || 0,
        unitCost: Number(unitCost) || 0,
        defaultLocationId: locationId ? Number(locationId) : "",
        costCenterId: costCenterId ? Number(costCenterId) : "",
        notes: notes.trim(),
      };
      if (editing) {
        return apiSend(
          `/api/inventory/items/${editing.id}`,
          "PATCH",
          body,
          propertyId,
        );
      }
      return apiSend("/api/inventory/items", "POST", body, propertyId);
    },
    onSuccess: () => {
      toast.success(ar ? "تم الحفظ" : "Saved");
      setCreating(false);
      setEditing(null);
      reset();
      // Invalidate so every view of the item list is marked stale, and refetch
      // this one outright: creating the first item into an empty list left the
      // empty state on screen until تحديث was pressed, and the refresh button
      // (a plain refetch) is the thing that provably works. The import path
      // already does both.
      queryClient.invalidateQueries({ queryKey: ["/api/inventory/items"] });
      void items.refetch();
    },
    onError: (err) => showApiError(err),
  });

  function openEdit(item: StoreItem) {
    setEditing(item);
    setCode(item.code);
    setName(item.name);
    setNameAr(item.nameAr ?? "");
    setCategory(item.category);
    setUnit(item.unit);
    setMinLevel(String(Number(item.minLevel)));
    setUnitCost(String(Number(item.unitCost)));
    setLocationId(item.defaultLocationId ? String(item.defaultLocationId) : "");
    setCostCenterId(item.costCenterId ? String(item.costCenterId) : "");
    setNotes(item.notes ?? "");
  }

  const dialogOpen = creating || !!editing;

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد / المخزن" : "Supply Chain / Inventory"}
        title={pageName("inventoryItems", ar)}
        subtitle={
          ar
            ? "دليل الأصناف التي يحملها المخزن، بالوحدة والحد الأدنى."
            : "The items the store carries, with their unit and minimum level."
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => items.refetch()}
              disabled={items.isFetching}
            >
              <RefreshCw className="w-4 h-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("inventory", "export") && (
              <Button
                variant="outline"
                onClick={() =>
                  download("/api/inventory/items/export.csv", "store-items.csv")
                }
              >
                <Download className="w-4 h-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("inventory", "create") && (
              <Button
                variant="outline"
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
              <Button
                onClick={() => {
                  reset();
                  setCreating(true);
                }}
              >
                <Plus className="w-4 h-4 me-2" />
                {ar ? "صنف جديد" : "New item"}
              </Button>
            )}
          </>
        }
      />

      <Input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={ar ? "بحث" : "Search"}
        className="max-w-sm"
      />

      <TableShell
        loading={items.isLoading}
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
            title={ar ? "لا توجد أصناف بعد" : "No items yet"}
            description={
              ar
                ? "أضف الأصناف التي تُخزَّن وتُصرف، ليربطها أمر الشراء بالمخزن."
                : "Add the items the store holds and issues, so purchase orders can link to them."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-start px-4 py-2">{ar ? "الكود" : "Code"}</th>
              <th className="text-start px-4 py-2">{ar ? "الصنف" : "Item"}</th>
              <th className="text-start px-4 py-2">
                {ar ? "التصنيف" : "Category"}
              </th>
              <th className="text-start px-4 py-2">{ar ? "الوحدة" : "Unit"}</th>
              <th className="text-end px-4 py-2">
                {ar ? "الحد الأدنى" : "Min"}
              </th>
              <th className="text-end px-4 py-2">
                {ar ? "تكلفة الوحدة" : "Unit cost"}
              </th>
              <th className="text-start px-4 py-2">
                {ar ? "المخزن" : "Store"}
              </th>
              <th className="text-start px-4 py-2">
                {ar ? "الحالة" : "Status"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr
                key={item.id}
                className="cursor-pointer border-t border-border/70 hover:bg-muted/40"
                onClick={() => can("inventory", "edit") && openEdit(item)}
              >
                <td className="px-4 py-2 font-mono text-xs">{item.code}</td>
                <td className="px-4 py-2 font-medium">
                  <Link
                    href={`/${propertySlug || "all"}/inventory/items/${item.id}`}
                    className="text-primary hover:underline"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {ar && item.nameAr ? item.nameAr : item.name}
                  </Link>
                </td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {categoryLabel(item.category, ar)}
                </td>
                <td className="px-4 py-2">{unitLabel(item.unit, ar)}</td>
                <td className="px-4 py-2 text-end font-mono">
                  {Number(item.minLevel) || "-"}
                </td>
                <td className="px-4 py-2 text-end font-mono">
                  {money(item.unitCost)}
                </td>
                <td className="px-4 py-2 text-xs">
                  {item.defaultLocationId
                    ? (locationName.get(item.defaultLocationId) ?? "-")
                    : "-"}
                </td>
                <td className="px-4 py-2">
                  <StatusChip
                    status={item.status}
                    label={
                      item.status === "active"
                        ? ar
                          ? "نشط"
                          : "Active"
                        : ar
                          ? "موقوف"
                          : "Inactive"
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setCreating(false);
            setEditing(null);
          }
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? ar
                  ? "تعديل صنف"
                  : "Edit item"
                : ar
                  ? "صنف جديد"
                  : "New item"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "الحد الأدنى هو ما يجعل الصنف يظهر في قائمة النواقص."
                : "The minimum level is what puts the item on the low-stock list."}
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
              <Label>{ar ? "التصنيف" : "Category"}</Label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(c, ar)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "الوحدة" : "Unit"}</Label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {unitLabel(u, ar)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "الحد الأدنى" : "Minimum level"}</Label>
              <Input
                value={minLevel}
                onChange={(e) => setMinLevel(e.target.value)}
                inputMode="decimal"
              />
            </div>
            <div>
              <Label>{ar ? "تكلفة الوحدة" : "Unit cost"}</Label>
              <Input
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                inputMode="decimal"
                disabled={Number(editing?.onHand ?? 0) > 0}
              />
              {Number(editing?.onHand ?? 0) > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {ar
                    ? "متوسط تكلفة الرصيد الموجود، ويتغير مع كل استلام."
                    : "The average cost of the stock on hand; each receipt updates it."}
                </p>
              )}
            </div>
            <div>
              <Label>{ar ? "المخزن الافتراضي" : "Default store"}</Label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">-</option>
                {(locations.data?.data ?? []).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "مركز التكلفة" : "Cost centre"}</Label>
              <select
                value={costCenterId}
                onChange={(e) => setCostCenterId(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">-</option>
                {(costCenters.data?.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => {
                setCreating(false);
                setEditing(null);
              }}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => save.mutate()}
              disabled={save.isPending || !code.trim() || !name.trim()}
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
              {ar ? "استيراد أصناف المخزن" : "Import store items"}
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
                    "/api/inventory/items/template.csv",
                    "store-items-template.csv",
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
