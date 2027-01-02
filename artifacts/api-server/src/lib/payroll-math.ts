/**
 * Payroll arithmetic, kept free of the database so the rules can be pinned.
 *
 * A draft run pays every active member the basic salary and allowances of
 * their contract in force that month. A member with no such contract falls
 * back to the base salary and the housing and transport allowances on their
 * profile. Overtime and deductions start at zero and are typed in per line
 * afterwards. A line's net is always
 *
 *   net = basic + allowances + overtime - deductions
 *
 * and a deduction larger than the line's pay is refused rather than producing a
 * negative salary. The run totals are recomputed from the lines, and a run is
 * only approved while the stored totals agree with its lines and
 * gross - deductions = net.
 */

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

/** The lines and totals of a new draft run, one line per employee. */
export function draftPayroll(
  employees: PayrollEmployee[],
  contracts: Map<number, PayrollContract> = new Map(),
) {
  let gross = 0;
  let net = 0;
  const lines = employees.map((employee) => {
    const contract = contracts.get(employee.id);
    const basic = Number(contract ? contract.basicSalary : employee.baseSalary);
    const allowances = contract
      ? Number(contract.allowances)
      : Number(employee.housingAllowance) + Number(employee.transportAllowance);
    const lineGross = basic + allowances;
    gross += lineGross;
    net += lineGross;
    return {
      employeeId: employee.id,
      employeeName: employee.fullNameAr,
      basicSalary: basic.toFixed(2),
      allowances: allowances.toFixed(2),
      overtime: "0.00",
      deductions: "0.00",
      net: lineGross.toFixed(2),
    };
  });
  return { lines, gross, net };
}

export type PayrollLineAmounts = {
  basicSalary: Amount;
  allowances: Amount;
  overtime: Amount;
  deductions: Amount;
};

/**
 * Apply an edit of overtime and/or deductions to a draft line. A field left
 * out keeps the line's current value.
 */
export function adjustPayrollLine(
  line: PayrollLineAmounts,
  edit: { overtime?: unknown; deductions?: unknown },
):
  | { tooMuch: true }
  | { tooMuch: false; overtime: string; deductions: string; net: string } {
  const overtime = money(edit.overtime, String(line.overtime));
  const deductions = money(edit.deductions, String(line.deductions));
  if (
    Number(deductions) >
    Number(line.basicSalary) + Number(line.allowances) + Number(overtime)
  ) {
    return { tooMuch: true };
  }
  const net = (
    Number(line.basicSalary) +
    Number(line.allowances) +
    Number(overtime) -
    Number(deductions)
  ).toFixed(2);
  return { tooMuch: false, overtime, deductions, net };
}

/** A run's totals, recomputed from its lines. */
export function payrollRunTotals(
  lines: Array<
    PayrollLineAmounts & {
      net: Amount;
      incomeTax?: Amount;
      employeeInsurance?: Amount;
      employerInsurance?: Amount;
    }
  >,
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
  const taxTotal = lines.reduce(
    (sum, row) => sum + Number(row.incomeTax ?? 0),
    0,
  );
  const employeeInsuranceTotal = lines.reduce(
    (sum, row) => sum + Number(row.employeeInsurance ?? 0),
    0,
  );
  const employerInsuranceTotal = lines.reduce(
    (sum, row) => sum + Number(row.employerInsurance ?? 0),
    0,
  );
  const netTotal = lines.reduce((sum, row) => sum + Number(row.net), 0);
  return {
    employeeCount: lines.length,
    totalGross: gross.toFixed(2),
    totalDeductions: deductionTotal.toFixed(2),
    totalIncomeTax: taxTotal.toFixed(2),
    totalEmployeeInsurance: employeeInsuranceTotal.toFixed(2),
    totalEmployerInsurance: employerInsuranceTotal.toFixed(2),
    totalNet: netTotal.toFixed(2),
  };
}

/**
 * Whether a run may be approved: its stored totals agree with the sums of its
 * lines (to the piastre) and gross - deductions = net.
 */
export function payrollRunBalances(
  run: {
    totalGross: Amount;
    totalNet: Amount;
    totalDeductions: Amount;
    totalIncomeTax?: Amount;
    totalEmployeeInsurance?: Amount;
  },
  sums:
    | {
        gross?: number;
        net?: number;
        deductions?: number;
        incomeTax?: number;
        employeeInsurance?: number;
      }
    | undefined,
): boolean {
  const gross = Number(run.totalGross);
  const net = Number(run.totalNet);
  const deductions = Number(run.totalDeductions);
  const tax = Number(run.totalIncomeTax ?? 0);
  const insurance = Number(run.totalEmployeeInsurance ?? 0);
  return (
    Math.abs((sums?.gross ?? 0) - gross) < 0.01 &&
    Math.abs((sums?.net ?? 0) - net) < 0.01 &&
    Math.abs((sums?.deductions ?? 0) - deductions) < 0.01 &&
    Math.abs((sums?.incomeTax ?? 0) - tax) < 0.01 &&
    Math.abs((sums?.employeeInsurance ?? 0) - insurance) < 0.01 &&
    Math.abs(gross - deductions - tax - insurance - net) < 0.01
  );
}
