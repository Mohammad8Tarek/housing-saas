/**
 * Restaurant · one check.
 *
 * The line items on the left, the bill on the right. Adding a line copies the
 * menu item's name and price onto the check; voiding a line keeps it visible
 * but out of the total. Settling takes the payment method and closes the check,
 * which frees its table.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, Plus, Printer, RefreshCw, Trash2 } from "lucide-react";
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
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { warnIfNotPosted } from "@/lib/ledger-toast";
import { usePrintDocument } from "@/lib/use-print-document";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import { checkDocument } from "./check-document";
import {
  CHECK_STATUS_LABELS,
  PAYMENT_METHODS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type CheckLine,
  type MenuItem,
  type Outlet,
} from "./shared";

type CheckDetail = {
  check: {
    id: number;
    checkNumber: string | null;
    outletId: number;
    tableId: number | null;
    serviceKind: string;
    guests: number;
    memberId: number | null;
    roomLabel: string;
    waiterName: string;
    status: string;
    subtotal: string;
    discountAmount: string;
    serviceCharge: string;
    taxAmount: string;
    total: string;
    paymentMethod: string;
    openedAt: string;
    settledAt: string | null;
  };
  outlet: Outlet | null;
  items: CheckLine[];
};

export default function RestaurantCheckPage() {
  const params = useParams<{ id: string }>();
  const checkId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const print = usePrintDocument();
  const queryClient = useQueryClient();

  const [addOpen, setAddOpen] = useState(false);
  const [menuItemId, setMenuItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [settleOpen, setSettleOpen] = useState(false);
  const [method, setMethod] = useState("cash");
  const [folioId, setFolioId] = useState("");

  const detail = useQuery({
    queryKey: ["/api/restaurant/checks", propertyId, checkId],
    queryFn: () =>
      apiGet<{ success: boolean; data: CheckDetail }>(
        `/api/restaurant/checks/${checkId}`,
        propertyId,
      ),
    enabled: !!propertyId && Number.isFinite(checkId),
    staleTime: 5_000,
    retry: false,
  });

  const outletId = detail.data?.data?.check.outletId;

  const menu = useQuery({
    queryKey: ["/api/restaurant/menu", propertyId, outletId],
    queryFn: () =>
      apiGet<{ success: boolean; data: { items: MenuItem[] } }>(
        `/api/restaurant/menu?outletId=${outletId}`,
        propertyId,
      ),
    enabled: !!propertyId && !!outletId && addOpen,
    staleTime: 60_000,
    retry: false,
  });

  const folios = useQuery({
    queryKey: ["/api/restaurant/open-folios", propertyId],
    queryFn: () =>
      apiGet<{
        data: { id: number; guestName: string; roomType: string }[];
      }>("/api/restaurant/open-folios", propertyId),
    enabled: !!propertyId && settleOpen && method === "room_charge",
    staleTime: 10_000,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["/api/restaurant"] });

  const addLine = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/restaurant/checks/${checkId}/items`,
        "POST",
        { menuItemId: Number(menuItemId), quantity: Number(quantity || 1) },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تمت الإضافة" : "Added");
      setAddOpen(false);
      setMenuItemId("");
      setQuantity("1");
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الإضافة" : "Could not add")),
  });

  const voidLine = useMutation({
    mutationFn: (lineId: number) =>
      apiSend(
        `/api/restaurant/checks/${checkId}/items/${lineId}`,
        "PATCH",
        { status: "void" },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم الإلغاء" : "Voided");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const settle = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/restaurant/checks/${checkId}/settle`,
        "POST",
        {
          paymentMethod: method,
          folioId: method === "room_charge" ? Number(folioId) : undefined,
        },
        propertyId,
      ),
    onSuccess: (res: any) => {
      toast.success(ar ? "تم الحساب" : "Check settled");
      warnIfNotPosted(res, ar);
      setSettleOpen(false);
      invalidate();
    },
    onError: (err: any) =>
      toast.error(err?.message || (ar ? "فشل الحساب" : "Could not settle")),
  });

  const voidCheck = useMutation({
    mutationFn: () =>
      apiSend(`/api/restaurant/checks/${checkId}/void`, "POST", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم إلغاء الفاتورة" : "Check voided");
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const data = detail.data?.data;

  if (detail.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar ? "الفاتورة غير موجودة." : "Check not found."}
        </p>
        <Link href={`/${propertySlug || "all"}/restaurant`}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "رجوع للصالة" : "Back to the board"}
          </Button>
        </Link>
      </div>
    );
  }

  const { check, outlet, items } = data;
  const liveItems = items.filter((i) => i.status !== "void");
  const menuItems = (menu.data?.data.items ?? []).filter((i) => i.isAvailable);

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar ? "المطعم ونقاط البيع / الصالة" : "Restaurant & POS / Board"
        }
        title={check.checkNumber ?? `#${check.id}`}
        subtitle={[
          ar ? outlet?.nameAr : outlet?.nameEn,
          check.roomLabel,
          `${check.guests} ${ar ? "أغطية" : "covers"}`,
          check.waiterName,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Link href={`/${propertySlug || "all"}/restaurant`}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "الصالة" : "Board"}
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={invalidate}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void print((ar) => checkDocument(check, outlet, items, ar))
              }
            >
              <Printer className="h-4 w-4 me-2" />
              {ar ? "طباعة" : "Print"}
            </Button>
            {can("restaurant", "create") && check.status === "open" && (
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4 me-2" />
                {ar ? "إضافة صنف" : "Add item"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-border bg-card">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="p-3 text-start">{ar ? "الصنف" : "Item"}</th>
                <th className="p-3 text-start w-20">{ar ? "الكمية" : "Qty"}</th>
                <th className="p-3 text-start w-24">
                  {ar ? "السعر" : "Price"}
                </th>
                <th className="p-3 text-start w-28">
                  {ar ? "الإجمالي" : "Line"}
                </th>
                <th className="p-3 text-start w-20" />
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="p-4 text-[12.5px] text-muted-foreground"
                  >
                    {ar ? "لا توجد أصناف بعد." : "No lines yet."}
                  </td>
                </tr>
              )}
              {items.map((line) => (
                <tr
                  key={line.id}
                  className={`border-t border-border ${
                    line.status === "void" ? "opacity-50 line-through" : ""
                  }`}
                >
                  <td className="p-3">{ar ? line.nameAr : line.nameEn}</td>
                  <td className="p-3 tabular-nums">{Number(line.quantity)}</td>
                  <td className="p-3 tabular-nums">{money(line.unitPrice)}</td>
                  <td className="p-3 tabular-nums">{money(line.lineTotal)}</td>
                  <td className="p-3">
                    {can("restaurant", "void_item") &&
                      check.status === "open" &&
                      line.status !== "void" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => voidLine.mutate(line.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">
              {ar ? "الحساب" : "The bill"}
            </h2>
            <StatusChip
              status={check.status === "open" ? "pending" : "approved"}
              label={
                (CHECK_STATUS_LABELS[check.status] ?? CHECK_STATUS_LABELS.open)[
                  ar ? "ar" : "en"
                ]
              }
            />
          </div>
          <dl className="space-y-1 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "المجموع" : "Subtotal"}
              </dt>
              <dd className="tabular-nums">{money(check.subtotal)}</dd>
            </div>
            {Number(check.discountAmount) > 0 && (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  {ar ? "خصم العضوية" : "Member discount"}
                </dt>
                <dd className="tabular-nums">-{money(check.discountAmount)}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "خدمة" : "Service"} (
                {Number(outlet?.serviceChargePercent ?? 0)}%)
              </dt>
              <dd className="tabular-nums">{money(check.serviceCharge)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "ضريبة" : "Tax"} ({Number(outlet?.taxPercent ?? 0)}%)
              </dt>
              <dd className="tabular-nums">{money(check.taxAmount)}</dd>
            </div>
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-[15px] font-semibold">
              <dt>{ar ? "الإجمالي" : "Total"}</dt>
              <dd className="tabular-nums">{money(check.total)}</dd>
            </div>
          </dl>

          {check.status === "open" && (
            <div className="mt-4 space-y-2">
              {can("restaurant", "settle") && (
                <Button className="w-full" onClick={() => setSettleOpen(true)}>
                  {ar ? "حساب الفاتورة" : "Settle"}
                </Button>
              )}
            </div>
          )}
          {check.status === "settled" && (
            <p className="mt-3 text-[12.5px] text-muted-foreground">
              {ar ? "طريقة الدفع: " : "Paid by: "}
              {
                (PAYMENT_METHODS[check.paymentMethod] ?? PAYMENT_METHODS.cash)[
                  ar ? "ar" : "en"
                ]
              }
            </p>
          )}
          {check.status !== "void" && can("restaurant", "void_check") && (
            <Button
              variant="ghost"
              className="mt-2 w-full text-destructive"
              disabled={voidCheck.isPending}
              onClick={() => {
                if (
                  check.status === "open" ||
                  window.confirm(
                    ar
                      ? "الفاتورة متحصلة. إلغاؤها هيعكس قيدها ويشيلها من حساب النزيل. تكمل؟"
                      : "This check is settled. Voiding it reverses its entry and takes it off the guest's bill. Continue?",
                  )
                )
                  voidCheck.mutate();
              }}
            >
              {ar ? "إلغاء الفاتورة" : "Void check"}
            </Button>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            {liveItems.length} {ar ? "صنف" : "lines"}
          </p>
        </div>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{ar ? "إضافة صنف" : "Add an item"}</DialogTitle>
            <DialogDescription>
              {ar
                ? "السعر يُنسخ على الفاتورة الآن، فلا يتغير بعد ذلك."
                : "The price is copied onto the check now, so a later menu change cannot move this bill."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>{ar ? "الصنف" : "Item"}</Label>
              <select
                value={menuItemId}
                onChange={(e) => setMenuItemId(e.target.value)}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="">{ar ? "اختر" : "Choose"}</option>
                {menuItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {(ar ? item.nameAr : item.nameEn) +
                      ` · ${money(item.price)}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>{ar ? "الكمية" : "Quantity"}</Label>
              <Input
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => addLine.mutate()}
              disabled={!menuItemId || addLine.isPending}
            >
              {ar ? "إضافة" : "Add"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={settleOpen} onOpenChange={setSettleOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {ar ? "حساب الفاتورة" : "Settle the check"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-1">
            <Label>{ar ? "طريقة الدفع" : "Payment method"}</Label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
            >
              {Object.entries(PAYMENT_METHODS)
                .filter(
                  ([key]) =>
                    key !== "complimentary" ||
                    can("restaurant", "complimentary"),
                )
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
            </select>
          </div>
          {method === "room_charge" && (
            <div className="space-y-1">
              <Label>{ar ? "حساب النزيل" : "Guest folio"}</Label>
              <select
                value={folioId}
                onChange={(e) => setFolioId(e.target.value)}
                className="h-9 w-full rounded-md border bg-card px-3 text-[12.5px]"
              >
                <option value="">
                  {folios.isLoading
                    ? ar
                      ? "جارٍ التحميل…"
                      : "Loading…"
                    : (folios.data?.data.length ?? 0) === 0
                      ? ar
                        ? "لا يوجد حساب نزيل مفتوح"
                        : "No open guest folio"
                      : ar
                        ? "اختر"
                        : "Choose"}
                </option>
                {(folios.data?.data ?? []).map((folio) => (
                  <option key={folio.id} value={folio.id}>
                    {[`#${folio.id}`, folio.guestName, folio.roomType]
                      .filter(Boolean)
                      .join(" · ")}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="ghost" onClick={() => setSettleOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => settle.mutate()}
              disabled={
                settle.isPending || (method === "room_charge" && !folioId)
              }
            >
              {ar ? "تحصيل" : "Settle"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
