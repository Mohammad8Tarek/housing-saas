/**
 * Procurement · one purchase order, and everything that happened to it.
 *
 * The chain the product is built around is request → order → receipt → invoice.
 * Until now an invoice could name its order and nobody could open it: the order
 * existed only as a row in a list. This page closes that link in both
 * directions, so a figure in the books can be walked back to the order, the
 * goods that arrived against it, and the request it started from.
 *
 * Every number here is read from records that already exist - the order's own
 * lines and totals, the receipt lines that were posted, and the invoices
 * recorded against the order. Nothing is a new summary: if a receipt or an
 * invoice is missing, the card says so instead of showing an empty box that
 * looks like a bug.
 *
 * One honest limit: invoices are recorded against the order as a whole, not
 * line by line, so "invoiced" is an order-level figure and the page says so
 * rather than inventing a per-line split.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import {
  ArrowLeft,
  FileText,
  PackageCheck,
  Printer,
  ReceiptText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { EmptyState } from "@/components/ui/data-table";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { formatDate } from "@/lib/date-utils";
import { usePrintDocument } from "@/lib/use-print-document";
import { orderDocument } from "./order-document";
import { apiGet, money, useActivePropertyId } from "./shared";

type OrderLine = {
  id: number;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  receivedQuantity: string;
};

type ReceiptLine = {
  id: number;
  orderItemId: number;
  quantityReceived: string;
  condition: string;
  notes: string;
};

type Receipt = {
  id: number;
  receiptNumber: string | null;
  receivedDate: string;
  notes: string;
  status: string;
  receivedByName: string;
  items: ReceiptLine[];
};

type OrderInvoice = {
  id: number;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  totalAmount: string;
  paidAmount: string;
  balance: string;
  status: string;
};

type OrderDetail = {
  id: number;
  orderNumber: string | null;
  supplierId: number;
  supplierName: string | null;
  supplierNameAr: string | null;
  requestNumber: string | null;
  costCenterName: string | null;
  status: string;
  issueDate: string;
  expectedDate: string;
  currency: string;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  receivedAmount: string;
  notes: string;
  createdByName: string;
  items: OrderLine[];
  receipts: Receipt[];
  invoices: OrderInvoice[];
};

const STATUS_LABELS: Record<string, [string, string]> = {
  draft: ["Draft", "مسودة"],
  issued: ["Issued", "صادر"],
  partially_received: ["Part received", "مستلم جزئياً"],
  received: ["Received", "مستلم"],
  cancelled: ["Cancelled", "ملغي"],
};

const INVOICE_STATUS_LABELS: Record<string, [string, string]> = {
  recorded: ["Recorded", "مسجلة"],
  partially_paid: ["Part paid", "مدفوعة جزئياً"],
  paid: ["Paid", "مدفوعة"],
  void: ["Void", "ملغاة"],
};

const CONDITION_LABELS: Record<string, [string, string]> = {
  good: ["Good", "سليم"],
  damaged: ["Damaged", "تالف"],
  short: ["Short", "ناقص"],
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export default function PurchaseOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const print = usePrintDocument();
  const { propertySlug } = useProperty() as { propertySlug?: string };

  const query = useQuery({
    queryKey: ["procurement", "order", orderId, propertyId],
    queryFn: () =>
      apiGet<{ data: OrderDetail }>(
        `/api/procurement/orders/${orderId}`,
        propertyId,
      ),
    enabled: Number.isFinite(orderId) && orderId > 0 && !!propertyId,
  });

  const backHref = `/${propertySlug || "all"}/procurement/orders`;

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const order = query.data?.data;
  if (!order) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar
            ? "لم يتم العثور على أمر الشراء هذا."
            : "This purchase order was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "أوامر الشراء" : "Purchase orders"}
          </Button>
        </Link>
      </div>
    );
  }

  const supplier =
    (ar ? order.supplierNameAr : order.supplierName) ||
    order.supplierName ||
    order.supplierNameAr ||
    "—";
  const [statusEn, statusAr] = STATUS_LABELS[order.status] ?? [
    order.status,
    order.status,
  ];

  const total = num(order.totalAmount);
  const received = num(order.receivedAmount);
  const invoiced = order.invoices
    .filter((i) => i.status !== "void")
    .reduce((sum, i) => sum + num(i.totalAmount), 0);
  const paid = order.invoices
    .filter((i) => i.status !== "void")
    .reduce((sum, i) => sum + num(i.paidAmount), 0);
  const uninvoiced = Math.max(0, total - invoiced);
  const receivedPct = total > 0 ? Math.min(100, (received / total) * 100) : 0;

  const summary = [
    {
      label: ar ? "قيمة الأمر" : "Order value",
      value: money(order.totalAmount, order.currency),
      hint: ar
        ? "بدون الضريبة: " + money(order.subtotal, order.currency)
        : "before tax: " + money(order.subtotal, order.currency),
    },
    {
      label: ar ? "المستلم" : "Received",
      value: money(order.receivedAmount, order.currency),
      hint: `${Math.round(receivedPct)}%`,
    },
    {
      label: ar ? "المفوتر" : "Invoiced",
      value: money(invoiced, order.currency),
      hint:
        uninvoiced > 0
          ? (ar ? "غير مفوتر: " : "not yet invoiced: ") +
            money(uninvoiced, order.currency)
          : invoiced > total + 0.005
            ? // An invoice above the order is a three-way-match exception, not
              // a rounding detail: the auditor needs to see the difference.
              (ar ? "تتجاوز قيمة الأمر بـ " : "exceeds the order by ") +
              money(invoiced - total, order.currency)
            : ar
              ? "مفوتر بالكامل"
              : "fully invoiced",
    },
    {
      label: ar ? "المدفوع" : "Paid",
      value: money(paid, order.currency),
      hint:
        invoiced > 0
          ? (ar ? "المتبقي: " : "outstanding: ") +
            money(invoiced - paid, order.currency)
          : ar
            ? "لا فواتير"
            : "no invoices",
    },
  ];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar
            ? "المشتريات / أوامر الشراء / أمر شراء"
            : "Procurement / Purchase orders / Order"
        }
        title={order.orderNumber || `#${order.id}`}
        subtitle={[
          supplier,
          order.issueDate ? formatDate(order.issueDate) : "",
          order.expectedDate
            ? (ar ? "متوقع " : "expected ") + formatDate(order.expectedDate)
            : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "أوامر الشراء" : "Purchase orders"}
              </Button>
            </Link>
            <Button
              size="sm"
              onClick={() => void print((ar) => orderDocument(order, ar))}
            >
              <Printer className="h-4 w-4 me-2" />
              {ar ? "طباعة" : "Print"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => query.refetch()}
              disabled={query.isFetching}
            >
              {ar ? "تحديث" : "Refresh"}
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusChip status={order.status} label={ar ? statusAr : statusEn} />
        {order.requestNumber && (
          <Link href={`/${propertySlug || "all"}/procurement/requests`}>
            <span className="rounded-lg border border-border bg-card px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-muted">
              {ar ? "من الطلب " : "from request "}
              {order.requestNumber}
            </span>
          </Link>
        )}
        <Link href={`/${propertySlug || "all"}/suppliers`}>
          <span className="rounded-lg border border-border bg-card px-2.5 py-1 text-[12px] text-muted-foreground hover:bg-muted">
            {supplier}
          </span>
        </Link>
        {order.costCenterName && (
          <span className="rounded-lg border border-border bg-card px-2.5 py-1 text-[12px] text-muted-foreground">
            {order.costCenterName}
          </span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {summary.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-border bg-card p-4"
          >
            <p className="text-[12px] text-muted-foreground">{card.label}</p>
            <p className="mt-1 text-[20px] font-bold tabular-nums">
              {card.value}
            </p>
            <p className="mt-0.5 text-[11.5px] text-muted-foreground">
              {card.hint}
            </p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <FileText className="h-4 w-4 text-primary" />
          <h3 className="text-[13.5px] font-bold">
            {ar ? "بنود الأمر" : "Order lines"}
          </h3>
          <span className="text-[11.5px] text-muted-foreground">
            {ar
              ? "الكمية المستلمة مجمّعة من سندات الاستلام"
              : "received quantity is summed from the receipts"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr>
                <th className="px-4 py-2 text-start font-semibold">
                  {ar ? "البيان" : "Description"}
                </th>
                <th className="px-4 py-2 text-end font-semibold">
                  {ar ? "الكمية" : "Qty"}
                </th>
                <th className="px-4 py-2 text-end font-semibold">
                  {ar ? "المستلم" : "Received"}
                </th>
                <th className="px-4 py-2 text-end font-semibold">
                  {ar ? "المتبقي" : "Remaining"}
                </th>
                <th className="px-4 py-2 text-end font-semibold">
                  {ar ? "سعر الوحدة" : "Unit price"}
                </th>
                <th className="px-4 py-2 text-end font-semibold">
                  {ar ? "الإجمالي" : "Line total"}
                </th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((line) => {
                const qty = num(line.quantity);
                const got = num(line.receivedQuantity);
                const remaining = Math.max(0, qty - got);
                return (
                  <tr key={line.id} className="border-t border-border/60">
                    <td className="px-4 py-2">
                      {line.description}
                      <span className="ms-1 text-[11px] text-muted-foreground">
                        {line.unit}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-end tabular-nums">{qty}</td>
                    <td className="px-4 py-2 text-end tabular-nums">{got}</td>
                    <td
                      className={`px-4 py-2 text-end tabular-nums ${
                        remaining > 0 ? "text-status-low-text" : ""
                      }`}
                    >
                      {remaining}
                    </td>
                    <td className="px-4 py-2 text-end tabular-nums">
                      {money(line.unitPrice, order.currency)}
                    </td>
                    <td className="px-4 py-2 text-end tabular-nums">
                      {money(line.lineTotal, order.currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <PackageCheck className="h-4 w-4 text-primary" />
          <h3 className="text-[13.5px] font-bold">
            {ar ? "سندات الاستلام" : "Goods received"}
          </h3>
          <span className="text-[11.5px] text-muted-foreground">
            {order.receipts.length}
          </span>
        </div>
        {order.receipts.length === 0 ? (
          <div className="px-4 py-6">
            <EmptyState
              title={
                ar
                  ? "لم يُستلم أي شيء على هذا الأمر بعد"
                  : "Nothing has been received against this order yet"
              }
              description={
                ar
                  ? "عند تسجيل استلام، يظهر هنا بالكميات التي وصلت فعلاً."
                  : "When goods are received, they appear here with the quantities that actually arrived."
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {order.receipts.map((receipt) => (
              <div key={receipt.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">
                    {receipt.receiptNumber || `#${receipt.id}`}
                  </span>
                  <span className="text-[11.5px] text-muted-foreground">
                    {receipt.receivedDate
                      ? formatDate(receipt.receivedDate)
                      : ""}
                  </span>
                  {receipt.receivedByName && (
                    <span className="text-[11.5px] text-muted-foreground">
                      {ar ? "بواسطة " : "by "}
                      {receipt.receivedByName}
                    </span>
                  )}
                  {receipt.status !== "posted" && (
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px]">
                      {receipt.status}
                    </span>
                  )}
                </div>
                <ul className="mt-1.5 space-y-1 text-[12px] text-muted-foreground">
                  {receipt.items.map((line) => {
                    const parent = order.items.find(
                      (i) => i.id === line.orderItemId,
                    );
                    const [condEn, condAr] = CONDITION_LABELS[
                      line.condition
                    ] ?? [line.condition, line.condition];
                    return (
                      <li key={line.id}>
                        {parent?.description ?? `#${line.orderItemId}`}
                        {" · "}
                        {num(line.quantityReceived)} {parent?.unit ?? ""}
                        {" · "}
                        {ar ? condAr : condEn}
                        {line.notes ? ` · ${line.notes}` : ""}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <ReceiptText className="h-4 w-4 text-primary" />
          <h3 className="text-[13.5px] font-bold">
            {ar ? "فواتير المورد" : "Supplier invoices"}
          </h3>
          <span className="text-[11.5px] text-muted-foreground">
            {ar
              ? "مسجّلة على الأمر كله، لا على البنود"
              : "recorded against the order, not per line"}
          </span>
        </div>
        {order.invoices.length === 0 ? (
          <div className="px-4 py-6">
            <EmptyState
              title={
                ar
                  ? "لا توجد فاتورة على هذا الأمر"
                  : "No invoice recorded against this order yet"
              }
              description={
                ar
                  ? "عند تسجيل فاتورة المورد على هذا الأمر، تظهر هنا بقيمتها وحالتها."
                  : "When a supplier invoice is recorded against this order, it appears here with its value and status."
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 text-start font-semibold">
                    {ar ? "الفاتورة" : "Invoice"}
                  </th>
                  <th className="px-4 py-2 text-start font-semibold">
                    {ar ? "التاريخ" : "Date"}
                  </th>
                  <th className="px-4 py-2 text-end font-semibold">
                    {ar ? "الإجمالي" : "Total"}
                  </th>
                  <th className="px-4 py-2 text-end font-semibold">
                    {ar ? "المدفوع" : "Paid"}
                  </th>
                  <th className="px-4 py-2 text-end font-semibold">
                    {ar ? "المتبقي" : "Balance"}
                  </th>
                  <th className="px-4 py-2 text-start font-semibold">
                    {ar ? "الحالة" : "Status"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {order.invoices.map((invoice) => {
                  const [invEn, invAr] = INVOICE_STATUS_LABELS[
                    invoice.status
                  ] ?? [invoice.status, invoice.status];
                  return (
                    <tr
                      key={invoice.id}
                      className="border-t border-border/60 hover:bg-muted/30"
                    >
                      <td className="px-4 py-2">
                        <Link
                          href={`/${propertySlug || "all"}/procurement/invoices/${invoice.id}`}
                          className="font-semibold text-primary hover:underline"
                        >
                          {invoice.invoiceNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-2">
                        {invoice.invoiceDate
                          ? formatDate(invoice.invoiceDate)
                          : "—"}
                      </td>
                      <td className="px-4 py-2 text-end tabular-nums">
                        {money(invoice.totalAmount, invoice.currency)}
                      </td>
                      <td className="px-4 py-2 text-end tabular-nums">
                        {money(invoice.paidAmount, invoice.currency)}
                      </td>
                      <td className="px-4 py-2 text-end tabular-nums">
                        {money(invoice.balance, invoice.currency)}
                      </td>
                      <td className="px-4 py-2">
                        <StatusChip
                          status={invoice.status}
                          label={ar ? invAr : invEn}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {order.notes && (
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[12px] text-muted-foreground">
            {ar ? "ملاحظات" : "Notes"}
          </p>
          <p className="mt-1 text-[13px] whitespace-pre-wrap">{order.notes}</p>
        </div>
      )}
    </div>
  );
}
