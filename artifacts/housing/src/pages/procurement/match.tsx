/**
 * Procurement · Three-way match.
 *
 * Ordered, received, invoiced - the three numbers that should agree by the end
 * of the buy cycle. This screen lists every live order with the three values
 * side by side and says what is wrong when they disagree: goods still to come,
 * an invoice still to arrive, or a supplier billing more than was received.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, FileText } from "lucide-react";
import { Input } from "@/components/ui/input";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusChip } from "@/components/ui/status-chip";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { Link } from "wouter";
import { useLanguage } from "@/context/LanguageContext";
import { useProperty } from "@/context/PropertyContext";
import { apiGet, money, useActivePropertyId } from "./shared";

type MatchRow = {
  orderId: number;
  orderNumber: string | null;
  supplierId: number;
  supplierName: string;
  supplierNameAr?: string | null;
  orderStatus: string;
  issueDate: string;
  currency: string;
  orderedValue: number;
  receivedValue: number;
  invoicedValue: number;
  paidValue: number;
  invoiceCount: number;
  variance: number;
  matchStatus: string;
};

type MatchSummary = {
  orders: number;
  matched: number;
  awaitingReceipt: number;
  awaitingInvoice: number;
  variances: number;
  varianceValue: number;
};

const STATUS_LABELS: Record<string, { en: string; ar: string; tone: string }> =
  {
    matched: {
      en: "Matched",
      ar: "مطابق",
      tone: "bg-status-approved-bg text-status-approved-text border-status-approved-text/40",
    },
    awaiting_receipt: {
      en: "Awaiting receipt",
      ar: "بانتظار الاستلام",
      tone: "bg-slate-50 text-slate-700 border-slate-200",
    },
    awaiting_invoice: {
      en: "Awaiting invoice",
      ar: "بانتظار الفاتورة",
      tone: "bg-status-low-bg text-status-low-text border-status-low-text/40",
    },
    variance: {
      en: "Variance",
      ar: "فرق",
      tone: "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40",
    },
    over_invoiced: {
      en: "Billed over received",
      ar: "فاتورة أكبر من المستلم",
      tone: "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40",
    },
    over_received: {
      en: "Received over ordered",
      ar: "مستلم أكبر من المطلوب",
      tone: "bg-status-low-bg text-status-low-text border-status-low-text/40",
    },
  };

export default function ThreeWayMatchPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const propertyId = useActivePropertyId();
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");

  const report = useQuery({
    queryKey: ["/api/procurement/match", propertyId, status],
    queryFn: () =>
      apiGet<{ success: boolean; data: MatchRow[]; summary: MatchSummary }>(
        `/api/procurement/match${status !== "all" ? `?status=${status}` : ""}`,
        propertyId,
      ),
    enabled: !!propertyId,
    staleTime: 20_000,
    retry: false,
  });

  const rows = (report.data?.data ?? []).filter((row) => {
    if (!search) return true;
    const needle = search.toLowerCase();
    return (
      (row.orderNumber ?? "").toLowerCase().includes(needle) ||
      row.supplierName.toLowerCase().includes(needle)
    );
  });
  const summary = report.data?.summary;

  const cards = [
    {
      label: ar ? "مطابق" : "Matched",
      value: String(summary?.matched ?? 0),
      icon: CheckCircle2,
      tone: "gold" as const,
    },
    {
      label: ar ? "بانتظار الاستلام" : "Awaiting receipt",
      value: String(summary?.awaitingReceipt ?? 0),
      icon: Clock,
    },
    {
      label: ar ? "بانتظار الفاتورة" : "Awaiting invoice",
      value: String(summary?.awaitingInvoice ?? 0),
      icon: FileText,
    },
    {
      label: ar ? "فروق" : "Variances",
      value: money(summary?.varianceValue ?? 0),
      icon: AlertTriangle,
      tone: "alert" as const,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={ar ? "سلسلة التوريد" : "Supply chain"}
        title={pageName("threeWayMatch", ar)}
        subtitle={
          ar
            ? "المطلوب مقابل المستلم مقابل المفوتر، أمراً بأمر."
            : "Ordered against received against invoiced, order by order."
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <KpiCard
            key={card.label}
            label={card.label}
            value={card.value}
            icon={card.icon}
            tone={card.tone}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            ar ? "ابحث بأمر الشراء أو المورد" : "Search order or supplier"
          }
          className="max-w-xs"
        />
        {[
          ["all", ar ? "الكل" : "All"],
          ["variance", ar ? "فروق" : "Variance"],
          ["over_invoiced", ar ? "فاتورة أكبر" : "Billed over received"],
          ["awaiting_invoice", ar ? "بانتظار الفاتورة" : "Awaiting invoice"],
          ["awaiting_receipt", ar ? "بانتظار الاستلام" : "Awaiting receipt"],
          ["matched", ar ? "مطابق" : "Matched"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatus(key)}
            className={`rounded-lg border px-3 py-2 text-[12.5px] ${
              status === key
                ? "border-primary/40 bg-primary/10 text-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <TableShell
        loading={report.isLoading}
        isEmpty={rows.length === 0}
        skeletonRows={6}
        empty={
          <EmptyState
            title={
              ar ? "لا توجد أوامر في هذه الحالة" : "No orders in this state"
            }
            description={
              ar
                ? "غيّر الفلتر، أو أنشئ أمر شراء ليظهر في المطابقة."
                : "Change the filter, or raise a purchase order and it appears here."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-start px-4 py-2">{ar ? "الأمر" : "Order"}</th>
              <th className="text-start px-4 py-2">
                {ar ? "المورد" : "Supplier"}
              </th>
              <th className="text-end px-4 py-2">
                {ar ? "المطلوب" : "Ordered"}
              </th>
              <th className="text-end px-4 py-2">
                {ar ? "المستلم" : "Received"}
              </th>
              <th className="text-end px-4 py-2">
                {ar ? "المفوتر" : "Invoiced"}
              </th>
              <th className="text-end px-4 py-2">{ar ? "المدفوع" : "Paid"}</th>
              <th className="text-end px-4 py-2">
                {ar ? "الفرق" : "Variance"}
              </th>
              <th className="text-start px-4 py-2">
                {ar ? "الحالة" : "Status"}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const label = STATUS_LABELS[row.matchStatus];
              return (
                <tr
                  key={row.orderId}
                  className="border-t border-border/70 hover:bg-muted/40"
                >
                  <td className="px-4 py-2 font-mono text-xs">
                    <Link
                      href={`/${propertySlug || "all"}/procurement/orders/${row.orderId}`}
                      className="text-primary hover:underline"
                    >
                      {row.orderNumber ?? row.orderId}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    {row.supplierId ? (
                      <Link
                        href={`/${propertySlug || "all"}/suppliers/${row.supplierId}`}
                        className="text-primary hover:underline"
                      >
                        {ar && row.supplierNameAr
                          ? row.supplierNameAr
                          : row.supplierName || "-"}
                      </Link>
                    ) : (
                      (ar && row.supplierNameAr
                        ? row.supplierNameAr
                        : row.supplierName) || "-"
                    )}
                  </td>
                  <td className="px-4 py-2 text-end font-mono">
                    {money(row.orderedValue, row.currency)}
                  </td>
                  <td className="px-4 py-2 text-end font-mono">
                    {money(row.receivedValue, row.currency)}
                  </td>
                  <td className="px-4 py-2 text-end font-mono">
                    {money(row.invoicedValue, row.currency)}
                  </td>
                  <td className="px-4 py-2 text-end font-mono">
                    {money(row.paidValue, row.currency)}
                  </td>
                  <td
                    className={`px-4 py-2 text-end font-mono ${
                      Math.abs(row.variance) > 0.01
                        ? "text-status-rejected-text"
                        : ""
                    }`}
                  >
                    {row.variance === 0
                      ? "-"
                      : money(row.variance, row.currency)}
                  </td>
                  <td className="px-4 py-2">
                    <StatusChip
                      status={row.matchStatus}
                      label={
                        ar
                          ? (label?.ar ?? row.matchStatus)
                          : (label?.en ?? row.matchStatus)
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableShell>
    </div>
  );
}
