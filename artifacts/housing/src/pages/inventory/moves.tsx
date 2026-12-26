/**
 * Inventory · Stock ledger.
 *
 * One row per movement, with the balance it produced - a bank statement for the
 * store. From here the storekeeper issues consumables to a department, returns
 * what was not used, corrects the system after a count, and moves stock between
 * stores. Receipts arrive here on their own: a goods receipt in procurement
 * posts the lines that are linked to a store item.
 */
import { pageName } from "@/config/page-names";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeftRight, Download, Plus, RefreshCw } from "lucide-react";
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
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  apiSend,
  money,
  MOVE_KIND_LABELS,
  shortUnit,
  useActivePropertyId,
  type StockMove,
  type StoreItem,
  type StoreLocation,
  refusedByBooks,
  type LedgerAnswer,
} from "./shared";

const MANUAL_KINDS = ["issue", "return", "adjustment", "receipt"] as const;

export default function StockLedgerPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [kind, setKind] = useState("all");

  // The ledger exports with whatever filter is on screen: the file is the same
  // view the person is looking at, not a different one.
  const exportLedger = async () => {
    const params = new URLSearchParams();
    if (propertyId) params.set("propertyId", String(propertyId));
    if (kind !== "all") params.set("kind", kind);
    const res = await fetch(`/api/inventory/moves/export.csv?${params}`, {
      credentials: "include",
    });
    if (!res.ok) {
      let message = "";
      try {
        const body = await res.json();
        message = body?.message || body?.error || "";
      } catch {
        // Not JSON: the fallback below is enough.
      }
      toast.error(
        message ||
          (ar ? "تعذّر تصدير سجل الحركة" : "Could not export the ledger"),
      );
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "stock-ledger.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  const [open, setOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);

  const [itemId, setItemId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [moveKind, setMoveKind] = useState<string>("issue");
  const [quantity, setQuantity] = useState("1");
  const [unitCost, setUnitCost] = useState("");
  const [department, setDepartment] = useState("");
  const [notes, setNotes] = useState("");

  const [toLocationId, setToLocationId] = useState("");

  const moves = useQuery({
    queryKey: ["/api/inventory/moves", propertyId, kind],
    queryFn: () =>
      apiGet<{ success: boolean; data: StockMove[] }>(
        `/api/inventory/moves?limit=200${kind !== "all" ? `&kind=${kind}` : ""}`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 15_000,
    retry: false,
  });

  const items = useQuery({
    queryKey: ["/api/inventory/items", propertyId, ""],
    queryFn: () =>
      apiGet<{ success: boolean; data: StoreItem[] }>(
        "/api/inventory/items",
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 60_000,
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

  // Receiving, issuing and correcting the count are separate trusts.
  const kinds = MANUAL_KINDS.filter((k) =>
    can(
      "inventory",
      k === "issue" ? "issue" : k === "adjustment" ? "adjust" : "receive",
    ),
  );

  const rows = moves.data?.data ?? [];
  const itemList = items.data?.data ?? [];
  const locationList = locations.data?.data ?? [];

  const selectedItem = useMemo(
    () => itemList.find((i) => String(i.id) === itemId),
    [itemList, itemId],
  );

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["/api/inventory/moves"] });
    queryClient.invalidateQueries({ queryKey: ["/api/inventory/stock"] });
    queryClient.invalidateQueries({ queryKey: ["/api/inventory/summary"] });
    queryClient.invalidateQueries({ queryKey: ["/api/inventory/items"] });
    queryClient.invalidateQueries({ queryKey: ["/api/inventory/books"] });
  }

  const post = useMutation({
    mutationFn: () =>
      apiSend<LedgerAnswer>(
        "/api/inventory/moves",
        "POST",
        {
          itemId: Number(itemId),
          locationId: Number(locationId),
          kind: moveKind,
          quantity: Number(quantity) || 0,
          ...(moveKind === "receipt" &&
            unitCost.trim() && { unitCost: Number(unitCost) }),
          department: department.trim(),
          notes: notes.trim(),
        },
        propertyId,
      ),
    onSuccess: (res) => {
      toast.success(ar ? "تم تسجيل الحركة" : "Movement posted");
      const refused = refusedByBooks(res, ar);
      if (refused) toast.warning(refused);
      setOpen(false);
      setQuantity("1");
      setUnitCost("");
      setNotes("");
      refresh();
    },
    onError: (err: any) =>
      toast.error(
        (ar && err?.data?.messageAr) ||
          err?.message ||
          (ar ? "فشل تسجيل الحركة" : "Could not post the movement"),
      ),
  });

  const transfer = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/inventory/transfers",
        "POST",
        {
          itemId: Number(itemId),
          fromLocationId: Number(locationId),
          toLocationId: Number(toLocationId),
          quantity: Number(quantity) || 0,
          notes: notes.trim(),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم التحويل" : "Transfer posted");
      setTransferOpen(false);
      setQuantity("1");
      setNotes("");
      refresh();
    },
    onError: (err: any) =>
      toast.error(
        (ar && err?.data?.messageAr) ||
          err?.message ||
          (ar ? "فشل التحويل" : "Could not transfer"),
      ),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={ar ? "المخزن" : "Store"}
        title={pageName("stockLedger", ar)}
        subtitle={
          ar
            ? "كل حركة في سطر، بالرصيد الناتج عنها."
            : "Every movement on its own row, with the balance it produced."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => moves.refetch()}
              disabled={moves.isFetching}
            >
              <RefreshCw className="w-4 h-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("inventory", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={exportLedger}
                disabled={!propertyId}
              >
                <Download className="w-4 h-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
            {can("inventory", "transfer") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setTransferOpen(true)}
              >
                <ArrowLeftRight className="w-4 h-4 me-2" />
                {ar ? "تحويل بين مخازن" : "Transfer"}
              </Button>
            )}
            {kinds.length > 0 && (
              <Button
                size="sm"
                onClick={() => {
                  setMoveKind(kinds.includes("issue") ? "issue" : kinds[0]);
                  setOpen(true);
                }}
              >
                <Plus className="w-4 h-4 me-2" />
                {ar ? "حركة جديدة" : "New movement"}
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setKind("all")}
          className={`rounded-lg border px-3 py-2 text-[12.5px] ${
            kind === "all"
              ? "border-primary/40 bg-primary/10 text-foreground"
              : "border-border bg-card text-muted-foreground hover:bg-muted"
          }`}
        >
          {ar ? "الكل" : "All"}
        </button>
        {Object.entries(MOVE_KIND_LABELS).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setKind(key)}
            className={`rounded-lg border px-3 py-2 text-[12.5px] ${
              kind === key
                ? "border-primary/40 bg-primary/10 text-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-muted"
            }`}
          >
            {ar ? label.ar : label.en}
          </button>
        ))}
      </div>

      <TableShell
        loading={moves.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={8}
        empty={
          <EmptyState
            title={ar ? "لا توجد حركات بعد" : "No movements yet"}
            description={
              ar
                ? "استلم بضاعة من أمر شراء أو سجّل صرفاً ليظهر هنا."
                : "Receive goods on a purchase order, or post an issue, and it appears here."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-start px-4 py-2">{ar ? "الرقم" : "No."}</th>
              <th className="text-start px-4 py-2">
                {ar ? "التاريخ" : "Date"}
              </th>
              <th className="text-start px-4 py-2">{ar ? "الصنف" : "Item"}</th>
              <th className="text-start px-4 py-2">
                {ar ? "المخزن" : "Store"}
              </th>
              <th className="text-start px-4 py-2">{ar ? "النوع" : "Kind"}</th>
              <th className="text-end px-4 py-2">{ar ? "الكمية" : "Qty"}</th>
              <th className="text-end px-4 py-2">
                {ar ? "الرصيد" : "Balance"}
              </th>
              <th className="text-end px-4 py-2">{ar ? "القيمة" : "Value"}</th>
              <th className="text-start px-4 py-2">
                {ar ? "المستند" : "Document"}
              </th>
              <th className="text-start px-4 py-2">
                {ar ? "القيد" : "Journal entry"}
              </th>
              <th className="text-start px-4 py-2">{ar ? "بواسطة" : "By"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const qty = Number(row.quantity);
              return (
                <tr key={row.id} className="border-t">
                  <td className="px-4 py-2 font-mono text-xs">
                    {row.moveNumber ?? row.id}
                  </td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">
                    {formatDate(row.movedAt)}
                  </td>
                  {/* The item and the store the movement was posted against,
                      one click away, filtered to that item. */}
                  <td className="px-4 py-2">
                    <Link
                      href={`/${propertySlug || "all"}/inventory/items?search=${encodeURIComponent(row.itemCode ?? "")}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {ar && row.itemNameAr ? row.itemNameAr : row.itemName}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {row.itemCode}
                    </div>
                  </td>
                  <td className="px-4 py-2 text-xs">
                    <Link
                      href={`/${propertySlug || "all"}/inventory/locations`}
                      className="text-primary hover:underline"
                    >
                      {ar && row.locationNameAr
                        ? row.locationNameAr
                        : row.locationName}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {ar
                      ? (MOVE_KIND_LABELS[row.kind]?.ar ?? row.kind)
                      : (MOVE_KIND_LABELS[row.kind]?.en ?? row.kind)}
                  </td>
                  <td
                    className={`px-4 py-2 text-end font-mono ${
                      qty < 0
                        ? "text-status-rejected-text"
                        : "text-status-approved-text"
                    }`}
                  >
                    {qty > 0 ? "+" : ""}
                    {qty} {shortUnit(row.unit, ar)}
                  </td>
                  <td className="px-4 py-2 text-end font-mono">
                    {Number(row.balanceAfter)}
                  </td>
                  <td className="px-4 py-2 text-end font-mono">
                    {money(row.value)}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {row.referenceNumber || "-"}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">
                    {row.entryNo || "-"}
                  </td>
                  <td className="px-4 py-2 text-xs">{row.createdByName}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableShell>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{ar ? "حركة مخزون" : "Stock movement"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "الصرف والمرتجع يحتاجان رصيداً كافياً في المخزن."
                : "An issue or a transfer needs enough stock in the store."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <Label>{ar ? "الصنف" : "Item"}</Label>
              <select
                value={itemId}
                onChange={(e) => {
                  setItemId(e.target.value);
                  const item = itemList.find(
                    (i) => String(i.id) === e.target.value,
                  );
                  if (item?.defaultLocationId) {
                    setLocationId(String(item.defaultLocationId));
                  }
                }}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">-</option>
                {itemList.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.code} · {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "المخزن" : "Store"}</Label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">-</option>
                {locationList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {ar && l.nameAr ? l.nameAr : l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "النوع" : "Kind"}</Label>
              <select
                value={moveKind}
                onChange={(e) => setMoveKind(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {ar ? MOVE_KIND_LABELS[k].ar : MOVE_KIND_LABELS[k].en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>
                {ar ? "الكمية" : "Quantity"}
                {selectedItem ? ` (${shortUnit(selectedItem.unit, ar)})` : ""}
              </Label>
              <Input
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                inputMode="decimal"
              />
            </div>
            {moveKind === "receipt" && (
              <div>
                <Label>{ar ? "تكلفة الوحدة" : "Unit cost"}</Label>
                <Input
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  inputMode="decimal"
                  placeholder={String(Number(selectedItem?.unitCost ?? 0))}
                />
              </div>
            )}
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
            <Button variant="outline" onClick={() => setOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => post.mutate()}
              disabled={
                post.isPending || !itemId || !locationId || !Number(quantity)
              }
            >
              {ar ? "تسجيل" : "Post"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {ar ? "تحويل بين مخازن" : "Transfer between stores"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "يُسجَّل صادر من مخزن ووارد إلى آخر في نفس اللحظة."
                : "Posts an out of one store and an in to the other in one go."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <Label>{ar ? "الصنف" : "Item"}</Label>
              <select
                value={itemId}
                onChange={(e) => {
                  setItemId(e.target.value);
                  const item = itemList.find(
                    (i) => String(i.id) === e.target.value,
                  );
                  if (item?.defaultLocationId) {
                    setLocationId(String(item.defaultLocationId));
                  }
                }}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">-</option>
                {itemList.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.code} · {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "من مخزن" : "From store"}</Label>
              <select
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">-</option>
                {locationList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {ar && l.nameAr ? l.nameAr : l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "إلى مخزن" : "To store"}</Label>
              <select
                value={toLocationId}
                onChange={(e) => setToLocationId(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="">-</option>
                {locationList.map((l) => (
                  <option key={l.id} value={l.id}>
                    {ar && l.nameAr ? l.nameAr : l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{ar ? "الكمية" : "Quantity"}</Label>
              <Input
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                inputMode="decimal"
              />
            </div>
            <div>
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setTransferOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => transfer.mutate()}
              disabled={
                transfer.isPending ||
                !itemId ||
                !locationId ||
                !toLocationId ||
                !Number(quantity)
              }
            >
              {ar ? "تحويل" : "Transfer"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
