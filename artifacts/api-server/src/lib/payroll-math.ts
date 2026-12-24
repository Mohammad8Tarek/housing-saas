/**
 * Payroll arithmetic, kept free of the database so the rules can be pinned.
 *
 * A draft run pays every active member the basic salary and allowances of
 * their contract in force that month. A member with no such contract falls
 * back to the base salary and the housing and transport allowances on their
 * profile. Until a hotel sets its pay rules, overtime and deductions start at
 * zero and are typed in per line; with them, unpaid time, insurance and tax are
 * worked out here and sit inside the deductions. A line's net is always
 *
 *   net = basic + allowances + overtime - deductions
 *
 * and a deduction larger than the line's pay is refused rather than producing a
 * negative salary. The run totals are recomputed from the lines, and a run is
 * only approved while the stored totals agree with its lines and
 * gross - deductions = net.
 */

import type { z } from "zod/v4";
import { PayRulesBody } from "../validation/schemas.js";

export type PayRules = z.infer<typeof PayRulesBody>;
/** Rules as they were stored; a hotel that saved none has none. */
export const payRules = (stored: unknown): PayRules =>
  PayRulesBody.parse(stored ?? {});

const round2 = (value: number) => Math.round(value * 100) / 100;

/** numeric(…,2) as the string Postgres expects; the fallback when unusable. */
export const money = (value: unknown, fallback = "0"): string => {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : fallback;
};

type Amount = string | number | null | undefined;

export type PayrollEmployee = {
  id: number;
  fullNameAr: string;
  baseSalary: Amount;
  housingAllowance: Amount;
  transportAllowance: Amount;
  insured?: boolean;
  insurableWage?: Amount;
};

/** What a month's attendance and leave say about one person. */
export type MonthWorked = {
  /** days of absence and unpaid leave */
  unpaidDays: number;
  /** the part of the month before joining or after leaving, 0 to 1 */
  notEmployed: number;
  lateMinutes: number;
  overtimeMinutes: number;
};

/** What a contract pays a month; the one in force wins over the profile. */
export type PayrollContract = {
  employeeId: number;
  basicSalary: Amount;
  allowances: Amount;
};

export type PayrollContractRow = PayrollContract & {
  status: string;
  startDate: string;
  endDate: string | null;
};

/**
 * The contract in force for each employee during a month: active, started by
 * the month's last day and not ended before its first. When two overlap, the
 * one that started last wins (a renewal replaces the old terms).
 */
export function contractsInForce(
  contracts: PayrollContractRow[],
  month: { start: string; end: string },
): Map<number, PayrollContract> {
  const best = new Map<number, PayrollContractRow>();
  for (const c of contracts) {
    if (c.status !== "active") continue;
    if (c.startDate > month.end) continue;
    if (c.endDate && c.endDate < month.start) continue;
    const current = best.get(c.employeeId);
    if (!current || c.startDate > current.startDate) best.set(c.employeeId, c);
  }
  return new Map(best);
}

/** A year's tax on a year's income, both after the exemption. */
export function yearlyTax(income: number, bands: PayRules["taxBands"]): number {
  let from = 0;
  let tax = 0;
  for (const band of bands) {
    // A band the income is too high for is not skipped over: its money is
    // taxed by the next one.
    if (band.lostAbove !== null && income > band.lostAbove) continue;
    const to = Math.min(income, band.upTo ?? Infinity);
    if (to > from) tax += ((to - from) * band.rate) / 100;
    from = Math.max(from, to);
  }
  return round2(tax);
}

/** The wage insurance is paid on in a month, between that month's limits. */
export function insurableWage(
  wage: number,
  period: string,
  limits: PayRules["insuranceLimits"],
): number {
  const [limit] = limits
    .filter((row) => row.from <= period)
    .sort((a, b) => b.from.localeCompare(a.from));
  return limit ? Math.min(Math.max(wage, limit.min), limit.max) : wage;
}

/** What is taken for insurance and tax from pay already less unpaid time. */
function withheld(
  earned: number,
  insuredOn: number,
  rules: PayRules,
): { insurance: number; employerInsurance: number; tax: number } {
  // Insurance is due on the insured wage even in a month of absence, but a
  // person is never left owing the hotel their salary.
  const insurance = Math.min(
    round2((insuredOn * rules.insuranceRate) / 100),
    earned,
  );
  const employerInsurance = round2(
    (insuredOn * rules.employerInsuranceRate) / 100,
  );
  // The month is taxed as a twelfth of a year like it.
  const income = Math.max(0, (earned - insurance) * 12 - rules.taxExemption);
  const tax = rules.deductTax
    ? yearlyTax(income, rules.taxBands) / 12 + (earned * rules.fundRate) / 100
    : 0;
  return {
    insurance,
    employerInsurance,
    tax: Math.min(round2(tax), round2(earned - insurance)),
  };
}

const OFF = payRules({});

/** The lines and totals of a new draft run, one line per employee. */
export function draftPayroll(
  employees: PayrollEmployee[],
  contracts: Map<number, PayrollContract> = new Map(),
  options: {
    rules?: PayRules;
    period?: string;
    worked?: Map<number, MonthWorked>;
  } = {},
) {
  const { rules = OFF, period = "", worked } = options;
  let gross = 0;
  let net = 0;
  const lines = employees.map((employee) => {
    const contract = contracts.get(employee.id);
    const basic = Number(contract ? contract.basicSalary : employee.baseSalary);
    const allowances = contract
      ? Number(contract.allowances)
      : Number(employee.housingAllowance) + Number(employee.transportAllowance);
    const pay = basic + allowances;
    const day = pay / rules.daysInMonth;
    const minute = day / rules.hoursPerDay / 60;
    const month = worked?.get(employee.id);
    const overtime = round2(
      (month?.overtimeMinutes ?? 0) * minute * rules.overtimeRate,
    );
    const absence = month
      ? Math.min(
          pay,
          round2(
            pay * month.notEmployed +
              day * month.unpaidDays +
              minute * month.lateMinutes,
          ),
        )
      : 0;
    const insuredOn =
      rules.deductInsurance && employee.insured !== false
        ? insurableWage(
            Number(employee.insurableWage) || pay,
            period,
            rules.insuranceLimits,
          )
        : 0;
    const lineGross = round2(pay + overtime);
    const taken = withheld(round2(lineGross - absence), insuredOn, rules);
    const deductions = round2(absence + taken.insurance + taken.tax);
    gross += lineGross;
    net += lineGross - deductions;
    return {
      employeeId: employee.id,
      employeeName: employee.fullNameAr,
      basicSalary: basic.toFixed(2),
      allowances: allowances.toFixed(2),
      overtime: overtime.toFixed(2),
      deductions: deductions.toFixed(2),
      absence: absence.toFixed(2),
      insurance: taken.insurance.toFixed(2),
      tax: taken.tax.toFixed(2),
      employerInsurance: taken.employerInsurance.toFixed(2),
      insurableWage: insuredOn.toFixed(2),
      unpaidDays: (month?.unpaidDays ?? 0).toFixed(2),
      net: round2(lineGross - deductions).toFixed(2),
    };
  });
  return { lines, gross: round2(gross), net: round2(net) };
}

export type PayrollLineAmounts = {
  basicSalary: Amount;
  allowances: Amount;
  overtime: Amount;
  deductions: Amount;
  absence?: Amount;
  insurance?: Amount;
  tax?: Amount;
  employerInsurance?: Amount;
  insurableWage?: Amount;
};

/** The part of a line's deductions that somebody typed. */
export const typedDeductions = (line: PayrollLineAmounts): number =>
  round2(
    Number(line.deductions) -
      Number(line.absence ?? 0) -
      Number(line.insurance ?? 0) -
      Number(line.tax ?? 0),
  );

/**
 * Apply an edit of overtime, absence and the deductions typed by hand to a
 * draft line, and work insurance and tax out again. A field left out keeps the
 * line's current value.
 */
export function adjustPayrollLine(
  line: PayrollLineAmounts,
  edit: { overtime?: unknown; absence?: unknown; deductions?: unknown },
  rules: PayRules = OFF,
) {
  const overtime = Number(money(edit.overtime, String(line.overtime)));
  const absence = Number(money(edit.absence, String(line.absence ?? 0)));
  const typed = Number(money(edit.deductions, String(typedDeductions(line))));
  const gross = round2(
    Number(line.basicSalary) + Number(line.allowances) + overtime,
  );
  if (absence > gross) return { tooMuch: true as const };
  const taken = withheld(
    round2(gross - absence),
    Number(line.insurableWage ?? 0),
    rules,
  );
  const deductions = round2(absence + taken.insurance + taken.tax + typed);
  if (deductions > gross) return { tooMuch: true as const };
  return {
    tooMuch: false as const,
    overtime: overtime.toFixed(2),
    absence: absence.toFixed(2),
    insurance: taken.insurance.toFixed(2),
    tax: taken.tax.toFixed(2),
    employerInsurance: taken.employerInsurance.toFixed(2),
    deductions: deductions.toFixed(2),
    net: round2(gross - deductions).toFixed(2),
  };
}

/** A run's totals, recomputed from its lines. */
export function payrollRunTotals(
  lines: Array<PayrollLineAmounts & { net: Amount }>,
) {
  const gross = lines.reduce(
    (sum, row) =>
      sum +
      Number(row.basicSalary) +
      Number(row.allowances) +
      Number(row.overtime),
    0,
  );
  const deductionTotal = lines.reduce(
    (sum, row) => sum + Number(row.deductions),
    0,
  );
  const netTotal = lines.reduce((sum, row) => sum + Number(row.net), 0);
  const total = (
    key: "absence" | "insurance" | "tax" | "employerInsurance",
  ): string =>
    lines.reduce((sum, row) => sum + Number(row[key] ?? 0), 0).toFixed(2);
  return {
    employeeCount: lines.length,
    totalGross: gross.toFixed(2),
    totalDeductions: deductionTotal.toFixed(2),
    totalNet: netTotal.toFixed(2),
    totalAbsence: total("absence"),
    totalInsurance: total("insurance"),
    totalTax: total("tax"),
    totalEmployerInsurance: total("employerInsurance"),
  };
}

/**
 * Whether a run may be approved: its stored totals agree with the sums of its
 * lines (to the piastre) and gross - deductions = net.
 */
export function payrollRunBalances(
  run: { totalGross: Amount; totalNet: Amount; totalDeductions: Amount },
  sums: { gross?: number; net?: number; deductions?: number } | undefined,
): boolean {
  const gross = Number(run.totalGross);
  const net = Number(run.totalNet);
  const deductions = Number(run.totalDeductions);
  return (
    Math.abs((sums?.gross ?? 0) - gross) < 0.01 &&
    Math.abs((sums?.net ?? 0) - net) < 0.01 &&
    Math.abs((sums?.deductions ?? 0) - deductions) < 0.01 &&
    Math.abs(gross - deductions - net) < 0.01
  );
}
