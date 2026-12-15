/**
 * Restaurant · outlets and menus.
 *
 * The price list behind the POS: the outlets themselves (with the service
 * charge and tax each one applies), the menu categories, and the items with
 * their price and cost. The POS reads this screen, so a price is edited here
 * and nowhere else.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Plus, RefreshCw, UtensilsCrossed } from "lucide-react";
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

const emptyOutlet = {
  code: "",
  nameAr: "",
  nameEn: "",
  kind: "restaurant",
  revenueCentre: "fnb",
  serviceChargePercent: "12",
  taxPercent: "14",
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
  const [itemOpen, setItemOpen] = useState(false);
  const [itemForm, setItemForm] = useState({ ...emptyItem });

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
      apiSend("/api/restaurant/outlets", "POST", outletForm, propertyId),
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
        "/api/restaurant/menu/items",
        "POST",
        {
          ...itemForm,
          outletId: Number(activeOutlet),
          categoryId: itemForm.categoryId ? Number(itemForm.categoryId) : null,
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم حفظ الصنف" : "Item saved");
      setItemOpen(false);
      setItemForm({ ...emptyItem });
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحفظ" : "Could not save")),
  });

  const items = menu.data?.data.items ?? [];
  const categories = menu.data?.data.categories ?? [];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "المطعم ونقاط البيع" : "Restaurant & POS"}
        title={ar ? "القوائم والأسعار" : "Outlets & Menus"}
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
            {can("restaurant", "create") && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setOutletOpen(true)}
                >
                  <Plus className="h-4 w-4 me-2" />
                  {ar ? "منفذ جديد" : "New outlet"}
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
            <span className="ms-2 text-[11px] opacity-70">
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
          <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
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
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">{item.code}</td>
                <td className="p-3 font-medium">
                  {ar ? item.nameAr : item.nameEn}
                </td>
                <td className="p-3 text-muted-foreground">
                  {categories.find((c) => c.id === item.categoryId)?.[
                    ar ? "nameAr" : "nameEn"
                  ] ?? "—"}
                </td>
                <td className="p-3 tabular-nums">{money(item.price)}</td>
                <td className="p-3 tabular-nums text-muted-foreground">
                  {money(item.cost)}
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
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={outletOpen} onOpenChange={setOutletOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{ar ? "منفذ جديد" : "New outlet"}</DialogTitle>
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

      <Dialog open={itemOpen} onOpenChange={setItemOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{ar ? "صنف جديد" : "New item"}</DialogTitle>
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
    </div>
  );
}
