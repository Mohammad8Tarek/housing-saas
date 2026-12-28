/**
 * Suppliers · one supplier.
 *
 * The master record is the root of the buying chain: a supplier is named on the
 * request, the order, the receipt and the invoice, and until now every one of
 * those screens could only reach a list. This page turns the name into a place:
 * who they are, their terms, and everything we have bought from them, each row
 * linking back to the order or the bill it came from.
 *
 * The orders and invoices are asked for by supplier on the server, so a supplier
 * with a long history is never cut short by a page limit.
 */
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Mail, Phone, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { formatDate } from "@/lib/date-utils";
import {
  apiGet,
  money,
  useActivePropertyId,
  StatusBadge,
} from "../procurement/shared";

type Supplier = {
  id: number;
  code: string;
  name: string;
  nameAr: string | null;
  category: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  taxId: string | null;
  currency: string;
  paymentTermsDays: number;
  costCenterName: string | null;
  costCenterNameAr: string | null;
  status: string;
  notes: string | null;
};

type OrderRow = {
  id: number;
  orderNumber: string;
  status: string;
  issueDate: string;
  expectedDate: string | null;
  currency: string;
  totalAmount: string;
  receivedAmount: string;
};

type InvoiceRow = {
  id: number;
  invoiceNumber: string;
  orderId: number | null;
  orderNumber: string | null;
  invoiceDate: string;
  dueDate: string | null;
  currency: string;
  totalAmount: string;
  paidAmount: string;
  status: string;
};

const CATEGORY_AR: Record<string, string> = {
  food: "أغذية",
  beverage: "مشروبات",
  housekeeping: "مستلزمات نظافة",
  engineering: "قطع غيار وصيانة",
  services: "خدمات",
  other: "أخرى",
};

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card p-4">
      <p className="mb-2 text-xs font-medium text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

export default function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const supplierId = Number(id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const backHref = `/${propertySlug || "all"}/suppliers`;

  const supplierQuery = useQuery({
    queryKey: ["supplier", supplierId, propertyId],
    queryFn: () =>
      apiGet<{ data: Supplier }>(
        `/api/suppliers/suppliers/${supplierId}`,
        propertyId,
      ),
    enabled: Number.isFinite(supplierId) && supplierId > 0,
  });

  const ordersQuery = useQuery({
    queryKey: ["supplier-orders", supplierId, propertyId],
    queryFn: () =>
      apiGet<{ data: OrderRow[] }>(
        `/api/procurement/orders?supplierId=${supplierId}&limit=50`,
        propertyId,
      ),
    enabled: Number.isFinite(supplierId) && supplierId > 0,
  });

  const invoicesQuery = useQuery({
    queryKey: ["supplier-invoices", supplierId, propertyId],
    queryFn: () =>
      apiGet<{ data: InvoiceRow[] }>(
        `/api/procurement/invoices?supplierId=${supplierId}&limit=50`,
        propertyId,
      ),
    enabled: Number.isFinite(supplierId) && supplierId > 0,
  });

  if (supplierQuery.isLoading) {
    return (
      <div className="p-6 text-[13px] text-muted-foreground">
        {ar ? "جارٍ التحميل…" : "Loading…"}
      </div>
    );
  }

  const supplier = supplierQuery.data?.data;
  if (!supplier) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-[13px] text-muted-foreground">
          {ar
            ? "لم يتم العثور على هذا المورد."
            : "This supplier was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "الموردون" : "Suppliers"}
          </Button>
        </Link>
      </div>
    );
  }

  const name =
    (ar ? supplier.nameAr : supplier.name) ||
    supplier.name ||
    supplier.nameAr ||
    "—";
  const orders = ordersQuery.data?.data ?? [];
  const invoices = invoicesQuery.data?.data ?? [];
  const orderTotal = orders.reduce(
    (sum, o) => sum + Number(o.totalAmount ?? 0),
    0,
  );
  const invoicedTotal = invoices.reduce(
    (sum, i) => sum + Number(i.totalAmount ?? 0),
    0,
  );
  const paidTotal = invoices.reduce(
    (sum, i) => sum + Number(i.paidAmount ?? 0),
    0,
  );
  const outstanding = Math.max(0, invoicedTotal - paidTotal);
  const currency = supplier.currency || "EGP";
  const refreshing = ordersQuery.isFetching || invoicesQuery.isFetching;

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar
            ? "المشتريات / الموردون / مورد"
            : "Procurement / Suppliers / Supplier"
        }
        title={name}
        subtitle={[
          supplier.code,
          ar
            ? CATEGORY_AR[supplier.category ?? ""] || supplier.category || "—"
            : supplier.category || "—",
          supplier.contactName,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "الموردون" : "Suppliers"}
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void supplierQuery.refetch();
                void ordersQuery.refetch();
                void invoicesQuery.refetch();
              }}
              disabled={refreshing}
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title={ar ? "الحالة" : "Status"}>
          <StatusChip
            status={supplier.status}
            label={
              supplier.status === "active"
                ? ar
                  ? "نشط"
                  : "Active"
                : ar
                  ? "موقوف"
                  : "Inactive"
            }
          />
        </Card>
        <Card title={ar ? "الشروط" : "Terms"}>
          <p className="text-sm">
            {supplier.paymentTermsDays} {ar ? "يوم" : "days"}
          </p>
          <p className="text-xs text-muted-foreground">{currency}</p>
        </Card>
        <Card title={ar ? "مركز التكلفة" : "Cost centre"}>
          <p className="text-sm">
            {(ar ? supplier.costCenterNameAr : supplier.costCenterName) ||
              supplier.costCenterName ||
              supplier.costCenterNameAr ||
              "—"}
          </p>
        </Card>
        <Card title={ar ? "الرقم الضريبي" : "Tax ID"}>
          <p className="text-sm" dir="ltr">
            {supplier.taxId || "—"}
          </p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card title={ar ? "التواصل" : "Contact"}>
          <div className="space-y-1 text-sm">
            <p className="flex items-center gap-2" dir="ltr">
              <Phone className="h-3.5 w-3.5 text-muted-foreground" />
              {supplier.phone || "—"}
            </p>
            <p className="flex items-center gap-2" dir="ltr">
              <Mail className="h-3.5 w-3.5 text-muted-foreground" />
              {supplier.email || "—"}
            </p>
          </div>
        </Card>
        <Card title={ar ? "ملاحظات" : "Notes"}>
          <p className="text-sm whitespace-pre-wrap">{supplier.notes || "—"}</p>
        </Card>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title={ar ? "أوامر الشراء" : "Purchase orders"}>
          <p className="text-lg font-semibold">{orders.length}</p>
          <p className="text-xs text-muted-foreground">
            {money(orderTotal, currency)}
          </p>
        </Card>
        <Card title={ar ? "المفوتر" : "Invoiced"}>
          <p className="text-lg font-semibold">
            {money(invoicedTotal, currency)}
          </p>
        </Card>
        <Card title={ar ? "المدفوع" : "Paid"}>
          <p className="text-lg font-semibold">{money(paidTotal, currency)}</p>
        </Card>
        <Card title={ar ? "المتبقي" : "Outstanding"}>
          <p
            className={`text-lg font-semibold ${outstanding > 0 ? "text-amber-600" : ""}`}
          >
            {money(outstanding, currency)}
          </p>
        </Card>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "أوامر الشراء" : "Purchase orders"}
        </h2>
        {orders.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا توجد أوامر شراء لهذا المورد."
              : "No orders for this supplier yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">{ar ? "الرقم" : "Number"}</th>
                  <th className="p-3 text-start">{ar ? "التاريخ" : "Date"}</th>
                  <th className="p-3 text-start">
                    {ar ? "الإجمالي" : "Total"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "المستلم" : "Received"}
                  </th>
                  <th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="border-t border-border/70">
                    <td className="p-3">
                      <Link
                        href={`/${propertySlug || "all"}/procurement/orders/${order.id}`}
                        className="text-primary hover:underline"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="p-3 text-xs">
                      {formatDate(order.issueDate)}
                    </td>
                    <td className="p-3 text-xs">
                      {money(order.totalAmount, order.currency || currency)}
                    </td>
                    <td className="p-3 text-xs">
                      {money(order.receivedAmount, order.currency || currency)}
                    </td>
                    <td className="p-3">
                      <StatusBadge status={order.status} ar={ar} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "فواتير الموردين" : "Supplier invoices"}
        </h2>
        {invoices.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا توجد فواتير لهذا المورد."
              : "No invoices for this supplier yet."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">
                    {ar ? "الفاتورة" : "Invoice"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "أمر الشراء" : "Order"}
                  </th>
                  <th className="p-3 text-start">{ar ? "التاريخ" : "Date"}</th>
                  <th className="p-3 text-start">
                    {ar ? "الإجمالي" : "Total"}
                  </th>
                  <th className="p-3 text-start">{ar ? "المدفوع" : "Paid"}</th>
                  <th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="border-t border-border/70">
                    <td className="p-3">
                      <Link
                        href={`/${propertySlug || "all"}/procurement/invoices/${invoice.id}`}
                        className="text-primary hover:underline"
                      >
                        {invoice.invoiceNumber}
                      </Link>
                    </td>
                    <td className="p-3 text-xs">
                      {invoice.orderId ? (
                        <Link
                          href={`/${propertySlug || "all"}/procurement/orders/${invoice.orderId}`}
                          className="text-primary hover:underline"
                        >
                          {invoice.orderNumber ?? `#${invoice.orderId}`}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="p-3 text-xs">
                      {formatDate(invoice.invoiceDate)}
                    </td>
                    <td className="p-3 text-xs">
                      {money(invoice.totalAmount, invoice.currency || currency)}
                    </td>
                    <td className="p-3 text-xs">
                      {money(invoice.paidAmount, invoice.currency || currency)}
                    </td>
                    <td className="p-3">
                      <StatusBadge status={invoice.status} ar={ar} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
