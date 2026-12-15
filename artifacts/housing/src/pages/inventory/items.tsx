/**
 * Inventory · Item master.
 *
 * What the hotel store carries: amenities, cleaning chemicals, linen,
 * engineering spares, F&B consumables, stationery. Each item carries its unit,
 * the minimum the store should hold (which drives the low-stock list) and the
 * store it normally lives in. Quantities are never typed here - they come from
 * the ledger.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw } from "lucide-react";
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
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import {
  apiGet,
  apiSend,
  CATEGORIES,
  money,
  UNITS,
  useActivePropertyId,
  useCostCenters,
  type StoreItem,
  type StoreLocation,
} from "./shared";

export default function StoreItemsPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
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

  const items = useQuery({
    queryKey: ["/api/inventory/items", propertyId, search],
    queryFn: () =>
      apiGet<{ success: boolean; data: StoreItem[] }>(
        `/api/inventory/items?search=${encodeURIComponent(search)}`,
        propertyId,
      ),
    enabled: !!propertyId,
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
      queryClient.invalidateQueries({ queryKey: ["/api/inventory/items"] });
    },
    onError: (err: Error) => toast.error(err.message),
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
        title={ar ? "أصناف المخزن" : "Store items"}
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
          <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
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
                  {ar && item.nameAr ? item.nameAr : item.name}
                </td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {item.category}
                </td>
                <td className="px-4 py-2">{item.unit}</td>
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
                    {c}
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
                    {u}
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
              />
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
    </div>
  );
}
