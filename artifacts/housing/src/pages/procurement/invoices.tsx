/**
 * Procurement · Supplier invoices and payments.
 *
 * The payables list: what the property owes each supplier, how much of it has
 * been paid, and the payment rows behind that number. An invoice is only here
 * because something was received against an order.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Download, RefreshCw, Search } from "lucide-react";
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
import { DataPagination } from "@/components/DataPagination";
import { useDebounce } from "@/hooks/use-debounce";
import { usePager } from "@/hooks/use-pager";
import { PageHeader } from "@/components/ui/page-header";
import { getApiBaseUrl } from "@/lib/api-origin";
import { StatusChip } from "@/components/ui/status-chip";
import { INVOICE_STATUS_LABELS, procurementStatusLabel } from "./shared";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import { apiGet, apiSend, money, useActivePropertyId } from "./shared";

import { showApiError } from "@/lib/api-error";
import { useScopedPath } from "@/lib/scoped-path";
type InvoiceRow = {
  id: number;
  invoiceNumber: string;
  supplierId: number;
  supplierName: string;
  supplierNameAr?: string;
  orderId: number | null;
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
  const scoped = useScopedPath();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([
    debouncedSearch,
    status,
  ]);
  const [payFor, setPayFor] = useState<InvoiceRow | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");

  const invoices = useQuery({
    queryKey: [
      "/api/procurement/invoices",
      propertyId,
      status,
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: InvoiceRow[];
        pagination?: { total: number };
      }>(
        `/api/procurement/invoices?page=${page}&limit=${pageSize}&status=${status}&search=${encodeURIComponent(
          debouncedSearch,
        )}`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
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
    onSuccess: (res: any) => {
      toast.success(ar ? "تم تسجيل الدفعة" : "Payment recorded");
      if (res?.ledger && res.ledger.posted === false) {
        toast.warning(
          ar
            ? `لم يُسجَّل القيد: ${res.ledger.reason}`
            : `Not posted to the ledger: ${res.ledger.reason}`,
        );
      }
      setPayFor(null);
      setAmount("");
      setReference("");
      queryClient.invalidateQueries({ queryKey: ["/api/procurement"] });
    },
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر تسجيل الدفعة" : "Failed to record"),
  });

  const rows = invoices.data?.data ?? [];
  const total = invoices.data?.pagination?.total ?? rows.length;
  const canPay = can("procurement", "pay");

  const downloadInvoices = async () => {
    const query = new URLSearchParams();
    if (propertyId) query.set("propertyId", String(propertyId));
    query.set("status", status);
    const response = await fetch(
      `${getApiBaseUrl()}/api/procurement/invoices/export.csv?${query.toString()}`,
      { credentials: "include" },
    );
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `supplier-invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const balance = (row: InvoiceRow) =>
    Number(row.totalAmount) - Number(row.paidAmount);

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد" : "Supply chain"}
        title={pageName("supplierInvoices", ar)}
        subtitle={
          ar
            ? "ما يستحقه كل مورد، وما تم دفعه، وكلها مرتبطة بأمر الشراء."
            : "What each supplier is owed, what has been paid, linked to the order."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                queryClient.invalidateQueries({
                  queryKey: ["/api/procurement"],
                })
              }
            >
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("procurement", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadInvoices()}
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تصدير" : "Export"}
              </Button>
            )}
          </>
        }
      />

      <TableShell
        toolbar={
          <>
            <div className="relative">
              <Search className="absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  ar
                    ? "ابحث برقم الفاتورة أو المورد"
                    : "Search invoice or supplier"
                }
                className="ps-9 w-64"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 rounded-md border border-border bg-card px-3 text-[12.5px] text-muted-foreground"
            >
              <option value="all">{ar ? "كل الحالات" : "All statuses"}</option>
              <option value="recorded">{ar ? "مسجلة" : "Recorded"}</option>
              <option value="partially_paid">
                {ar ? "مدفوعة جزئياً" : "Part paid"}
              </option>
              <option value="paid">{ar ? "مدفوعة" : "Paid"}</option>
            </select>
            <span className="ms-auto text-xs text-muted-foreground">
              {total} {ar ? "سطر" : "rows"}
            </span>
          </>
        }
        loading={invoices.isLoading}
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
            title={ar ? "لا توجد فواتير بعد" : "No invoices yet"}
            description={
              ar
                ? "سجّل فاتورة من أمر شراء تم استلامه، فتظهر هنا بالمتبقي لكل مورد."
                : "Record one from a received order and it appears here with the balance owed to each supplier."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-36">
                {ar ? "الفاتورة" : "Invoice"}
              </th>
              <th className="p-3 text-start">{ar ? "المورد" : "Supplier"}</th>
              <th className="p-3 text-start w-28">{ar ? "الأمر" : "Order"}</th>
              <th className="p-3 text-start w-28">{ar ? "التاريخ" : "Date"}</th>
              <th className="p-3 text-end w-28">{ar ? "الإجمالي" : "Total"}</th>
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
              <tr
                key={row.id}
                className="border-t border-border/70 hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-xs truncate">
                  <button
                    type="button"
                    className="underline decoration-dotted underline-offset-4 hover:text-primary"
                    onClick={() =>
                      navigate(scoped(`/procurement/invoices/${row.id}`))
                    }
                  >
                    {row.invoiceNumber}
                  </button>
                </td>
                <td className="p-3 truncate">
                  <Link
                    href={`/${propertySlug || "all"}/suppliers/${row.supplierId}`}
                    className="text-primary hover:underline"
                  >
                    {ar && row.supplierNameAr
                      ? row.supplierNameAr
                      : row.supplierName}
                  </Link>
                </td>
                <td className="p-3 font-mono text-xs">
                  {row.orderId ? (
                    <Link
                      href={`/${propertySlug || "all"}/procurement/orders/${row.orderId}`}
                      className="text-primary hover:underline"
                    >
                      {row.orderNumber ?? `#${row.orderId}`}
                    </Link>
                  ) : (
                    (row.orderNumber ?? "—")
                  )}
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
                  <StatusChip
                    status={row.status}
                    label={procurementStatusLabel(
                      INVOICE_STATUS_LABELS,
                      row.status,
                      ar,
                    )}
                  />
                </td>
                <td className="p-3">
                  {canPay && !["paid", "void"].includes(row.status) && (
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
      </TableShell>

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
