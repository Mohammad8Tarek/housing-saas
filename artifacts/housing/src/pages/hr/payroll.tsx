/**
 * HR · Payroll.
 *
 * One run per month. A draft is built from the active employees and their
 * salaries; it is approved only when its lines add up to the totals it posts,
 * and it is paid only after approval. The run keeps the name each employee was
 * paid under, so a later rename never rewrites a month that has already been
 * paid.
 */
import { pageName } from "@/config/page-names";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Download, Plus, Wallet } from "lucide-react";
import {
  CollectMoneyDialog,
  type MoneyMethod,
} from "@/components/collect-money-dialog";
import { warnIfNotPosted } from "@/lib/ledger-toast";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { usePrintDocument } from "@/lib/use-print-document";
import { useLocation } from "wouter";
import {
  PAYROLL_STATUS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
} from "./shared";
import { PayRulesDialog } from "./pay-rules";
import {
  payrollSheet,
  payslip,
  payslipName,
  typedDeductions,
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
  approvedBy: string;
};

type Line = PayslipLine & { id: number };

export default function HrPayrollPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();

  const downloadRegister = async () => {
    const base = getApiBaseUrl();
    const response = await fetch(
      `${base}/api/hr/payroll/export.csv?propertyId=${propertyId}`,
      { credentials: "include" },
    );
    if (!response.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "payroll-register.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  const { can } = usePermission();
  const print = usePrintDocument();

  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [openRunId, setOpenRunId] = useState<number | null>(null);
  const [payRun, setPayRun] = useState<Run | null>(null);
  const [editLine, setEditLine] = useState<{
    id: number;
    overtime: string;
    absence: string;
    deductions: string;
  } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const runsQuery = useQuery({
    queryKey: ["hr", "payroll", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Run[] }>("/api/hr/payroll", propertyId),
    enabled: Boolean(propertyId),
  });

  const runQuery = useQuery({
    queryKey: ["hr", "payroll", "run", propertyId, openRunId],
    queryFn: () =>
      apiGet<{ success: boolean; data: { run: Run; lines: Line[] } }>(
        `/api/hr/payroll/${openRunId}`,
        propertyId,
      ),
    enabled: Boolean(propertyId && openRunId),
  });

  const runs = runsQuery.data?.data ?? [];
  const detail = runQuery.data?.data;
  const editable = detail?.run.status === "draft" && can("hr", "run_payroll");

  const createMutation = useMutation({
    mutationFn: () =>
      apiSend("/api/hr/payroll", "POST", { period }, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم إنشاء مسودة الرواتب" : "Payroll draft created");
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const approveMutation = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/hr/payroll/${id}/approve`, "POST", {}, propertyId),
    onSuccess: (res: any) => {
      toast.success(ar ? "تم اعتماد الكشف" : "Payroll approved");
      if (res?.ledger && res.ledger.posted === false) {
        toast.warning(
          ar
            ? `لم يُسجَّل القيد: ${res.ledger.reason}`
            : `Not posted to the ledger: ${res.ledger.reason}`,
        );
      }
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const lineMutation = useMutation({
    mutationFn: (input: {
      lineId: number;
      overtime: string;
      absence: string;
      deductions: string;
    }) =>
      apiSend(
        `/api/hr/payroll/${openRunId}/lines/${input.lineId}`,
        "PATCH",
        {
          overtime: input.overtime || "0",
          absence: input.absence || "0",
          deductions: input.deductions || "0",
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم تحديث السطر" : "Line updated");
      setEditLine(null);
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const payMutation = useMutation({
    mutationFn: (input: { id: number; paymentMethod: MoneyMethod }) =>
      apiSend<any>(
        `/api/hr/payroll/${input.id}/pay`,
        "POST",
        { paymentMethod: input.paymentMethod },
        propertyId,
      ),
    onSuccess: (res) => {
      toast.success(ar ? "تم تسجيل الصرف" : "Payroll marked paid");
      warnIfNotPosted(res, ar);
      setPayRun(null);
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/hr/payroll/${id}`, "DELETE", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم حذف المسودة" : "Draft deleted");
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // One member's payslip, and the whole run's sheet. Both are built in
  // ./payslip so a run's own page prints exactly the same paper.
  const printPayslip = (line: Line) => {
    if (!detail) return;
    void print((ar) => payslip(detail.run, line, ar));
  };

  const printPayslips = () => {
    if (!detail) return;
    void print((ar) => payrollSheet(detail.run, detail.lines, ar));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={pageName("payroll", ar)}
        subtitle={
          ar
            ? "كشف شهري من سطور المشتركين، لا يُعتمد إلا إذا طابق إجماليه."
            : "A monthly run built from member lines, approved only when it balances."
        }
        actions={
          <div className="flex items-center gap-2">
            {can("hr", "export") && (
              <Button variant="outline" size="sm" onClick={downloadRegister}>
                <Download className="me-2 h-4 w-4" />
                {ar ? "تصدير السجل" : "Export register"}
              </Button>
            )}
            {can("hr", "view_salary") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRulesOpen(true)}
              >
                {ar ? "قواعد المرتبات" : "Pay rules"}
              </Button>
            )}
            {can("hr", "run_payroll") && (
              <>
                <Input
                  type="month"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="w-40"
                />
                <Button
                  size="sm"
                  onClick={() => createMutation.mutate()}
                  disabled={createMutation.isPending}
                >
                  <Plus className="me-2 h-4 w-4" />
                  {ar ? "كشف جديد" : "New run"}
                </Button>
              </>
            )}
          </div>
        }
      />

      <TableShell
        loading={runsQuery.isLoading}
        isEmpty={runs.length === 0}
        empty={
          <EmptyState
            title={ar ? "لا توجد كشوف رواتب" : "No payroll runs yet"}
            description={
              ar
                ? "أنشئ كشف الشهر ليُبنى تلقائياً من رواتب المشتركين النشطين."
                : "Create the month's run and it is built from the active members."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-28">{ar ? "الشهر" : "Period"}</th>
              <th className="p-3 text-start w-24">
                {ar ? "المشتركون" : "Members"}
              </th>
              <th className="p-3 text-start w-32">
                {ar ? "الإجمالي" : "Gross"}
              </th>
              <th className="p-3 text-start w-32">
                {ar ? "الاستقطاعات" : "Deductions"}
              </th>
              <th className="p-3 text-start w-32">{ar ? "الصافي" : "Net"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "الحالة" : "Status"}
              </th>
              <th className="p-3 text-end w-48" />
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr
                key={run.id}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="p-3 font-mono text-[12px]">
                  <button
                    type="button"
                    className="underline decoration-dotted underline-offset-4 hover:text-primary"
                    onClick={() => navigate(`/hr/payroll/${run.id}`)}
                  >
                    {run.period}
                  </button>
                </td>
                <td className="p-3 tabular-nums">{run.employeeCount}</td>
                <td className="p-3 tabular-nums">{money(run.totalGross)}</td>
                <td className="p-3 tabular-nums">
                  {money(run.totalDeductions)}
                </td>
                <td className="p-3 tabular-nums font-medium">
                  {money(run.totalNet)}
                </td>
                <td className="p-3">
                  <StatusChip
                    status={run.status}
                    label={
                      ar
                        ? (PAYROLL_STATUS[run.status]?.ar ?? run.status)
                        : (PAYROLL_STATUS[run.status]?.en ?? run.status)
                    }
                  />
                </td>
                <td className="p-3 text-end">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setOpenRunId(run.id)}
                    >
                      {ar ? "السطور" : "Lines"}
                    </Button>
                    {can("hr", "run_payroll") && run.status === "draft" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        disabled={deleteMutation.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              ar
                                ? `حذف مسودة رواتب ${run.period}؟ تقدر تنشئها تاني من بيانات المشتركين الحالية.`
                                : `Delete the ${run.period} draft? You can build it again from the current staff records.`,
                            )
                          )
                            deleteMutation.mutate(run.id);
                        }}
                      >
                        {ar ? "حذف المسودة" : "Delete draft"}
                      </Button>
                    )}
                    {can("hr", "approve_payroll") && run.status === "draft" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => approveMutation.mutate(run.id)}
                      >
                        <BadgeCheck className="me-1 h-4 w-4" />
                        {ar ? "اعتماد" : "Approve"}
                      </Button>
                    )}
                    {can("hr", "pay_payroll") && run.status === "approved" && (
                      <Button size="sm" onClick={() => setPayRun(run)}>
                        {ar ? "صرف" : "Pay"}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      <CollectMoneyDialog
        open={Boolean(payRun)}
        onOpenChange={(next) => !next && setPayRun(null)}
        ar={ar}
        title={
          ar
            ? `صرف رواتب ${payRun?.period ?? ""}`
            : `Pay ${payRun?.period ?? ""} payroll`
        }
        amount={Number(payRun?.totalNet ?? 0)}
        fixedAmount
        method="bank_transfer"
        submitLabel={ar ? "صرف" : "Pay"}
        busy={payMutation.isPending}
        onSubmit={(_amount, paymentMethod) =>
          payRun && payMutation.mutate({ id: payRun.id, paymentMethod })
        }
      />

      <Dialog
        open={Boolean(openRunId)}
        onOpenChange={(next) => !next && setOpenRunId(null)}
      >
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "سطور كشف" : "Payroll lines"} {detail?.run.period ?? ""}
            </DialogTitle>
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={printPayslips}>
                {ar ? "طباعة الكشوف" : "Print payslips"}
              </Button>
            </div>
          </DialogHeader>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="p-2 text-start">
                    {ar ? "المشترك" : "Member"}
                  </th>
                  <th className="p-2 text-start">{ar ? "الأساسي" : "Basic"}</th>
                  <th className="p-2 text-start">
                    {ar ? "البدلات" : "Allowances"}
                  </th>
                  <th className="p-2 text-start">
                    {ar ? "إضافي" : "Overtime"}
                  </th>
                  <th className="p-2 text-start">
                    {ar ? "غياب" : "Unpaid time"}
                  </th>
                  <th className="p-2 text-start">
                    {ar ? "تأمينات" : "Insurance"}
                  </th>
                  <th className="p-2 text-start">{ar ? "ضريبة" : "Tax"}</th>
                  <th className="p-2 text-start">
                    {ar ? "استقطاعات أخرى" : "Other deductions"}
                  </th>
                  <th className="p-2 text-start">{ar ? "الصافي" : "Net"}</th>
                  <th className="p-2 text-end w-24" />
                </tr>
              </thead>
              <tbody>
                {(detail?.lines ?? []).map((line) => (
                  <tr key={line.id} className="border-t border-border">
                    <td className="p-2">{payslipName(line, ar)}</td>
                    <td className="p-2 tabular-nums">
                      {money(line.basicSalary)}
                    </td>
                    <td className="p-2 tabular-nums">
                      {money(line.allowances)}
                    </td>
                    <td className="p-2 tabular-nums">
                      {editable && editLine?.id === line.id ? (
                        <Input
                          type="number"
                          className="h-8 w-24"
                          value={editLine.overtime}
                          onChange={(e) =>
                            setEditLine({
                              ...editLine,
                              overtime: e.target.value,
                            })
                          }
                        />
                      ) : (
                        money(line.overtime)
                      )}
                    </td>
                    <td className="p-2 tabular-nums">
                      {editable && editLine?.id === line.id ? (
                        <Input
                          type="number"
                          className="h-8 w-24"
                          aria-label={ar ? "غياب" : "Unpaid time"}
                          value={editLine.absence}
                          onChange={(e) =>
                            setEditLine({
                              ...editLine,
                              absence: e.target.value,
                            })
                          }
                        />
                      ) : (
                        money(line.absence)
                      )}
                    </td>
                    <td className="p-2 tabular-nums">
                      {money(line.insurance)}
                    </td>
                    <td className="p-2 tabular-nums">{money(line.tax)}</td>
                    <td className="p-2 tabular-nums">
                      {editable && editLine?.id === line.id ? (
                        <Input
                          type="number"
                          className="h-8 w-24"
                          value={editLine.deductions}
                          onChange={(e) =>
                            setEditLine({
                              ...editLine,
                              deductions: e.target.value,
                            })
                          }
                        />
                      ) : (
                        money(typedDeductions(line))
                      )}
                    </td>
                    <td className="p-2 tabular-nums font-medium">
                      {money(line.net)}
                    </td>
                    <td className="p-2 text-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => printPayslip(line)}
                      >
                        {ar ? "قسيمة" : "Payslip"}
                      </Button>
                      {editable &&
                        (editLine?.id === line.id ? (
                          <Button
                            size="sm"
                            onClick={() =>
                              lineMutation.mutate({
                                lineId: line.id,
                                overtime: editLine.overtime,
                                absence: editLine.absence,
                                deductions: editLine.deductions,
                              })
                            }
                            disabled={lineMutation.isPending}
                          >
                            {ar ? "حفظ" : "Save"}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setEditLine({
                                id: line.id,
                                overtime: line.overtime,
                                absence: line.absence,
                                deductions: String(typedDeductions(line)),
                              })
                            }
                          >
                            {ar ? "تعديل" : "Edit"}
                          </Button>
                        ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
      {rulesOpen && (
        <PayRulesDialog
          ar={ar}
          propertyId={propertyId}
          onClose={() => setRulesOpen(false)}
        />
      )}
    </div>
  );
}
