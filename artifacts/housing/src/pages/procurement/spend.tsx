/**
 * Procurement · spend.
 *
 * The report a buyer and a hotel manager both ask for: where the money went,
 * split the two ways it gets asked about, by supplier and by cost centre, over
 * a date range on the order's issue date. Draft and cancelled orders are out,
 * so the figure is committed spend rather than intention.
 *
 * Both tables come from one read, so the totals always agree with the rows
 * below them, and the CSV is built from the same numbers on screen.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { apiGet, money, useActivePropertyId } from "./shared";
import { PermissionGate } from "@/components/ui/permission-gate";

type SupplierRow = {
  supplierId: number | null;
  supplierName: string | null;
  supplierNameAr: string | null;
  orders: number;
  value: number;
};

type CostCenterRow = {
  costCenterId: number | null;
  costCenterName: string | null;
  costCenterNameAr: string | null;
  orders: number;
  value: number;
};

type DepartmentRow = {
  department: string | null;
  orders: number;
  value: number;
};

type SpendReport = {
  from: string | null;
  to: string | null;
  totals: { orders: number; value: number };
  bySupplier: SupplierRow[];
  byCostCenter: CostCenterRow[];
  byDepartment: DepartmentRow[];
};

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export default function ProcurementSpendPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();

  const [from, setFrom] = useState(() => isoDaysAgo(90));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));

  const query = useQuery({
    queryKey: ["/api/procurement/spend", propertyId, from, to],
    queryFn: () =>
      apiGet<{ data: SpendReport }>(
        `/api/procurement/spend?from=${from}&to=${to}`,
        propertyId,
      ),
    enabled: !!propertyId,
    retry: false,
  });

  const report = query.data?.data;
  const bySupplier = report?.bySupplier ?? [];
  const byCostCenter = report?.byCostCenter ?? [];
  const byDepartment = report?.byDepartment ?? [];
  const totalValue = report?.totals.value ?? 0;

  const exportCsv = useMemo(
    () => () => {
      const lines: string[] = [];
      lines.push(
        [
          ar ? "المورد" : "Supplier",
          ar ? "عدد الأوامر" : "Orders",
          ar ? "القيمة" : "Value",
        ].join(","),
      );
      for (const row of bySupplier) {
        const name =
          (ar ? row.supplierNameAr : row.supplierName) ||
          row.supplierName ||
          "—";
        lines.push(
          [`"${String(name).replace(/"/g, '""')}"`, row.orders, row.value].join(
            ",",
          ),
        );
      }
      lines.push("");
      lines.push(
        [
          ar ? "مركز التكلفة" : "Cost centre",
          ar ? "عدد الأوامر" : "Orders",
          ar ? "القيمة" : "Value",
        ].join(","),
      );
      for (const row of byCostCenter) {
        const name =
          (ar ? row.costCenterNameAr : row.costCenterName) ||
          row.costCenterName ||
          "—";
        lines.push(
          [`"${String(name).replace(/"/g, '""')}"`, row.orders, row.value].join(
            ",",
          ),
        );
      }
      lines.push("");
      lines.push(
        [
          ar ? "القسم" : "Department",
          ar ? "عدد الأوامر" : "Orders",
          ar ? "القيمة" : "Value",
        ].join(","),
      );
      for (const row of byDepartment) {
        const name = row.department || (ar ? "بلا قسم" : "No department");
        lines.push(
          [`"${String(name).replace(/"/g, '""')}"`, row.orders, row.value].join(
            ",",
          ),
        );
      }
      const blob = new Blob(["\uFEFF" + lines.join("\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `procurement-spend-${from}-${to}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    },
    [ar, bySupplier, byCostCenter, byDepartment, from, to],
  );

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={ar ? "المشتريات / تقرير الإنفاق" : "Procurement / Spend"}
        title={ar ? "الإنفاق على المشتريات" : "Procurement spend"}
        subtitle={
          ar
            ? "أوامر الشراء المعتمدة فقط، بلا مسودات ولا ملغاة، حسب تاريخ الإصدار"
            : "Committed purchase orders only, no drafts or cancellations, by issue date"
        }
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw
                className={`h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
            <PermissionGate module="procurement" action="export">
              <Button
                variant="outline"
                size="sm"
                onClick={exportCsv}
                className="gap-1.5"
              >
                <Download className="h-4 w-4" />
                {ar ? "تصدير" : "Export"}
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="from" className="text-xs">
            {ar ? "من" : "From"}
          </Label>
          <Input
            id="from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-40"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="to" className="text-xs">
            {ar ? "إلى" : "To"}
          </Label>
          <Input
            id="to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="w-40"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "إجمالي الإنفاق" : "Total spend"}
          </p>
          <p className="text-lg font-semibold">{money(totalValue)}</p>
        </div>
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            {ar ? "عدد أوامر الشراء" : "Purchase orders"}
          </p>
          <p className="text-lg font-semibold">{report?.totals.orders ?? 0}</p>
        </div>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {ar ? "حسب المورد" : "By supplier"}
        </h2>
        {bySupplier.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا يوجد إنفاق مسجَّل في هذه الفترة."
              : "No committed spend in this period."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">
                    {ar ? "المورد" : "Supplier"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "الأوامر" : "Orders"}
                  </th>
                  <th className="p-3 text-start">{ar ? "القيمة" : "Value"}</th>
                  <th className="p-3 text-start">{ar ? "النسبة" : "Share"}</th>
                </tr>
              </thead>
              <tbody>
                {bySupplier.map((row) => (
                  <tr
                    key={row.supplierId ?? "none"}
                    className="border-t border-border/70"
                  >
                    <td className="p-3">
                      {(ar ? row.supplierNameAr : row.supplierName) ||
                        row.supplierName ||
                        "—"}
                    </td>
                    <td className="p-3 text-xs">{row.orders}</td>
                    <td className="p-3 text-xs">{money(row.value)}</td>
                    <td className="p-3 text-xs text-muted-foreground">
                      {totalValue > 0
                        ? `${Math.round((row.value / totalValue) * 100)}%`
                        : "—"}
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
          {ar ? "حسب مركز التكلفة" : "By cost centre"}
        </h2>
        {byCostCenter.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا يوجد إنفاق مسجَّل في هذه الفترة."
              : "No committed spend in this period."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">
                    {ar ? "مركز التكلفة" : "Cost centre"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "الأوامر" : "Orders"}
                  </th>
                  <th className="p-3 text-start">{ar ? "القيمة" : "Value"}</th>
                  <th className="p-3 text-start">{ar ? "النسبة" : "Share"}</th>
                </tr>
              </thead>
              <tbody>
                {byCostCenter.map((row) => (
                  <tr
                    key={row.costCenterId ?? "none"}
                    className="border-t border-border/70"
                  >
                    <td className="p-3">
                      {(ar ? row.costCenterNameAr : row.costCenterName) ||
                        row.costCenterName ||
                        (ar ? "بلا مركز" : "No centre")}
                    </td>
                    <td className="p-3 text-xs">{row.orders}</td>
                    <td className="p-3 text-xs">{money(row.value)}</td>
                    <td className="p-3 text-xs text-muted-foreground">
                      {totalValue > 0
                        ? `${Math.round((row.value / totalValue) * 100)}%`
                        : "—"}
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
          {ar ? "حسب القسم" : "By department"}
        </h2>
        {byDepartment.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {ar
              ? "لا يوجد إنفاق مسجَّل في هذه الفترة."
              : "No committed spend in this period."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-xs text-muted-foreground">
                  <th className="p-3 text-start">
                    {ar ? "القسم" : "Department"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "الأوامر" : "Orders"}
                  </th>
                  <th className="p-3 text-start">{ar ? "القيمة" : "Value"}</th>
                  <th className="p-3 text-start">{ar ? "النسبة" : "Share"}</th>
                </tr>
              </thead>
              <tbody>
                {byDepartment.map((row) => (
                  <tr
                    key={row.department ?? "none"}
                    className="border-t border-border/70"
                  >
                    <td className="p-3">
                      {row.department || (ar ? "بلا قسم" : "No department")}
                    </td>
                    <td className="p-3 text-xs">{row.orders}</td>
                    <td className="p-3 text-xs">{money(row.value)}</td>
                    <td className="p-3 text-xs text-muted-foreground">
                      {totalValue > 0
                        ? `${Math.round((row.value / totalValue) * 100)}%`
                        : "—"}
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
