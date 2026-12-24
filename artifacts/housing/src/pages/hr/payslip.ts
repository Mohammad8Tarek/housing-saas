/**
 * HR · the paper a payroll run produces.
 *
 * Two documents on the hotel's own layout, handed to the print preview: one
 * member's payslip and the whole run's sheet. They live here so
 * the payroll screen and a single run's page print the same thing - a payslip
 * that differs by which screen you opened it from is a payslip nobody trusts.
 */
import type { PrintContent } from "@/lib/use-print-document";
import { PAYROLL_STATUS, money } from "./shared";

export type PayslipRun = {
  period: string;
  status: string;
  employeeCount?: number;
  approvedBy?: string;
  totalGross?: string;
  totalDeductions?: string;
  totalNet?: string;
};

export type PayslipLine = {
  employeeName: string;
  employeeNameEn?: string | null;
  basicSalary: string;
  allowances: string;
  overtime: string;
  deductions: string;
  absence: string;
  insurance: string;
  tax: string;
  employerInsurance: string;
  unpaidDays: string;
  net: string;
};

/** Who the line is for, in the language of the screen or the paper. */
export const payslipName = (line: PayslipLine, ar: boolean) =>
  (!ar && line.employeeNameEn) || line.employeeName;

/** The part of a line's deductions somebody typed, beside the worked out ones. */
export const typedDeductions = (line: PayslipLine) =>
  Math.round(
    (Number(line.deductions) -
      Number(line.absence) -
      Number(line.insurance) -
      Number(line.tax)) *
      100,
  ) / 100;

/** What a line's deductions are made of, leaving out what is nothing. */
export function deductionParts(
  line: PayslipLine,
  ar: boolean,
): Array<[string, number]> {
  const days = Number(line.unpaidDays);
  const parts: Array<[string, number]> = [
    [
      (ar ? "غياب وتأخير" : "Unpaid time") +
        (days ? ` (${days} ${ar ? "يوم" : days === 1 ? "day" : "days"})` : ""),
      Number(line.absence),
    ],
    [ar ? "تأمينات اجتماعية" : "Social insurance", Number(line.insurance)],
    [ar ? "ضريبة كسب العمل" : "Salary tax", Number(line.tax)],
    [ar ? "استقطاعات أخرى" : "Other deductions", typedDeductions(line)],
  ];
  return parts.filter(([, amount]) => amount !== 0);
}

const statusOf = (status: string, ar: boolean) =>
  PAYROLL_STATUS[status]?.[ar ? "ar" : "en"] ?? status;

export function payslip(
  run: PayslipRun,
  line: PayslipLine,
  ar: boolean,
): PrintContent {
  return {
    title: ar ? "قسيمة راتب" : "Payslip",
    number: run.period,
    facts: [
      [ar ? "الاسم" : "Name", payslipName(line, ar)],
      [ar ? "الحالة" : "Status", statusOf(run.status, ar)],
    ],
    columns: [
      { label: ar ? "البند" : "Item" },
      { label: ar ? "المبلغ" : "Amount", number: true, width: "30%" },
    ],
    rows: [
      [ar ? "الراتب الأساسي" : "Basic salary", money(line.basicSalary)],
      [ar ? "البدلات" : "Allowances", money(line.allowances)],
      [ar ? "أجر إضافي" : "Overtime", money(line.overtime)],
      ...deductionParts(line, ar).map(([label, amount]) => [
        label,
        `-${money(amount)}`,
      ]),
    ],
    totals: [[ar ? "الصافي المستحق" : "Net pay", money(line.net)]],
    signatures: ar
      ? ["توقيع المشترك", "المحاسبة"]
      : ["Member's signature", "Accounting"],
  };
}

export function payrollSheet(
  run: PayslipRun,
  lines: PayslipLine[],
  ar: boolean,
): PrintContent {
  return {
    title: ar ? "كشف رواتب" : "Payroll sheet",
    number: run.period,
    facts: [
      [ar ? "عدد المشتركين" : "Members", run.employeeCount ?? lines.length],
      [ar ? "الحالة" : "Status", statusOf(run.status, ar)],
      [ar ? "اعتمده" : "Approved by", run.approvedBy],
    ],
    columns: [
      { label: ar ? "م" : "No.", width: "5%" },
      { label: ar ? "المشترك" : "Member" },
      { label: ar ? "الأساسي" : "Basic", number: true },
      { label: ar ? "البدلات" : "Allowances", number: true },
      { label: ar ? "إضافي" : "Overtime", number: true },
      { label: ar ? "استقطاعات" : "Deductions", number: true },
      { label: ar ? "الصافي" : "Net", number: true },
      { label: ar ? "التوقيع" : "Signature", width: "16%" },
    ],
    rows: lines.map((line, index) => [
      index + 1,
      payslipName(line, ar),
      money(line.basicSalary),
      money(line.allowances),
      money(line.overtime),
      money(line.deductions),
      money(line.net),
      "",
    ]),
    totals: [
      [ar ? "إجمالي المستحق" : "Total gross", money(run.totalGross ?? 0)],
      [
        ar ? "إجمالي الاستقطاعات" : "Total deductions",
        money(run.totalDeductions ?? 0),
      ],
      [ar ? "إجمالي الصافي" : "Total net", money(run.totalNet ?? 0)],
    ],
    signatures: ar
      ? ["المحاسب", "مدير الموارد البشرية", "المدير العام"]
      : ["Accountant", "HR manager", "General manager"],
  };
}
