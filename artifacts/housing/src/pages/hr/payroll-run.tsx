/**
 * HR · one payroll run.
 *
 * The run on a page of its own: the period, its totals, every member's line
 * with what was earned and what was deducted, the payslips it prints, and the
 * journal entry it posted. The accounting screen links here, so a payroll
 * figure in the books can be followed back to the run that caused it.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowLeft, Printer, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import {
  JournalEntriesCard,
  type JournalEntry,
} from "@/components/journal-entries";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useProperty } from "@/context/PropertyContext";
import { usePrintDocument } from "@/lib/use-print-document";
import { PAYROLL_STATUS, apiGet, money, useActivePropertyId } from "./shared";
import {
  deductionParts,
  payslipName,
  payrollSheet,
  payslip,
  type PayslipLine,
} from "./payslip";

type Run = {
  id: number;
  period: string;
  status: string;
  employeeCount: number;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  totalAbsence: string;
  totalInsurance: string;
  totalTax: string;
  totalEmployerInsurance: string;
  approvedBy: string;
};

type Line = PayslipLine & { id: number };

type RunDetail = { run: Run; lines: Line[]; ledger?: JournalEntry[] };

export default function PayrollRunPage() {
  const params = useParams<{ id: string }>();
  const runId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();
  const print = usePrintDocument();

  const query = useQuery({
    queryKey: ["hr", "payroll", "run", propertyId, runId],
    queryFn: () =>
      apiGet<{ data: RunDetail }>(`/api/hr/payroll/${runId}`, propertyId),
    enabled: Number.isFinite(runId) && runId > 0 && !!propertyId,
  });

  const backHref = `/${propertySlug || "all"}/hr/payroll`;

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
          {ar ? "لم يُعثر على كشف الرواتب." : "This payroll run was not found."}
        </p>
        <Link href={backHref}>
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 me-2" />
            {ar ? "الرواتب" : "Payroll"}
          </Button>
        </Link>
      </div>
    );
  }

  const { run, lines } = data;
  const ledger = data.ledger ?? [];
  const draft = run.status === "draft";
  const statusLabel = ar
    ? (PAYROLL_STATUS[run.status]?.ar ?? run.status)
    : (PAYROLL_STATUS[run.status]?.en ?? run.status);

  return (
    <div className="p-4 md:p-6 space-y-5">
      <PageHeader
        breadcrumb={
          ar ? "الموارد البشرية / الرواتب / كشف" : "HR / Payroll / Run"
        }
        title={run.period}
        subtitle={[
          `${run.employeeCount} ${
            ar ? "مشترك" : run.employeeCount === 1 ? "member" : "members"
          }`,
          run.approvedBy
            ? `${ar ? "اعتمده" : "Approved by"} ${run.approvedBy}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            <Link href={backHref}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4 me-2" />
                {ar ? "الرواتب" : "Payroll"}
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={() => query.refetch()}>
              <RefreshCw className="h-4 w-4 me-2" />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {can("hr", "export") && (
              <Button
                size="sm"
                onClick={() => void print((ar) => payrollSheet(run, lines, ar))}
              >
                <Printer className="h-4 w-4 me-2" />
                {ar ? "طباعة الكشوف" : "Print payslips"}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">
              {ar ? "الكشف" : "The run"}
            </h2>
            <StatusChip status={run.status} label={statusLabel} />
          </div>
          <dl className="space-y-1 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "عدد المشتركين" : "Members"}
              </dt>
              <dd className="tabular-nums">{run.employeeCount}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "الإجمالي" : "Gross"}
              </dt>
              <dd className="tabular-nums">{money(run.totalGross)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "الاستقطاعات" : "Deductions"}
              </dt>
              <dd className="tabular-nums">{money(run.totalDeductions)}</dd>
            </div>
            {(
              [
                [
                  ar ? "منها غياب وتأخير" : "Unpaid time in it",
                  run.totalAbsence,
                ],
                [
                  ar ? "منها تأمينات المشتركين" : "Members' insurance in it",
                  run.totalInsurance,
                ],
                [ar ? "منها ضريبة" : "Tax in it", run.totalTax],
                [
                  ar
                    ? "حصة الشركة في التأمينات (فوق الإجمالي)"
                    : "Employer insurance (on top)",
                  run.totalEmployerInsurance,
                ],
              ] as const
            )
              .filter(([, amount]) => Number(amount))
              .map(([label, amount]) => (
                <div key={label} className="flex justify-between text-xs">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="tabular-nums">{money(amount)}</dd>
                </div>
              ))}
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-[15px] font-semibold">
              <dt>{ar ? "الصافي" : "Net"}</dt>
              <dd className="tabular-nums">{money(run.totalNet)}</dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-2 rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border p-3">
            <h2 className="text-[14px] font-semibold">
              {ar ? "السطور" : "Lines"}
            </h2>
            <span className="text-xs text-muted-foreground">
              {lines.length}{" "}
              {ar ? "سطر" : lines.length === 1 ? "line" : "lines"}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="p-3 text-start">
                    {ar ? "المشترك" : "Member"}
                  </th>
                  <th className="p-3 text-end w-24">
                    {ar ? "الأساسي" : "Basic"}
                  </th>
                  <th className="p-3 text-end w-24">
                    {ar ? "البدلات" : "Allowances"}
                  </th>
                  <th className="p-3 text-end w-24">
                    {ar ? "إضافي" : "Overtime"}
                  </th>
                  <th className="p-3 text-end w-44">
                    {ar ? "استقطاعات" : "Deductions"}
                  </th>
                  <th className="p-3 text-end w-28">{ar ? "الصافي" : "Net"}</th>
                  <th className="p-3 w-10" />
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="p-4 text-[12.5px] text-muted-foreground"
                    >
                      {ar
                        ? "لا توجد سطور في هذا الكشف."
                        : "This run has no lines."}
                    </td>
                  </tr>
                )}
                {lines.map((line) => (
                  <tr key={line.id} className="border-t border-border/70">
                    <td className="p-3">{payslipName(line, ar)}</td>
                    <td className="p-3 text-end tabular-nums">
                      {money(line.basicSalary)}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {money(line.allowances)}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {money(line.overtime)}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {money(line.deductions)}
                      {deductionParts(line, ar).map(([label, amount]) => (
                        <div
                          key={label}
                          className="text-[11px] text-muted-foreground"
                        >
                          {label} {money(amount)}
                        </div>
                      ))}
                    </td>
                    <td className="p-3 text-end tabular-nums font-medium">
                      {money(line.net)}
                    </td>
                    <td className="p-3">
                      {can("hr", "export") && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={ar ? "طباعة القسيمة" : "Print payslip"}
                          onClick={() =>
                            void print((ar) => payslip(run, line, ar))
                          }
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <JournalEntriesCard
        entries={ledger}
        ar={ar}
        emptyAr={
          draft
            ? "هذا الكشف ما زال مسودة. قيده يُرحَّل إلى الدفتر عند الاعتماد."
            : "لم يصل لهذا الكشف قيد في الدفتر. إن كان الشهر مغلقاً أو الحساب غير موجود فقد رُفض الترحيل عند الاعتماد، والكشف محفوظ كما هو."
        }
        emptyEn={
          draft
            ? "This run is still a draft. Its entry reaches the books when it is approved."
            : "This run has no entry in the books. If the month was closed or an account was missing the posting was refused at approval; the run itself is still recorded."
        }
      />
    </div>
  );
}
