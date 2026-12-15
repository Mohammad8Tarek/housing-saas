/**
 * Procurement · Three-way match.
 *
 * Ordered, received, invoiced - the three numbers that should agree by the end
 * of the buy cycle. This screen lists every live order with the three values
 * side by side and says what is wrong when they disagree: goods still to come,
 * an invoice still to arrive, or a supplier billing more than was received.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, FileText } from "lucide-react";
import { Input } from "@/components/ui/input";
import { TableSkeleton } from "@/components/ui/page-states";
import { useLanguage } from "@/context/LanguageContext";
import { apiGet, money, useActivePropertyId } from "./shared";

type MatchRow = {
  orderId: number;
  orderNumber: string | null;
  supplierName: string;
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
      tone: "bg-emerald-50 text-emerald-700 border-emerald-200",
    },
    awaiting_receipt: {
      en: "Awaiting receipt",
      ar: "بانتظار الاستلام",
      tone: "bg-slate-50 text-slate-700 border-slate-200",
    },
    awaiting_invoice: {
      en: "Awaiting invoice",
      ar: "بانتظار الفاتورة",
      tone: "bg-amber-50 text-amber-700 border-amber-200",
    },
    variance: {
      en: "Variance",
      ar: "فرق",
      tone: "bg-rose-50 text-rose-700 border-rose-200",
    },
    over_invoiced: {
      en: "Billed over received",
      ar: "فاتورة أكبر من المستلم",
      tone: "bg-rose-50 text-rose-700 border-rose-200",
    },
    over_received: {
      en: "Received over ordered",
      ar: "مستلم أكبر من المطلوب",
      tone: "bg-amber-50 text-amber-700 border-amber-200",
    },
  };

export default function ThreeWayMatchPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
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
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {ar ? "المطابقة الثلاثية" : "Three-way match"}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          {ar
            ? "المطلوب مقابل المستلم مقابل المفوتر، أمراً بأمر."
            : "Ordered against received against invoiced, order by order."}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border bg-card p-4 flex items-start gap-3"
          >
            <div className="rounded-lg bg-primary/10 p-2">
              <card.icon className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{card.label}</p>
              <p className="text-xl font-semibold mt-1">{card.value}</p>
            </div>
          </div>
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
            className={`text-sm rounded-md border px-3 py-1.5 ${
              status === key ? "bg-primary/10 border-primary/40" : ""
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border bg-card overflow-x-auto">
        {report.isLoading ? (
          <div className="p-4">
            <TableSkeleton rows={6} />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            {ar
              ? "لا توجد أوامر شراء في هذه الحالة."
              : "No purchase orders in this state."}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="text-start px-4 py-2">
                  {ar ? "الأمر" : "Order"}
                </th>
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
                <th className="text-end px-4 py-2">
                  {ar ? "المدفوع" : "Paid"}
                </th>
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
                  <tr key={row.orderId} className="border-t">
                    <td className="px-4 py-2 font-mono text-xs">
                      {row.orderNumber ?? row.orderId}
                    </td>
                    <td className="px-4 py-2">{row.supplierName || "-"}</td>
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
                        Math.abs(row.variance) > 0.01 ? "text-rose-600" : ""
                      }`}
                    >
                      {row.variance === 0
                        ? "-"
                        : money(row.variance, row.currency)}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${
                          label?.tone ?? "border-slate-200 bg-slate-50"
                        }`}
                      >
                        {ar
                          ? (label?.ar ?? row.matchStatus)
                          : (label?.en ?? row.matchStatus)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
