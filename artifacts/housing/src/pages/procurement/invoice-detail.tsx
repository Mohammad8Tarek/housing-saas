/**
 * Procurement · one supplier invoice.
 *
 * The bill, the order it was recorded against, the payments taken against it,
 * and the journal entries it put in the books. This page exists so that the
 * accounting screen can link a figure back to the bill behind it: before it,
 * a supplier entry in the journal could only reach a list.
 *
 * When the posting was refused (a closed month, a missing account) the ledger
 * card says so plainly instead of showing an empty box that looks like a bug.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, Ban, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import {
  JournalEntriesCard,
  type JournalEntry,
} from "@/components/journal-entries";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePermission } from "@/hooks/use-permission";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { formatDate } from "@/lib/date-utils";
import { apiGet, apiSend, money, useActivePropertyId } from "./shared";

import { showApiError } from "@/lib/api-error";
import { useScopedPath } from "@/lib/scoped-path";
type InvoiceDetail = {
  invoice: {
    id: number;
    invoiceNumber: string;
    supplierName: string | null;
    supplierNameAr: string | null;
    orderId: number | null;
    orderNumber: string | null;
    invoiceDate: string;
    dueDate: string;
    currency: string;
    subtotal: string;
    taxAmount: string;
    totalAmount: string;
    paidAmount: string;
    balance: string;
    status: string;
    expenseAccountCode: string;
    notes: string;
    createdByName: string;
    createdAt: string;
  };
  payments: {
    id: number;
    amount: string;
    method: string;
    reference: string;
    paidAt: string;
    notes: string;
    paidByName: string;
  }[];
  ledger: JournalEntry[];
};

const STATUS_LABELS: Record<string, [string, string]> = {
  recorded: ["Recorded", "مسجلة"],
  partially_paid: ["Part paid", "مدفوعة جزئياً"],
  paid: ["Paid", "مدفوعة"],
  void: ["Void", "ملغاة"],
};

const METHOD_LABELS: Record<string, [string, string]> = {
  cash: ["Cash", "نقدي"],
  bank_transfer: ["Bank transfer", "تحويل بنكي"],
  cheque: ["Cheque", "شيك"],
  card: ["Card", "بطاقة"],
};

export default function SupplierInvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const invoiceId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const scoped = useScopedPath();
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };

  const query = useQuery({
    queryKey: ["procurement", "invoice", invoiceId, propertyId],
    queryFn: () =>
      apiGet<{ data: InvoiceDetail }>(
        `/api/procurement/invoices/${invoiceId}`,
        propertyId,
      ),
    enabled: Number.isFinite(invoiceId) && invoiceId > 0 && !!propertyId,
  });

  const { can } = usePermission();
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const voidInvoice = useMutation({
    mutationFn: () =>
      apiSend(
        `/api/procurement/invoices/${invoiceId}/void`,
        "POST",
        { reason: reason.trim() },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(
        ar ? "أُلغيت الفاتورة وعُكس قيدها" : "Invoice voided, entry reversed",
      );
      setVoiding(false);
      void query.refetch();
    },
    onError: (err) => showApiError(err),
  });

  const backHref = `/${propertySlug || "all"}/procurement/invoices`;

  if (query.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const data = query.data?.data;
  if (!data) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar
            ? "لم يتم العثور على هذه الفاتورة."
            : "This invoice was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "فواتير الموردين" : "Supplier invoices"}
          </Button>
        </Link>
      </div>
    );
  }

  const { invoice, payments, ledger } = data;
  const supplier =
    (ar ? invoice.supplierNameAr : invoice.supplierName) ||
    invoice.supplierName ||
    invoice.supplierNameAr ||
    "—";
  const [statusEn, statusAr] = STATUS_LABELS[invoice.status] ?? [
    invoice.status,
    invoice.status,
  ];

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar
            ? "المشتريات / فواتير الموردين / فاتورة"
            : "Procurement / Supplier invoices / Invoice"
        }
        title={invoice.invoiceNumber}
        subtitle={[
          supplier,
          invoice.invoiceDate ? formatDate(invoice.invoiceDate) : "",
          invoice.orderNumber
            ? `${ar ? "أمر الشراء" : "Order"} ${invoice.orderNumber}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "الفواتير" : "Invoices"}
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={() => query.refetch()}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("procurement", "void_invoice") &&
              invoice.status === "recorded" &&
              Number(invoice.paidAmount) === 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive"
                  onClick={() => {
                    setReason("");
                    setVoiding(true);
                  }}
                >
                  <Ban className="h-4 w-4 me-2" />
                  {ar ? "إلغاء الفاتورة" : "Void invoice"}
                </Button>
              )}
            {invoice.orderId && (
              <Link href={scoped(`/procurement/orders/${invoice.orderId}`)}>
                <Button variant="outline" size="sm">
                  {ar
                    ? `أمر الشراء ${invoice.orderNumber ?? ""}`.trim()
                    : `Order ${invoice.orderNumber ?? ""}`.trim()}
                </Button>
              </Link>
            )}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">
              {ar ? "الفاتورة" : "The bill"}
            </h2>
            <StatusChip
              status={invoice.status}
              label={ar ? statusAr : statusEn}
            />
          </div>
          <dl className="space-y-1 text-[13px]">
            <Row label={ar ? "المورد" : "Supplier"} value={supplier} plain />
            <Row
              label={ar ? "تاريخ الفاتورة" : "Invoice date"}
              value={
                invoice.invoiceDate ? formatDate(invoice.invoiceDate) : "—"
              }
              plain
            />
            <Row
              label={ar ? "تاريخ الاستحقاق" : "Due date"}
              value={invoice.dueDate ? formatDate(invoice.dueDate) : "—"}
              plain
            />
            <Row
              label={ar ? "المجموع قبل الضريبة" : "Subtotal"}
              value={money(invoice.subtotal, invoice.currency)}
            />
            <Row
              label={ar ? "ضريبة المدخلات" : "Input VAT"}
              value={money(invoice.taxAmount, invoice.currency)}
            />
            <Row
              label={ar ? "حساب المصروف" : "Expense account"}
              value={invoice.expenseAccountCode || "—"}
              plain
            />
            <Row
              label={ar ? "الإجمالي" : "Total"}
              value={money(invoice.totalAmount, invoice.currency)}
            />
            <Row
              label={ar ? "المدفوع" : "Paid"}
              value={money(invoice.paidAmount, invoice.currency)}
            />
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-[15px] font-semibold">
              <dt>{ar ? "المتبقي" : "Balance"}</dt>
              <dd className="tabular-nums">
                {money(invoice.balance, invoice.currency)}
              </dd>
            </div>
          </dl>
          {invoice.notes && (
            <p className="mt-3 border-t border-border pt-2 text-[12.5px] text-muted-foreground">
              {invoice.notes}
            </p>
          )}
          {invoice.createdByName && (
            <p className="mt-2 text-xs text-muted-foreground">
              {ar ? "سجّلها" : "Recorded by"} {invoice.createdByName}
            </p>
          )}
        </div>

        <div className="lg:col-span-2 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border p-3">
            <h2 className="text-[14px] font-semibold">
              {ar ? "المدفوعات" : "Payments"}
            </h2>
            <span className="text-xs text-muted-foreground">
              {payments.length}{" "}
              {ar ? "دفعة" : payments.length === 1 ? "payment" : "payments"}
            </span>
          </div>
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="p-3 text-start w-28">
                  {ar ? "التاريخ" : "Date"}
                </th>
                <th className="p-3 text-start w-32">
                  {ar ? "الطريقة" : "Method"}
                </th>
                <th className="p-3 text-start">
                  {ar ? "المرجع" : "Reference"}
                </th>
                <th className="p-3 text-start w-32">{ar ? "بواسطة" : "By"}</th>
                <th className="p-3 text-end w-28">
                  {ar ? "المبلغ" : "Amount"}
                </th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="p-4 text-[12.5px] text-muted-foreground"
                  >
                    {ar
                      ? "لم يُسجَّل أي سداد على هذه الفاتورة بعد."
                      : "Nothing has been paid against this invoice yet."}
                  </td>
                </tr>
              )}
              {payments.map((payment) => {
                const [methodEn, methodAr] = METHOD_LABELS[payment.method] ?? [
                  payment.method,
                  payment.method,
                ];
                return (
                  <tr key={payment.id} className="border-t border-border/70">
                    <td className="p-3 text-xs">
                      {payment.paidAt ? formatDate(payment.paidAt) : "—"}
                    </td>
                    <td className="p-3">{ar ? methodAr : methodEn}</td>
                    <td className="p-3 font-mono text-xs">
                      {payment.reference || "—"}
                    </td>
                    <td className="p-3 text-xs">{payment.paidByName || "—"}</td>
                    <td className="p-3 text-end tabular-nums">
                      {money(payment.amount, invoice.currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={voiding} onOpenChange={setVoiding}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {ar ? "إلغاء الفاتورة" : "Void the invoice"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "الفاتورة تفضل في السجل كملغاة، وقيدها يتعكس بتاريخ النهارده."
                : "The invoice stays on record as void, and its entry is reversed today."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="void-reason">{ar ? "السبب" : "Reason"}</Label>
            <Input
              id="void-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setVoiding(false)}>
              {ar ? "رجوع" : "Back"}
            </Button>
            <Button
              variant="destructive"
              disabled={reason.trim().length < 3 || voidInvoice.isPending}
              onClick={() => voidInvoice.mutate()}
            >
              {ar ? "إلغاء الفاتورة" : "Void invoice"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <JournalEntriesCard
        entries={ledger}
        ar={ar}
        emptyAr="لم يصل لهذه الفاتورة قيد في الدفتر. إن كان الشهر مغلقاً أو الحساب غير موجود فقد رُفض الترحيل، والفاتورة محفوظة كما هي."
        emptyEn="This invoice has no entry in the books. If the month was closed or an account was missing the posting was refused; the invoice itself is still recorded."
      />
    </div>
  );
}

function Row({
  label,
  value,
  plain,
}: {
  label: string;
  value: string;
  plain?: boolean;
}) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={plain ? "text-end" : "tabular-nums text-end"}>{value}</dd>
    </div>
  );
}
