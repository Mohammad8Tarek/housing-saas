/**
 * Procurement · Supplier invoices and payments.
 *
 * The payables list: what the property owes each supplier, how much of it has
 * been paid, and the payment rows behind that number. An invoice is only here
 * because something was received against an order.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Search } from "lucide-react";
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
import { TableSkeleton } from "@/components/ui/page-states";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  apiSend,
  money,
  StatusBadge,
  useActivePropertyId,
} from "./shared";

type InvoiceRow = {
  id: number;
  invoiceNumber: string;
  supplierName: string;
  orderNumber: string | null;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  totalAmount: string;
  paidAmount: string;
  status: string;
};

export default function SupplierInvoicesPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [payFor, setPayFor] = useState<InvoiceRow | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");

  const invoices = useQuery({
    queryKey: ["/api/procurement/invoices", propertyId, status, search],
    queryFn: () =>
      apiGet<{ success: boolean; data: InvoiceRow[] }>(
        `/api/procurement/invoices?limit=100&status=${status}&search=${encodeURIComponent(
          search,
        )}`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/procurement/invoices/${payFor?.id}/payments`,
        "POST",
        { amount: Number(amount || 0), method, reference: reference || null },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل الدفعة" : "Payment recorded");
      setPayFor(null);
      setAmount("");
      setReference("");
      queryClient.invalidateQueries({ queryKey: ["/api/procurement"] });
    },
    onError: (err: any) =>
      toast.error(
        err?.message || (ar ? "تعذر تسجيل الدفعة" : "Failed to record"),
      ),
  });

  const rows = invoices.data?.data ?? [];
  const canEdit = can("procurement", "edit");

  const balance = (row: InvoiceRow) =>
    Number(row.totalAmount) - Number(row.paidAmount);

  return (
    <div className="p-4 md:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            {ar ? "فواتير الموردين" : "Supplier Invoices"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {ar
              ? "ما يستحقه كل مورد، وما تم دفعه، وكلها مرتبطة بأمر الشراء."
              : "What each supplier is owed, what has been paid, linked to the order."}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            queryClient.invalidateQueries({ queryKey: ["/api/procurement"] })
          }
        >
          <RefreshCw className="h-4 w-4 me-2" />
          {ar ? "تحديث" : "Refresh"}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              ar ? "ابحث برقم الفاتورة أو المورد" : "Search invoice or supplier"
            }
            className="ps-9 w-64"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="all">{ar ? "كل الحالات" : "All statuses"}</option>
          <option value="recorded">{ar ? "مسجلة" : "Recorded"}</option>
          <option value="partially_paid">
            {ar ? "مدفوعة جزئياً" : "Part paid"}
          </option>
          <option value="paid">{ar ? "مدفوعة" : "Paid"}</option>
        </select>
      </div>

      <div className="rounded-xl border bg-card overflow-hidden">
        {invoices.isLoading ? (
          <TableSkeleton rows={6} />
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            {ar
              ? "لا توجد فواتير. سجّل فاتورة من أمر شراء تم استلامه."
              : "No invoices yet. Record one from a received order."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-fixed">
              <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3 text-start w-36">
                    {ar ? "الفاتورة" : "Invoice"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "المورد" : "Supplier"}
                  </th>
                  <th className="p-3 text-start w-28">
                    {ar ? "الأمر" : "Order"}
                  </th>
                  <th className="p-3 text-start w-28">
                    {ar ? "التاريخ" : "Date"}
                  </th>
                  <th className="p-3 text-end w-28">
                    {ar ? "الإجمالي" : "Total"}
                  </th>
                  <th className="p-3 text-end w-28">
                    {ar ? "المتبقي" : "Balance"}
                  </th>
                  <th className="p-3 text-start w-32">
                    {ar ? "الحالة" : "Status"}
                  </th>
                  <th className="p-3 text-start w-32" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t hover:bg-muted/20">
                    <td className="p-3 font-mono text-xs truncate">
                      {row.invoiceNumber}
                    </td>
                    <td className="p-3 truncate">{row.supplierName}</td>
                    <td className="p-3 font-mono text-xs">
                      {row.orderNumber ?? "—"}
                    </td>
                    <td className="p-3 text-xs">
                      {row.invoiceDate ? formatDate(row.invoiceDate) : "—"}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {money(row.totalAmount, row.currency)}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {money(balance(row), row.currency)}
                    </td>
                    <td className="p-3">
                      <StatusBadge status={row.status} ar={ar} />
                    </td>
                    <td className="p-3">
                      {canEdit && row.status !== "paid" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setAmount(String(balance(row)));
                            setPayFor(row);
                          }}
                        >
                          {ar ? "دفعة" : "Pay"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={!!payFor} onOpenChange={(open) => !open && setPayFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "تسجيل دفعة" : "Record payment"} — {payFor?.invoiceNumber}
            </DialogTitle>
            <DialogDescription>
              {ar ? "المتبقي" : "Balance"}:{" "}
              {money(
                Number(payFor?.totalAmount ?? 0) -
                  Number(payFor?.paidAmount ?? 0),
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>{ar ? "المبلغ" : "Amount"}</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div>
              <Label>{ar ? "طريقة الدفع" : "Method"}</Label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="bank_transfer">
                  {ar ? "تحويل بنكي" : "Bank transfer"}
                </option>
                <option value="cash">{ar ? "نقداً" : "Cash"}</option>
                <option value="cheque">{ar ? "شيك" : "Cheque"}</option>
                <option value="card">{ar ? "بطاقة" : "Card"}</option>
              </select>
            </div>
            <div>
              <Label>{ar ? "المرجع" : "Reference"}</Label>
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setPayFor(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => payMutation.mutate()}
              disabled={!amount || payMutation.isPending}
            >
              {ar ? "تسجيل" : "Record"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
