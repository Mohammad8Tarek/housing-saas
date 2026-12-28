/**
 * Procurement · Purchase orders and receiving.
 *
 * Issue the order to the supplier, receive what arrives line by line, and — once
 * something has been received — record the supplier invoice against it. Each
 * receipt is its own document (GRN), so a part delivery does not overwrite the
 * first one.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { useLocation } from "wouter";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
import { StatusChip } from "@/components/ui/status-chip";
import { ORDER_STATUS_LABELS, procurementStatusLabel } from "./shared";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { getApiBaseUrl } from "@/lib/api-origin";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  apiSend,
  money,
  StatusBadge,
  StoreItemSelect,
  useActivePropertyId,
  useStoreItems,
} from "./shared";

import { showApiError } from "@/lib/api-error";
import { useScopedPath } from "@/lib/scoped-path";
type OrderRow = {
  id: number;
  orderNumber: string | null;
  requestNumber: string | null;
  supplierName: string;
  supplierNameAr?: string;
  costCenterName: string | null;
  status: string;
  issueDate: string;
  expectedDate: string;
  currency: string;
  totalAmount: string;
  receivedAmount: string;
};

type OrderItem = {
  id: number;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  receivedQuantity: string;
  storeItemId: number | null;
};

type OrderDetail = OrderRow & {
  items: OrderItem[];
  receipts: Array<{
    id: number;
    receiptNumber: string | null;
    receivedDate: string;
    receivedByName: string;
    items: Array<{ id: number; orderItemId: number; quantityReceived: string }>;
  }>;
  invoices: Array<{
    id: number;
    invoiceNumber: string;
    totalAmount: string;
    paidAmount: string;
    status: string;
  }>;
};

export default function PurchaseOrdersPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const scoped = useScopedPath();
  const navigate = useLocation()[1];
  const propertyId = useActivePropertyId();
  const { can } = usePermission();
  const queryClient = useQueryClient();

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([
    debouncedSearch,
    status,
  ]);
  const [detailFor, setDetailFor] = useState<number | null>(null);
  const [receiveFor, setReceiveFor] = useState<OrderDetail | null>(null);
  const [receiveQty, setReceiveQty] = useState<Record<number, string>>({});
  const [receiveItem, setReceiveItem] = useState<Record<number, string>>({});
  const [receiveNotes, setReceiveNotes] = useState("");
  const storeItems = useStoreItems(!!receiveFor && can("inventory", "view"));
  const [invoiceFor, setInvoiceFor] = useState<OrderDetail | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceSubtotal, setInvoiceSubtotal] = useState("");
  const [invoiceTax, setInvoiceTax] = useState("0");
  // Which account the purchase lands in. Empty leaves it to the order: goods the
  // store took in clear what was owed for them, and each other line goes to the
  // account it names.
  const [invoiceExpense, setInvoiceExpense] = useState("");

  const expenseAccounts = useQuery({
    queryKey: ["/api/accounting/accounts", propertyId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          id: number;
          code: string;
          nameAr: string;
          nameEn: string;
          accountType: string;
          isPostable: boolean;
        }[];
      }>("/api/accounting/accounts", propertyId),
    enabled: !!propertyId && !!invoiceFor,
    retry: false,
    staleTime: 60_000,
  });

  const orders = useQuery({
    queryKey: [
      "/api/procurement/orders",
      propertyId,
      status,
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: OrderRow[];
        pagination?: { total: number };
      }>(
        `/api/procurement/orders?page=${page}&limit=${pageSize}&status=${status}&search=${encodeURIComponent(
          debouncedSearch,
        )}`,
        propertyId,
      ),
    enabled: !!propertyId,
    placeholderData: keepPreviousData,
    staleTime: 20_000,
    retry: false,
  });

  const detail = useQuery({
    queryKey: ["/api/procurement/orders/detail", detailFor],
    queryFn: () =>
      apiGet<{ success: boolean; data: OrderDetail }>(
        `/api/procurement/orders/${detailFor}`,
        propertyId,
      ),
    enabled: !!detailFor && !!propertyId,
    retry: false,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/procurement"] });
    queryClient.invalidateQueries({
      queryKey: ["/api/procurement/orders/detail"],
    });
  };

  const issueMutation = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/procurement/orders/${id}/issue`, "POST", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم إصدار الأمر" : "Order issued");
      refresh();
    },
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر الإصدار" : "Failed to issue"),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: number) =>
      apiSend(
        `/api/procurement/orders/${id}/cancel`,
        "POST",
        { reason: "" },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إلغاء الأمر" : "Order cancelled");
      refresh();
    },
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر الإلغاء" : "Failed to cancel"),
  });

  const receiveMutation = useMutation({
    mutationFn: () => {
      const items = Object.entries(receiveQty)
        .map(([orderItemId, qty]) => ({
          orderItemId: Number(orderItemId),
          quantityReceived: Number(qty || 0),
          storeItemId: Number(receiveItem[Number(orderItemId)]) || null,
        }))
        .filter((line) => line.quantityReceived > 0);
      return apiSend(
        `/api/procurement/orders/${receiveFor?.id}/receipts`,
        "POST",
        { notes: receiveNotes || null, items },
        propertyId,
      );
    },
    onSuccess: (res: any) => {
      toast.success(ar ? "تم تسجيل الاستلام" : "Goods receipt posted");
      if (res?.ledger?.posted === false) {
        toast.warning(
          ar
            ? `لم يُسجَّل القيد: ${res.ledger.reasonAr}`
            : `Not posted to the ledger: ${res.ledger.reason}`,
        );
      }
      setReceiveFor(null);
      setReceiveQty({});
      setReceiveItem({});
      setReceiveNotes("");
      refresh();
    },
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر الاستلام" : "Failed to receive"),
  });

  const invoiceMutation = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/procurement/invoices",
        "POST",
        {
          invoiceNumber,
          orderId: invoiceFor?.id,
          subtotal: Number(invoiceSubtotal || 0),
          taxAmount: Number(invoiceTax || 0),
          expenseAccountCode: invoiceExpense || undefined,
        },
        propertyId,
      ),
    onSuccess: (res: any) => {
      toast.success(ar ? "تم تسجيل الفاتورة" : "Invoice recorded");
      if (res?.ledger && res.ledger.posted === false) {
        toast.warning(
          ar
            ? `لم يُسجَّل القيد: ${res.ledger.reasonAr}`
            : `Not posted to the ledger: ${res.ledger.reason}`,
        );
      }
      setInvoiceFor(null);
      setInvoiceNumber("");
      setInvoiceSubtotal("");
      setInvoiceTax("0");
      refresh();
    },
    onError: (err: any) =>
      showApiError(err, ar ? "تعذر تسجيل الفاتورة" : "Failed to record"),
  });

  const rows = orders.data?.data ?? [];
  const total = orders.data?.pagination?.total ?? rows.length;
  const canIssue = can("procurement", "issue");

  const downloadCsv = async (path: string, filename: string) => {
    const url = propertyId
      ? `${getApiBaseUrl()}${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`
      : `${getApiBaseUrl()}${path}`;
    const response = await fetch(url, { credentials: "include" });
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
  const canReceive = can("procurement", "receive");
  const canInvoice = can("procurement", "record_invoice");

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد" : "Supply chain"}
        title={pageName("purchaseOrders", ar)}
        subtitle={
          ar
            ? "أمر الشراء مرتبط بالطلب والمورد ومركز التكلفة، والاستلام يحرك الأرقام."
            : "Each order links back to its request and supplier; receiving moves the numbers."
        }
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => refresh()}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("procurement", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadCsv(
                    "/api/procurement/orders/export.csv",
                    `purchase-orders-${new Date().toISOString().slice(0, 10)}.csv`,
                  )
                }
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
                  ar ? "ابحث برقم الأمر أو المورد" : "Search order or supplier"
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
              <option value="draft">{ar ? "مسودة" : "Draft"}</option>
              <option value="issued">{ar ? "صادر" : "Issued"}</option>
              <option value="partially_received">
                {ar ? "استلام جزئي" : "Part received"}
              </option>
              <option value="received">
                {ar ? "تم الاستلام" : "Received"}
              </option>
              <option value="cancelled">{ar ? "ملغي" : "Cancelled"}</option>
            </select>
            <span className="ms-auto text-xs text-muted-foreground">
              {total} {ar ? "سطر" : "rows"}
            </span>
          </>
        }
        loading={orders.isLoading}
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
            title={ar ? "لا توجد أوامر شراء بعد" : "No purchase orders yet"}
            description={
              ar
                ? "حوّل طلباً معتمداً إلى أمر شراء، ثم استلم البضاعة وسجّل الفاتورة."
                : "Turn an approved request into an order, then receive the goods and record the invoice."
            }
          />
        }
      >
        <table className="w-full table-fixed text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-32">{ar ? "الأمر" : "Order"}</th>
              <th className="p-3 text-start">{ar ? "المورد" : "Supplier"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "الطلب" : "Request"}
              </th>
              <th className="p-3 text-end w-28">{ar ? "الإجمالي" : "Total"}</th>
              <th className="p-3 text-end w-28">
                {ar ? "المستلم" : "Received"}
              </th>
              <th className="p-3 text-start w-32">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-start w-60">
                {ar ? "إجراءات" : "Actions"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t hover:bg-muted/20">
                <td className="p-3 font-mono text-xs">
                  <button
                    className="text-primary hover:underline"
                    onClick={() =>
                      navigate(scoped(`/procurement/orders/${row.id}`))
                    }
                    title={ar ? "فتح أمر الشراء" : "Open the purchase order"}
                  >
                    {row.orderNumber ?? `#${row.id}`}
                  </button>
                </td>
                <td className="p-3 truncate">
                  <button
                    className="hover:underline text-start"
                    onClick={() => setDetailFor(row.id)}
                  >
                    {ar && row.supplierNameAr
                      ? row.supplierNameAr
                      : row.supplierName}
                  </button>
                </td>
                <td className="p-3 font-mono text-xs">
                  {row.requestNumber ?? "—"}
                </td>
                <td className="p-3 text-end tabular-nums">
                  {money(row.totalAmount, row.currency)}
                </td>
                <td className="p-3 text-end tabular-nums">
                  {money(row.receivedAmount, row.currency)}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={row.status}
                    label={procurementStatusLabel(
                      ORDER_STATUS_LABELS,
                      row.status,
                      ar,
                    )}
                  />
                </td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1">
                    {canIssue && row.status === "draft" && (
                      <Button
                        size="sm"
                        onClick={() => issueMutation.mutate(row.id)}
                      >
                        {ar ? "إصدار" : "Issue"}
                      </Button>
                    )}
                    {canReceive &&
                      (row.status === "issued" ||
                        row.status === "partially_received") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const res = await apiGet<{
                              success: boolean;
                              data: OrderDetail;
                            }>(`/api/procurement/orders/${row.id}`, propertyId);
                            setReceiveQty({});
                            setReceiveItem(
                              Object.fromEntries(
                                res.data.items.map((item) => [
                                  item.id,
                                  String(item.storeItemId ?? ""),
                                ]),
                              ),
                            );
                            setReceiveFor(res.data);
                          }}
                        >
                          {ar ? "استلام" : "Receive"}
                        </Button>
                      )}
                    {canInvoice &&
                      (row.status === "partially_received" ||
                        row.status === "received") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const res = await apiGet<{
                              success: boolean;
                              data: OrderDetail;
                            }>(`/api/procurement/orders/${row.id}`, propertyId);
                            setInvoiceNumber("");
                            setInvoiceSubtotal("");
                            setInvoiceTax("0");
                            setInvoiceFor(res.data);
                          }}
                        >
                          {ar ? "فاتورة" : "Invoice"}
                        </Button>
                      )}
                    {canIssue &&
                      (row.status === "draft" || row.status === "issued") && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => cancelMutation.mutate(row.id)}
                        >
                          {ar ? "إلغاء" : "Cancel"}
                        </Button>
                      )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      {/* Receive */}
      <Dialog
        open={!!receiveFor}
        onOpenChange={(open) => !open && setReceiveFor(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "تسجيل استلام" : "Receive goods"} —{" "}
              {receiveFor?.orderNumber}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "أدخل الكميات المستلمة لكل بند، واختر صنف المخزن لما سيدخل المخزن. لا يمكن استلام أكثر من المطلوب."
                : "Enter what arrived per line, and pick the store item for whatever goes into the store. You cannot receive more than ordered."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(receiveFor?.items ?? []).map((item) => {
              const remaining =
                Number(item.quantity) - Number(item.receivedQuantity);
              return (
                <div
                  key={item.id}
                  className="grid grid-cols-12 gap-2 items-center"
                >
                  <div className="col-span-4 text-sm">{item.description}</div>
                  <div className="col-span-4">
                    {(storeItems.data?.data ?? []).length > 0 && (
                      <StoreItemSelect
                        ar={ar}
                        options={storeItems.data?.data ?? []}
                        value={receiveItem[item.id] ?? ""}
                        onChange={(id) =>
                          setReceiveItem((prev) => ({ ...prev, [item.id]: id }))
                        }
                      />
                    )}
                  </div>
                  <div className="col-span-2 text-xs text-muted-foreground text-end">
                    {ar ? "متبقي" : "remaining"} {remaining} {item.unit}
                  </div>
                  <Input
                    className="col-span-2"
                    type="number"
                    min="0"
                    step="0.01"
                    max={remaining}
                    placeholder="0"
                    value={receiveQty[item.id] ?? ""}
                    onChange={(e) =>
                      setReceiveQty((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                  />
                </div>
              );
            })}
            <div>
              <Label>{ar ? "ملاحظات" : "Notes"}</Label>
              <Input
                value={receiveNotes}
                onChange={(e) => setReceiveNotes(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setReceiveFor(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => receiveMutation.mutate()}
              disabled={
                receiveMutation.isPending ||
                !Object.values(receiveQty).some((qty) => Number(qty) > 0)
              }
            >
              {ar ? "تسجيل الاستلام" : "Post receipt"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invoice */}
      <Dialog
        open={!!invoiceFor}
        onOpenChange={(open) => !open && setInvoiceFor(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {ar ? "تسجيل فاتورة مورد" : "Record supplier invoice"} —{" "}
              {invoiceFor?.orderNumber}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "لا يمكن تجاوز قيمة ما تم استلامه فعلياً."
                : "You cannot invoice more than the value actually received."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>{ar ? "رقم الفاتورة" : "Invoice number"}</Label>
              <Input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>{ar ? "قبل الضريبة" : "Subtotal"}</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={invoiceSubtotal}
                  onChange={(e) => setInvoiceSubtotal(e.target.value)}
                />
              </div>
              <div>
                <Label>{ar ? "الضريبة" : "Tax"}</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={invoiceTax}
                  onChange={(e) => setInvoiceTax(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>{ar ? "الحساب المحاسبي" : "Expense account"}</Label>
              {(() => {
                const postable = (expenseAccounts.data?.data ?? []).filter(
                  (account) =>
                    account.isPostable &&
                    (account.accountType === "expense" ||
                      account.accountType === "asset"),
                );
                if (postable.length === 0) {
                  return (
                    <Input
                      value={invoiceExpense}
                      onChange={(e) => setInvoiceExpense(e.target.value)}
                      placeholder={ar ? "حسب بنود الأمر" : "As the order says"}
                    />
                  );
                }
                return (
                  <select
                    value={invoiceExpense}
                    onChange={(e) => setInvoiceExpense(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">
                      {ar ? "حسب بنود الأمر" : "As the order says"}
                    </option>
                    {postable.map((account) => (
                      <option key={account.id} value={account.code}>
                        {account.code} ·{" "}
                        {ar ? account.nameAr : account.nameEn || account.nameAr}
                      </option>
                    ))}
                  </select>
                );
              })()}
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setInvoiceFor(null)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => invoiceMutation.mutate()}
              disabled={!invoiceNumber.trim() || invoiceMutation.isPending}
            >
              {ar ? "تسجيل" : "Record"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Detail */}
      <Dialog
        open={!!detailFor}
        onOpenChange={(open) => !open && setDetailFor(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {detail.data?.data?.orderNumber} —{" "}
              {detail.data?.data?.supplierName}
            </DialogTitle>
            <DialogDescription>
              {ar ? "الطلب" : "Request"}:{" "}
              {detail.data?.data?.requestNumber ?? "—"} ·{" "}
              {detail.data?.data?.issueDate
                ? formatDate(detail.data.data.issueDate)
                : ""}
            </DialogDescription>
          </DialogHeader>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="text-start p-2">
                  {ar ? "الوصف" : "Description"}
                </th>
                <th className="text-end p-2">{ar ? "مطلوب" : "Ordered"}</th>
                <th className="text-end p-2">{ar ? "مستلم" : "Received"}</th>
                <th className="text-end p-2">{ar ? "السعر" : "Unit"}</th>
              </tr>
            </thead>
            <tbody>
              {(detail.data?.data?.items ?? []).map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-2">{item.description}</td>
                  <td className="p-2 text-end tabular-nums">
                    {Number(item.quantity)} {item.unit}
                  </td>
                  <td className="p-2 text-end tabular-nums">
                    {Number(item.receivedQuantity)}
                  </td>
                  <td className="p-2 text-end tabular-nums">
                    {money(item.unitPrice)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 space-y-1 text-sm">
            {(detail.data?.data?.receipts ?? []).map((receipt) => (
              <p key={receipt.id} className="text-muted-foreground">
                {receipt.receiptNumber} · {formatDate(receipt.receivedDate)} ·{" "}
                {receipt.receivedByName}
              </p>
            ))}
            {(detail.data?.data?.invoices ?? []).map((invoice) => (
              <p key={invoice.id} className="flex items-center gap-2">
                <span className="font-mono text-xs">
                  {invoice.invoiceNumber}
                </span>
                <span>{money(invoice.totalAmount)}</span>
                <StatusBadge status={invoice.status} ar={ar} />
              </p>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
