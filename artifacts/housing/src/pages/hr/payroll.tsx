/**
 * HR · Payroll.
 *
 * One run per month. A draft is built from the active employees and their
 * salaries; it is approved only when its lines add up to the totals it posts,
 * and it is paid only after approval. The run keeps the name each employee was
 * paid under, so a later rename never rewrites a month that has already been
 * paid.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Download, Plus, Wallet } from "lucide-react";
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
import { showPrintPreview } from "@/lib/print-preview";
import {
  PAYROLL_STATUS,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
} from "./shared";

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

type Line = {
  id: number;
  employeeName: string;
  basicSalary: string;
  allowances: string;
  overtime: string;
  deductions: string;
  net: string;
};

export default function HrPayrollPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const queryClient = useQueryClient();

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

  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [openRunId, setOpenRunId] = useState<number | null>(null);
  const [editLine, setEditLine] = useState<{
    id: number;
    overtime: string;
    deductions: string;
  } | null>(null);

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
  const editable = detail?.run.status === "draft" && can("hr", "edit");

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
      deductions: string;
    }) =>
      apiSend(
        `/api/hr/payroll/${openRunId}/lines/${input.lineId}`,
        "PATCH",
        {
          overtime: input.overtime || "0",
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
    mutationFn: (id: number) =>
      apiSend(`/api/hr/payroll/${id}/pay`, "POST", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم تسجيل الصرف" : "Payroll marked paid");
      queryClient.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // One member's payslip, the paper they are actually handed: what they earned,
  // what was taken, and what they take home for the period.
  const printPayslip = (line: Line) => {
    if (!detail) return;
    const period = detail.run.period;
    const html = `<!doctype html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<title>إيصال راتب ${period} - ${line.employeeName}</title>
<style>
  body { font-family: "Cairo", "Segoe UI", Arial, sans-serif; padding: 28px; color: #111; }
  h1 { font-size: 18px; margin: 0 0 2px; }
  .meta { color: #555; font-size: 12px; margin-bottom: 18px; }
  .person { font-size: 15px; font-weight: 700; margin-bottom: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 8px 10px; border-bottom: 1px solid #ddd; }
  td.amount { text-align: left; font-variant-numeric: tabular-nums; }
  tr.total td { border-top: 2px solid #333; border-bottom: none; font-weight: 700; font-size: 14px; }
  .sign { margin-top: 48px; display: flex; justify-content: space-between; font-size: 12px; }
  .sign div { width: 42%; border-top: 1px solid #333; padding-top: 6px; text-align: center; }
</style>
</head>
<body>
  <h1>إيصال راتب</h1>
  <div class="meta">الفترة: ${period} · الحالة: ${PAYROLL_STATUS[detail.run.status]?.ar ?? detail.run.status}</div>
  <div class="person">${line.employeeName}</div>
  <table>
    <tr><td>الراتب الأساسي</td><td class="amount">${money(line.basicSalary)}</td></tr>
    <tr><td>البدلات</td><td class="amount">${money(line.allowances)}</td></tr>
    <tr><td>أجر إضافي</td><td class="amount">${money(line.overtime)}</td></tr>
    <tr><td>استقطاعات</td><td class="amount">-${money(line.deductions)}</td></tr>
    <tr class="total"><td>الصافي المستحق</td><td class="amount">${money(line.net)}</td></tr>
  </table>
  <div class="sign"><div>توقيع المشترك</div><div>المحاسبة</div></div>
</body>
</html>`;
    showPrintPreview(html);
  };

  const printPayslips = () => {
    if (!detail) return;
    const rows = detail.lines
      .map(
        (line, index) => `<tr>
          <td>${index + 1}</td>
          <td style="text-align:start">${line.employeeName}</td>
          <td>${money(line.basicSalary)}</td>
          <td>${money(line.allowances)}</td>
          <td>${money(line.overtime)}</td>
          <td>${money(line.deductions)}</td>
          <td><strong>${money(line.net)}</strong></td>
          <td style="width:120px"></td>
        </tr>`,
      )
      .join("");
    const html = `<!doctype html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<title>كشف رواتب ${detail.run.period}</title>
<style>
  body { font-family: "Cairo", "Segoe UI", Arial, sans-serif; padding: 24px; color: #111; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: #555; font-size: 12px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #bbb; padding: 6px 8px; text-align: center; }
  th { background: #f1f5f9; }
  tfoot td { font-weight: 700; background: #f8fafc; }
  .sign { margin-top: 40px; display: flex; justify-content: space-between; font-size: 12px; }
  .sign div { width: 30%; border-top: 1px solid #333; padding-top: 6px; text-align: center; }
</style>
</head>
<body>
  <h1>كشف رواتب ${detail.run.period}</h1>
  <div class="meta">
    عدد المشتركين: ${detail.run.employeeCount} ·
    الحالة: ${PAYROLL_STATUS[detail.run.status]?.ar ?? detail.run.status}
    ${detail.run.approvedBy ? ` · اعتمده: ${detail.run.approvedBy}` : ""}
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:40px">م</th>
        <th>المشترك</th>
        <th>الأساسي</th>
        <th>البدلات</th>
        <th>إضافي</th>
        <th>استقطاعات</th>
        <th>الصافي</th>
        <th>التوقيع</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr>
        <td colspan="2">الإجمالي</td>
        <td>${money(detail.run.totalGross)}</td>
        <td colspan="2"></td>
        <td>${money(detail.run.totalDeductions)}</td>
        <td>${money(detail.run.totalNet)}</td>
        <td></td>
      </tr>
    </tfoot>
  </table>
  <div class="sign">
    <div>المحاسب</div>
    <div>مدير الموارد البشرية</div>
    <div>المدير العام</div>
  </div>
</body>
</html>`;
    showPrintPreview(html);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={ar ? "الرواتب" : "Payroll"}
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
            {can("hr", "create") && (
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
          <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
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
                <td className="p-3 font-mono text-[12px]">{run.period}</td>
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
                    {can("hr", "approve") && run.status === "draft" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => approveMutation.mutate(run.id)}
                      >
                        <BadgeCheck className="me-1 h-4 w-4" />
                        {ar ? "اعتماد" : "Approve"}
                      </Button>
                    )}
                    {can("hr", "approve") && run.status === "approved" && (
                      <Button
                        size="sm"
                        onClick={() => payMutation.mutate(run.id)}
                      >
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

      <Dialog
        open={Boolean(openRunId)}
        onOpenChange={(next) => !next && setOpenRunId(null)}
      >
        <DialogContent className="max-w-3xl">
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
              <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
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
                    {ar ? "استقطاع" : "Deductions"}
                  </th>
                  <th className="p-2 text-start">{ar ? "الصافي" : "Net"}</th>
                  <th className="p-2 text-end w-24" />
                </tr>
              </thead>
              <tbody>
                {(detail?.lines ?? []).map((line) => (
                  <tr key={line.id} className="border-t border-border">
                    <td className="p-2">{line.employeeName}</td>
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
                          value={editLine.deductions}
                          onChange={(e) =>
                            setEditLine({
                              ...editLine,
                              deductions: e.target.value,
                            })
                          }
                        />
                      ) : (
                        money(line.deductions)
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
                        {ar ? "إيصال" : "Payslip"}
                      </Button>
                      {editable &&
                        (editLine?.id === line.id ? (
                          <Button
                            size="sm"
                            onClick={() =>
                              lineMutation.mutate({
                                lineId: line.id,
                                overtime: editLine.overtime,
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
                                deductions: line.deductions,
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
    </div>
  );
}
