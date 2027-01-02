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
import { showPrintPreview } from "@/lib/print-preview";
import { PAYROLL_STATUS, apiGet, money, useActivePropertyId } from "./shared";
import { payslipHtml, payslipsHtml } from "./payslip";

type Run = {
  id: number;
  period: string;
  status: string;
  employeeCount: number;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  totalIncomeTax?: string;
  totalEmployeeInsurance?: string;
  totalEmployerInsurance?: string;
  isPartial?: boolean;
  approvedBy: string;
};

type Line = {
  id: number;
  employeeName: string;
  basicSalary: string;
  allowances: string;
  overtime: string;
  deductions: string;
  net: string;
  incomeTax?: string;
  employeeInsurance?: string;
  employerInsurance?: string;
  department?: string;
};

type Branch = {
  key: string;
  nameAr: string;
  nameEn: string;
  status: "grounded" | "not_configured";
  employeeRate: number;
  employerRate: number;
  source: string;
};

type RunDetail = { run: Run; lines: Line[]; ledger?: JournalEntry[] };

export default function PayrollRunPage() {
  const params = useParams<{ id: string }>();
  const runId = Number(params.id);
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty() as { propertySlug?: string };
  const { can } = usePermission();

  const branchesQuery = useQuery({
    queryKey: ["hr", "payroll", "branches", propertyId],
    queryFn: () =>
      apiGet<{
        data: { branches: Branch[]; partial: boolean; taxSource: string };
      }>("/api/hr/payroll/insurance-branches", propertyId),
    enabled: !!propertyId,
  });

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
  const branches = branchesQuery.data?.data.branches ?? [];
  const missingBranches = branches.filter((b) => b.status !== "grounded");
  // The printed payslip carries the branch state, so the paper says the net is
  // partial in the same words the screen does.
  const runForPrint = { ...run, branches };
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
                onClick={() =>
                  showPrintPreview(payslipsHtml(runForPrint, lines))
                }
              >
                <Printer className="h-4 w-4 me-2" />
                {ar ? "طباعة الكشوف" : "Print payslips"}
              </Button>
            )}
          </>
        }
      />

      {run.isPartial && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[12.5px] leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          <strong>{ar ? "كشف غير مكتمل:" : "Partial run:"}</strong>{" "}
          {ar
            ? "الصافي محسوب على فروع التأمينات المفعّلة فقط، وليس قيمة نهائية للصرف."
            : "The net is computed on the insurance branches that are configured, and is not a final payable figure."}
          {missingBranches.length > 0 && (
            <>
              {" "}
              {ar ? "غير مفعّل بعد: " : "Not configured yet: "}
              {missingBranches
                .map((b) => (ar ? b.nameAr : b.nameEn))
                .join("، ")}
              {"."}
            </>
          )}
        </div>
      )}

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
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "تأمينات - حصة العامل" : "Employee NI"}
              </dt>
              <dd className="tabular-nums">
                {money(run.totalEmployeeInsurance ?? 0)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "ضريبة كسب العمل" : "Income tax"}
              </dt>
              <dd className="tabular-nums">{money(run.totalIncomeTax ?? 0)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {ar ? "تأمينات - حصة الشركة" : "Employer NI"}
              </dt>
              <dd className="tabular-nums">
                {money(run.totalEmployerInsurance ?? 0)}
              </dd>
            </div>
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-[15px] font-semibold">
              <dt>
                {ar ? "الصافي" : "Net"}
                {run.isPartial && (
                  <span className="ms-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                    {ar ? "غير نهائي" : "not final"}
                  </span>
                )}
              </dt>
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
                  <th className="p-3 text-end w-24">
                    {ar ? "استقطاعات أخرى" : "Other deductions"}
                  </th>
                  <th className="p-3 text-end w-24">
                    {ar ? "تأمينات العامل" : "Employee NI"}
                  </th>
                  <th className="p-3 text-end w-24">
                    {ar ? "ضريبة كسب العمل" : "Income tax"}
                  </th>
                  <th className="p-3 text-end w-28">{ar ? "الصافي" : "Net"}</th>
                  <th className="p-3 text-end w-28">
                    {ar ? "حصة الشركة من التأمينات" : "Employer NI"}
                  </th>
                  <th className="p-3 w-10" />
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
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
                    <td className="p-3">{line.employeeName}</td>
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
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {money(line.employeeInsurance ?? 0)}
                    </td>
                    <td className="p-3 text-end tabular-nums">
                      {money(line.incomeTax ?? 0)}
                    </td>
                    <td className="p-3 text-end tabular-nums font-medium">
                      {money(line.net)}
                    </td>
                    <td className="p-3 text-end tabular-nums text-muted-foreground">
                      {money(line.employerInsurance ?? 0)}
                    </td>
                    <td className="p-3">
                      {can("hr", "export") && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={ar ? "طباعة القسيمة" : "Print payslip"}
                          onClick={() =>
                            showPrintPreview(payslipHtml(runForPrint, line))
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
        emptyAr="لم يصل لهذا الكشف قيد في الدفتر. إن كان الشهر مغلقاً أو الحساب غير موجود فقد رُفض الترحيل عند الاعتماد، والكشف محفوظ كما هو."
        emptyEn="This run has no entry in the books. If the month was closed or an account was missing the posting was refused at approval; the run itself is still recorded."
      />
    </div>
  );
}
