/**
 * HR · the paper a payroll run produces.
 *
 * Two documents, in Arabic, built as plain HTML and handed to the print
 * preview: one member's payslip and the whole run's sheet. They live here so
 * the payroll screen and a single run's page print the same thing - a payslip
 * that differs by which screen you opened it from is a payslip nobody trusts.
 */
import { PAYROLL_STATUS, money } from "./shared";

export type PayslipRun = {
  period: string;
  status: string;
  employeeCount?: number;
  approvedBy?: string;
  totalGross?: string;
  totalDeductions?: string;
  totalNet?: string;
  totalIncomeTax?: string;
  totalEmployeeInsurance?: string;
  totalEmployerInsurance?: string;
  /** true while an insurance branch is missing, so the net is not final. */
  isPartial?: boolean;
  /** The branches this payroll carries, and the ones it does not yet. */
  branches?: Array<{
    nameAr: string;
    nameEn: string;
    status: "grounded" | "not_configured";
  }>;
};

export type PayslipLine = {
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

const statusAr = (status: string) => PAYROLL_STATUS[status]?.ar ?? status;

/**
 * The line that keeps a payslip honest while a contribution is missing: the
 * net is what the calculation produces today, not what the person will be paid
 * once every branch is in. Printed on the paper itself, not only on screen.
 */
function partialNote(run: PayslipRun): string {
  const missing = (run.branches ?? [])
    .filter((b) => b.status !== "grounded")
    .map((b) => b.nameAr)
    .join("، ");
  return `<div class="partial">
    <strong>قسيمة غير مكتملة:</strong> الصافي أعلاه محسوب على الفروع المفعّلة فقط.
    ${missing ? `الفروع غير المفعّلة بعد: ${missing}.` : ""}
    لا يُعتمد الصافي كقيمة نهائية قبل تفعيلها.
  </div>`;
}

export function payslipHtml(run: PayslipRun, line: PayslipLine): string {
  return `<!doctype html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<title>قسيمة راتب ${run.period} - ${line.employeeName}</title>
<style>
  body { font-family: "Cairo", "Segoe UI", Arial, sans-serif; padding: 28px; color: #111; }
  h1 { font-size: 18px; margin: 0 0 2px; }
  .meta { color: #555; font-size: 12px; margin-bottom: 18px; }
  .person { font-size: 15px; font-weight: 700; margin-bottom: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { padding: 8px 10px; border-bottom: 1px solid #ddd; }
  td.amount { text-align: left; font-variant-numeric: tabular-nums; }
  tr.total td { border-top: 2px solid #333; border-bottom: none; font-weight: 700; font-size: 14px; }
  .partial { margin-top: 18px; padding: 10px 12px; border: 1px solid #d97706; background: #fffbeb; color: #7c2d12; font-size: 12px; line-height: 1.7; border-radius: 6px; }
  .sign { margin-top: 48px; display: flex; justify-content: space-between; font-size: 12px; }
  .sign div { width: 42%; border-top: 1px solid #333; padding-top: 6px; text-align: center; }
</style>
</head>
<body>
  <h1>قسيمة راتب</h1>
  <div class="meta">الفترة: ${run.period} · الحالة: ${statusAr(run.status)}</div>
  <div class="person">${line.employeeName}</div>
  <table>
    <tr><td>الراتب الأساسي</td><td class="amount">${money(line.basicSalary)}</td></tr>
    <tr><td>البدلات</td><td class="amount">${money(line.allowances)}</td></tr>
    <tr><td>أجر إضافي</td><td class="amount">${money(line.overtime)}</td></tr>
    <tr><td>استقطاعات أخرى</td><td class="amount">-${money(line.deductions)}</td></tr>
    <tr><td>تأمينات اجتماعية - حصة العامل</td><td class="amount">-${money(line.employeeInsurance ?? 0)}</td></tr>
    <tr><td>ضريبة كسب العمل</td><td class="amount">-${money(line.incomeTax ?? 0)}</td></tr>
    <tr class="total"><td>الصافي المستحق${run.isPartial ? " (غير نهائي)" : ""}</td><td class="amount">${money(line.net)}</td></tr>
  </table>
  <table style="margin-top:14px">
    <tr><td>اشتراكات التأمينات - حصة صاحب العمل (على الشركة، لا تُخصم من الراتب)</td><td class="amount">${money(line.employerInsurance ?? 0)}</td></tr>
  </table>
  ${run.isPartial ? partialNote(run) : ""}
  <div class="sign"><div>توقيع المشترك</div><div>المحاسبة</div></div>
</body>
</html>`;
}

export function payslipsHtml(run: PayslipRun, lines: PayslipLine[]): string {
  const rows = lines
    .map(
      (line, index) => `<tr>
          <td>${index + 1}</td>
          <td style="text-align:start">${line.employeeName}</td>
          <td>${money(line.basicSalary)}</td>
          <td>${money(line.allowances)}</td>
          <td>${money(line.overtime)}</td>
          <td>${money(line.deductions)}</td>
          <td>${money(line.employeeInsurance ?? 0)}</td>
          <td>${money(line.incomeTax ?? 0)}</td>
          <td><strong>${money(line.net)}</strong></td>
          <td>${money(line.employerInsurance ?? 0)}</td>
          <td style="width:120px"></td>
        </tr>`,
    )
    .join("");

  return `<!doctype html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<title>كشف رواتب ${run.period}</title>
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
  <h1>كشف رواتب ${run.period}</h1>
  <div class="meta">
    عدد المشتركين: ${run.employeeCount ?? lines.length} ·
    الحالة: ${statusAr(run.status)}
    ${run.approvedBy ? ` · اعتمده: ${run.approvedBy}` : ""}
  </div>
  ${run.isPartial ? partialNote(run) : ""}
  <table>
    <thead>
      <tr>
        <th style="width:40px">م</th>
        <th>المشترك</th>
        <th>الأساسي</th>
        <th>البدلات</th>
        <th>إضافي</th>
        <th>استقطاعات أخرى</th>
        <th>تأمينات العامل</th>
        <th>ضريبة كسب العمل</th>
        <th>الصافي</th>
        <th>حصة الشركة من التأمينات</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
    <tfoot>
      <tr>
        <td colspan="2">الإجمالي</td>
        <td>${money(run.totalGross ?? 0)}</td>
        <td colspan="2"></td>
        <td>${money(run.totalDeductions ?? 0)}</td>
        <td>${money(run.totalEmployeeInsurance ?? 0)}</td>
        <td>${money(run.totalIncomeTax ?? 0)}</td>
        <td>${money(run.totalNet ?? 0)}</td>
        <td>${money(run.totalEmployerInsurance ?? 0)}</td>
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
}
