/**
 * Restaurant · outlets and menus.
 *
 * The price list behind the POS: the outlets themselves (with the service
 * charge and tax each one applies), the menu categories, and the items with
 * their price and cost. The POS reads this screen, so a price is edited here
 * and nowhere else.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Upload,
  UtensilsCrossed,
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
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
  OUTLET_KINDS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type MenuCategory,
  type MenuItem,
  type Outlet,
} from "./shared";

import { RecipeDialog, storeName, useStoreOptions } from "./recipe-dialog";

const emptyOutlet = {
  code: "",
  nameAr: "",
  nameEn: "",
  kind: "restaurant",
  revenueCentre: "fnb",
  serviceChargePercent: "12",
  taxPercent: "14",
  storeLocationId: "",
};

const emptyItem = {
  code: "",
  nameAr: "",
  nameEn: "",
  categoryId: "",
  price: "0",
  cost: "0",
  itemKind: "food",
};

export default function RestaurantMenuPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [outletId, setOutletId] = useState("");
  const [outletOpen, setOutletOpen] = useState(false);
  const [outletForm, setOutletForm] = useState({ ...emptyOutlet });
  // null = new outlet, an id = correcting that outlet.
  const [editingOutletId, setEditingOutletId] = useState<number | null>(null);
  const [recipeFor, setRecipeFor] = useState<MenuItem | null>(null);
  const [itemOpen, setItemOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState("");
  const [importPlan, setImportPlan] = useState<any>(null);
  const [importFileName, setImportFileName] = useState("");
  const [itemForm, setItemForm] = useState({ ...emptyItem });
  // null = new item, an id = correcting that item on the menu.
  const [editingItemId, setEditingItemId] = useState<number | null>(null);

  const outlets = useQuery({
    queryKey: ["/api/restaurant/outlets", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Outlet[] }>(
        "/api/restaurant/outlets",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 60_000,
    retry: false,
  });

  const stores =
    useStoreOptions(propertyId, outletOpen).data?.data.stores ?? [];
  const outletRows = outlets.data?.data ?? [];
  const activeOutlet = outletId || String(outletRows[0]?.id ?? "");

  const menu = useQuery({
    queryKey: ["/api/restaurant/menu", propertyId, activeOutlet],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: { categories: MenuCategory[]; items: MenuItem[] };
      }>(`/api/restaurant/menu?outletId=${activeOutlet}`, propertyId),
    enabled: !!propertyId && !!activeOutlet,
    staleTime: 20_000,
    retry: false,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["/api/restaurant"] });

  const saveOutlet = useMutation({
    mutationFn: () =>
      apiSend(
        editingOutletId
          ? `/api/restaurant/outlets/${editingOutletId}`
          : "/api/restaurant/outlets",
        editingOutletId ? "PATCH" : "POST",
        outletForm,
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم حفظ المنفذ" : "Outlet saved");
      setOutletOpen(false);
      setOutletForm({ ...emptyOutlet });
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحفظ" : "Could not save")),
  });

  const saveItem = useMutation({
    mutationFn: () =>
      apiSend(
        editingItemId
          ? `/api/restaurant/menu/items/${editingItemId}`
          : "/api/restaurant/menu/items",
        editingItemId ? "PATCH" : "POST",
        {
          ...itemForm,
          outletId: Number(activeOutlet),
          categoryId: itemForm.categoryId ? Number(itemForm.categoryId) : null,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(
        editingItemId
          ? ar
            ? "تم تحديث الصنف"
            : "Item updated"
          : ar
            ? "تم حفظ الصنف"
            : "Item saved",
      );
      setItemOpen(false);
      setEditingItemId(null);
      setItemForm({ ...emptyItem });
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحفظ" : "Could not save")),
  });

  const base = getApiBaseUrl();
  const download = async (path: string, filename: string) => {
    const url = propertyId
      ? `${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`
      : path;
    const response = await fetch(`${base}${url}`, { credentials: "include" });
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(objectUrl);
  };

  const runImport = useMutation({
    mutationFn: (dryRun: boolean) =>
      apiSend<{ success: boolean; data: any }>(
        "/api/restaurant/menu/items/import",
        "POST",
        { csv: importCsv, outletId: Number(activeOutlet), dryRun },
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
        invalidate();
      }
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الاستيراد" : "Import failed")),
  });

  const items = menu.data?.data.items ?? [];
  const categories = menu.data?.data.categories ?? [];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "المطعم ونقاط البيع" : "Restaurant & POS"}
        title={pageName("menus", ar)}
        subtitle={
          ar
            ? "المنافذ ونسبة الخدمة والضريبة لكل منفذ، ثم الأصناف وأسعارها."
            : "The outlets with the service charge and tax each applies, then the items and their prices."
        }
        actions={
          <>
            <Link href={`/${propertySlug || "all"}/restaurant`}>
              <Button variant="outline" size="sm">
                <UtensilsCrossed className="h-4 w-4 me-2" />
                {ar ? "الصالة" : "POS board"}
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={invalidate}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("restaurant", "manage_menu") && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingOutletId(null);
                    setOutletForm({ ...emptyOutlet });
                    setOutletOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4 me-2" />
                  {ar ? "منفذ جديد" : "New outlet"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!activeOutlet}
                  onClick={() => {
                    const outlet = outletRows.find(
                      (row) => String(row.id) === activeOutlet,
                    );
                    if (!outlet) return;
                    setEditingOutletId(outlet.id);
                    setOutletForm({
                      code: outlet.code,
                      nameAr: outlet.nameAr,
                      nameEn: outlet.nameEn,
                      kind: outlet.kind,
                      revenueCentre: outlet.revenueCentre,
                      serviceChargePercent: outlet.serviceChargePercent,
                      taxPercent: outlet.taxPercent,
                      storeLocationId: outlet.storeLocationId
                        ? String(outlet.storeLocationId)
                        : "",
                    });
                    setOutletOpen(true);
                  }}
                >
                  <Pencil className="h-4 w-4 me-2" />
                  {ar ? "تعديل المنفذ" : "Edit outlet"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    download(
                      `/api/restaurant/menu/items/export.csv?outletId=${activeOutlet}`,
                      `menu-${new Date().toISOString().slice(0, 10)}.csv`,
                    )
                  }
                  disabled={!activeOutlet}
                >
                  <Download className="h-4 w-4 me-2" />
                  {ar ? "تصدير" : "Export"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setImportPlan(null);
                    setImportCsv("");
                    setImportOpen(true);
                  }}
                  disabled={!activeOutlet}
                >
                  <Upload className="h-4 w-4 me-2" />
                  {ar ? "استيراد" : "Import"}
                </Button>
                <Button
                  size="sm"
                  onClick={() => setItemOpen(true)}
                  disabled={!activeOutlet}
                >
                  <Plus className="h-4 w-4 me-2" />
                  {ar ? "صنف جديد" : "New item"}
                </Button>
              </>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {outletRows.map((outlet) => (
          <Button
            key={outlet.id}
            variant={String(outlet.id) === activeOutlet ? "default" : "outline"}
            size="sm"
            onClick={() => setOutletId(String(outlet.id))}
          >
            {ar ? outlet.nameAr : outlet.nameEn}
            <span className="ms-2 text-xs opacity-70">
              {Number(outlet.serviceChargePercent)}% /{" "}
              {Number(outlet.taxPercent)}%
            </span>
          </Button>
        ))}
        {outletRows.length === 0 && !outlets.isLoading && (
          <span className="text-[12.5px] text-muted-foreground">
            {ar
              ? "ابدأ بمنفذ: المطعم، البار، خدمة الغرف."
              : "Start with an outlet: the restaurant, the bar, room service."}
          </span>
        )}
      </div>

      <TableShell
        loading={menu.isLoading}
        isEmpty={items.length === 0}
        skeletonRows={5}
        empty={
          <EmptyState
            title={ar ? "لا توجد أصناف" : "No items yet"}
            description={
              ar
                ? "أضف أصناف المنفذ بأسعارها، ثم تُباع من شاشة الصالة."
                : "Add this outlet's items with their prices, and the POS will sell them."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
              <th className="p-3 text-start">{ar ? "الصنف" : "Item"}</th>
              <th className="p-3 text-start w-40">
                {ar ? "التصنيف" : "Category"}
              </th>
              <th className="p-3 text-start w-24">{ar ? "السعر" : "Price"}</th>
              <th className="p-3 text-start w-24">{ar ? "التكلفة" : "Cost"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "متاح" : "Available"}
              </th>
              {can("restaurant", "manage_menu") && (
                <th className="p-3 text-start w-36">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{item.code}</td>
                {/* Both names, so a rename in the other language shows up. */}
                <td className="p-3">
                  <div className="font-medium">
                    {ar
                      ? item.nameAr || item.nameEn
                      : item.nameEn || item.nameAr}
                  </div>
                  {(ar ? item.nameEn : item.nameAr) && (
                    <div className="text-[11px] text-muted-foreground">
                      {ar ? item.nameEn : item.nameAr}
                    </div>
                  )}
                </td>
                <td className="p-3 text-muted-foreground">
                  {categories.find((c) => c.id === item.categoryId)?.[
                    ar ? "nameAr" : "nameEn"
                  ] ?? "—"}
                </td>
                <td className="p-3 tabular-nums">{money(item.price)}</td>
                <td className="p-3 tabular-nums text-muted-foreground">
                  {money(item.recipeCost ?? item.cost)}
                  {item.recipeCost !== null && Number(item.price) > 0 && (
                    <div className="text-[11px]">
                      {(
                        (Number(item.recipeCost) / Number(item.price)) *
                        100
                      ).toFixed(0)}
                      % {ar ? "بالوصفة" : "by recipe"}
                    </div>
                  )}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={item.isAvailable ? "active" : "inactive"}
                    label={
                      item.isAvailable
                        ? ar
                          ? "متاح"
                          : "Available"
                        : ar
                          ? "غير متاح"
                          : "Unavailable"
                    }
                  />
                </td>
                {can("restaurant", "manage_menu") && (
                  <td className="p-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRecipeFor(item)}
                    >
                      {ar ? "الوصفة" : "Recipe"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={ar ? "تعديل" : "Edit"}
                      onClick={() => {
                        setEditingItemId(item.id);
                        setItemForm({
                          code: item.code,
                          nameAr: item.nameAr ?? "",
                          nameEn: item.nameEn ?? "",
                          categoryId: item.categoryId
                            ? String(item.categoryId)
                            : "",
                          price: String(item.price ?? "0"),
                          cost: String(item.cost ?? "0"),
                          itemKind: item.itemKind ?? "food",
                        });
                        setItemOpen(true);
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

      <Dialog open={outletOpen} onOpenChange={setOutletOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingOutletId
                ? ar
                  ? "تعديل المنفذ"
                  : "Edit outlet"
                : ar
                  ? "منفذ جديد"
                  : "New outlet"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "نسبة الخدمة والضريبة هنا تُطبق على كل فاتورة في هذا المنفذ."
                : "The service charge and tax here apply to every check in this outlet."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                disabled={!!editingOutletId}
                value={outletForm.code}
                onChange={(e) =>
                  setOutletForm({ ...outletForm, code: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={outletForm.kind}
                onChange={(e) =>
                  setOutletForm({ ...outletForm, kind: e.target.value })
                }
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                {Object.entries(OUTLET_KINDS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={outletForm.nameAr}
                onChange={(e) =>
                  setOutletForm({ ...outletForm, nameAr: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالإنجليزية" : "English name"}</Label>
              <Input
                value={outletForm.nameEn}
                onChange={(e) =>
                  setOutletForm({ ...outletForm, nameEn: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "خدمة %" : "Service %"}</Label>
              <Input
                type="number"
                value={outletForm.serviceChargePercent}
                onChange={(e) =>
                  setOutletForm({
                    ...outletForm,
                    serviceChargePercent: e.target.value,
                  })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "ضريبة %" : "Tax %"}</Label>
              <Input
                type="number"
                value={outletForm.taxPercent}
                onChange={(e) =>
                  setOutletForm({ ...outletForm, taxPercent: e.target.value })
                }
              />
            </div>
            <div className="col-span-2 space-y-1">
              <Label htmlFor="outlet-store">
                {ar ? "المبيعات تتخصم من مخزن" : "Sales are taken from"}
              </Label>
              <select
                id="outlet-store"
                value={outletForm.storeLocationId}
                onChange={(e) =>
                  setOutletForm({
                    ...outletForm,
                    storeLocationId: e.target.value,
                  })
                }
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="">
                  {ar
                    ? "لا تتخصم من المخزون"
                    : "No store; stock is not touched"}
                </option>
                {stores.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.code} · {storeName(store, ar)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {ar
                  ? "كل فاتورة تتقفل بتخصم مكونات وصفاتها من المخزن ده."
                  : "Settling a check takes its recipes' ingredients out of this store."}
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOutletOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => saveOutlet.mutate()}
              disabled={saveOutlet.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={itemOpen}
        onOpenChange={(v) => {
          setItemOpen(v);
          if (!v) setEditingItemId(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingItemId
                ? ar
                  ? "تعديل الصنف"
                  : "Edit item"
                : ar
                  ? "صنف جديد"
                  : "New item"}
            </DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>{ar ? "الكود" : "Code"}</Label>
              <Input
                value={itemForm.code}
                onChange={(e) =>
                  setItemForm({ ...itemForm, code: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "التصنيف" : "Category"}</Label>
              <select
                value={itemForm.categoryId}
                onChange={(e) =>
                  setItemForm({ ...itemForm, categoryId: e.target.value })
                }
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="">{ar ? "بدون" : "None"}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {ar ? category.nameAr : category.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالعربية" : "Arabic name"}</Label>
              <Input
                value={itemForm.nameAr}
                onChange={(e) =>
                  setItemForm({ ...itemForm, nameAr: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الاسم بالإنجليزية" : "English name"}</Label>
              <Input
                value={itemForm.nameEn}
                onChange={(e) =>
                  setItemForm({ ...itemForm, nameEn: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "السعر" : "Price"}</Label>
              <Input
                type="number"
                value={itemForm.price}
                onChange={(e) =>
                  setItemForm({ ...itemForm, price: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label>{ar ? "التكلفة" : "Cost"}</Label>
              <Input
                type="number"
                value={itemForm.cost}
                onChange={(e) =>
                  setItemForm({ ...itemForm, cost: e.target.value })
                }
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setItemOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => saveItem.mutate()}
              disabled={saveItem.isPending}
            >
              {ar ? "حفظ" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {recipeFor && (
        <RecipeDialog
          ar={ar}
          propertyId={propertyId}
          item={recipeFor}
          onClose={() => setRecipeFor(null)}
        />
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{ar ? "استيراد قائمة" : "Import a menu"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "نزّل القالب، املأه، ثم ارفعه. كل تصنيف مكتوب في الملف يُنشأ تلقائياً إن لم يكن موجوداً."
                : "Download the template, fill it in, then upload it. A category named in the file is created if it does not exist yet."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/restaurant/menu/items/template.csv",
                    "menu-template.csv",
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
