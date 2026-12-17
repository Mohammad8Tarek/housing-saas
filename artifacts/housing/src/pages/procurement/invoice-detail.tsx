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
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { formatDate } from "@/lib/date-utils";
import { apiGet, money, useActivePropertyId } from "./shared";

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
  ledger: {
    id: number;
    entryNo: string;
    entryDate: string;
    period: string;
    descriptionAr: string;
    descriptionEn: string;
    status: string;
    totalDebit: string;
    totalCredit: string;
    lines: {
      accountCode: string;
      accountNameAr: string;
      costCenter: string;
      description: string;
      debit: string;
      credit: string;
    }[];
  }[];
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
            <p className="mt-2 text-[11.5px] text-muted-foreground">
              {ar ? "سجّلها" : "Recorded by"} {invoice.createdByName}
            </p>
          )}
        </div>

        <div className="lg:col-span-2 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border p-3">
            <h2 className="text-[14px] font-semibold">
              {ar ? "المدفوعات" : "Payments"}
            </h2>
            <span className="text-[11.5px] text-muted-foreground">
              {payments.length} {ar ? "دفعة" : "payments"}
            </span>
          </div>
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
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

      <div className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border p-3">
          <h2 className="text-[14px] font-semibold">
            {ar ? "قيود الدفتر" : "Journal entries"}
          </h2>
          <span className="text-[11.5px] text-muted-foreground">
            {ledger.length} {ar ? "قيد" : "entries"}
          </span>
        </div>

        {ledger.length === 0 ? (
          <p className="p-4 text-[12.5px] text-muted-foreground">
            {ar
              ? "لم يصل لهذه الفاتورة قيد في الدفتر. إن كان الشهر مغلقاً أو الحساب غير موجود فقد رُفض الترحيل، والفاتورة محفوظة كما هي."
              : "This invoice has no entry in the books. If the month was closed or an account was missing the posting was refused; the invoice itself is still recorded."}
          </p>
        ) : (
          <div className="divide-y divide-border">
            {ledger.map((entry) => (
              <div key={entry.id} className="p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px]">
                  <span className="font-mono">{entry.entryNo}</span>
                  <span className="text-muted-foreground">
                    {entry.entryDate}
                  </span>
                  <StatusChip
                    status={entry.status}
                    label={
                      entry.status === "posted"
                        ? ar
                          ? "مُرحَّل"
                          : "Posted"
                        : entry.status === "reversed"
                          ? ar
                            ? "معكوس"
                            : "Reversed"
                          : ar
                            ? "مسودة"
                            : "Draft"
                    }
                  />
                  <span className="ms-auto tabular-nums text-muted-foreground">
                    {ar ? "مدين" : "Dr"} {money(entry.totalDebit)}{" "}
                    {ar ? "دائن" : "Cr"} {money(entry.totalCredit)}
                  </span>
                </div>
                <table className="w-full text-[12.5px]">
                  <thead className="text-[10.5px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="p-2 text-start w-24">
                        {ar ? "الحساب" : "Account"}
                      </th>
                      <th className="p-2 text-start">
                        {ar ? "البيان" : "Line"}
                      </th>
                      <th className="p-2 text-end w-28">
                        {ar ? "مدين" : "Debit"}
                      </th>
                      <th className="p-2 text-end w-28">
                        {ar ? "دائن" : "Credit"}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {entry.lines.map((line, index) => (
                      <tr key={index} className="border-t border-border/50">
                        <td className="p-2 font-mono text-xs">
                          {line.accountCode}
                        </td>
                        <td className="p-2">
                          {line.description || line.accountNameAr}
                        </td>
                        <td className="p-2 text-end tabular-nums">
                          {Number(line.debit) > 0 ? money(line.debit) : "—"}
                        </td>
                        <td className="p-2 text-end tabular-nums">
                          {Number(line.credit) > 0 ? money(line.credit) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </div>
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
