/**
 * Egyptian payroll: income tax on salary and social insurance.
 *
 * Every number in this file is grounded in an official source, and the source
 * is named beside it. Nothing here is remembered or estimated: a rate that
 * could not be read from the law or from the authority's own announcement is
 * not in this file.
 *
 * Income tax
 *   Law 91/2005 as amended by Law 7/2024 (Official Gazette, issue 7 bis (a),
 *   21 February 2024), Article 8 (the rate table) and Article 13(1) (the
 *   personal exemption). Law 151/2026 (Official Gazette, issue 30 bis (a),
 *   28 July 2026) amends Articles 28, 43, 46 bis 3, 46 bis 4, 50, 52 and 56
 *   bis - it does not touch Article 8 or Article 13, so the table below is the
 *   one in force.
 *     https://eta.gov.eg/sites/default/files/2024-03/law_no.7-2024.pdf
 *     https://eta.gov.eg/sites/default/files/2026-08/law.no_.151.of_.2026.pdf
 *   Article 8 also fixes how the figure is rounded: the annual net income is
 *   rounded down to the nearest ten pounds before the table is applied.
 *
 * Social insurance
 *   Law 148/2019, Article 19: the old-age, disability and death branch is
 *   12% employer and 9% insured, and every seven years from the law's start
 *   the total rises by one point, split equally between them, to a ceiling of
 *   26%. The National Authority for Social Insurance announced the increment
 *   that applies from 1 January 2027: the branch total becomes 22%, at 12.5%
 *   employer and 9.5% insured, and the insured wage floor and ceiling become
 *   3,200 and 19,300 pounds.
 *     https://www.nosi.gov.eg/ar/News/Pages/2026-12-22.aspx
 *
 * What is NOT here, because it could not be grounded from an official source
 * in this pass: the work-injury, sickness and unemployment branches. They are
 * separate contributions with their own rates, and guessing them would put a
 * wrong number on a payslip. They are named in the gap list, not silently
 * modelled as zero.
 */

/** Money as numeric(…,2): two decimals, half-up, never a float artefact. */
export function money2(value: number): string {
  if (!Number.isFinite(value)) return "0.00";
  const sign = value < 0 ? -1 : 1;
  const scaled = Math.round((Math.abs(value) + Number.EPSILON) * 100);
  return ((sign * scaled) / 100).toFixed(2);
}

/** A rate table entry: income up to `upTo` is taxed at `rate`. */
export type TaxBracket = { upTo: number | null; rate: number };

/**
 * Article 8 of Law 91/2005 as replaced by Law 7/2024. The bands are on the
 * annual net income, the last one open-ended.
 */
export const EGYPT_TAX_BRACKETS_2024: readonly TaxBracket[] = [
  { upTo: 40_000, rate: 0 },
  { upTo: 55_000, rate: 0.1 },
  { upTo: 70_000, rate: 0.15 },
  { upTo: 200_000, rate: 0.2 },
  { upTo: 400_000, rate: 0.225 },
  { upTo: 1_200_000, rate: 0.25 },
  { upTo: null, rate: 0.275 },
];

/** Article 13(1) as replaced by Law 7/2024: 20,000 a year, per taxpayer. */
export const EGYPT_PERSONAL_EXEMPTION = 20_000;

/**
 * The insured wage for a month: the wage actually paid, but never below the
 * floor and never above the ceiling the authority sets for the year. The
 * contribution is computed on this, not on gross - which is the whole reason
 * the floor and ceiling exist.
 */
export const EGYPT_INSURED_WAGE_2027 = { floor: 3_200, ceiling: 19_300 };

/**
 * Old-age, disability and death branch from 1 January 2027. See the header for
 * the source; the other branches are deliberately absent.
 */
export const EGYPT_INSURANCE_RATES_2027 = {
  employee: 0.095,
  employer: 0.125,
};

/**
 * Every social-insurance branch a payroll would carry, with its state.
 *
 * A branch is either grounded - its rate was read from the law or from the
 * authority's own announcement, and the source is named - or it is not
 * configured, in which case its rates are zero AND it says so. The zeros are
 * there so the shape of a complete payroll is visible, not so a payslip can
 * quietly leave a contribution out: the screen prints the unconfigured ones by
 * name, and a run carrying any of them is marked partial.
 */
export type InsuranceBranch = {
  key: "old_age" | "work_injury" | "sickness" | "unemployment";
  nameAr: string;
  nameEn: string;
  employeeRate: number;
  employerRate: number;
  status: "grounded" | "not_configured";
  /** Where the rate came from, or why there is no rate. */
  source: string;
};

export const EGYPT_INSURANCE_BRANCHES_2027: readonly InsuranceBranch[] = [
  {
    key: "old_age",
    nameAr: "تأمين الشيخوخة والعجز والوفاة",
    nameEn: "Old-age, disability and death",
    employeeRate: EGYPT_INSURANCE_RATES_2027.employee,
    employerRate: EGYPT_INSURANCE_RATES_2027.employer,
    status: "grounded",
    source:
      "Law 148/2019 art. 19 (12% / 9%) and the NOSI announcement of 1 Jan 2027 (22% at 12.5% employer / 9.5% insured)",
  },
  {
    key: "work_injury",
    nameAr: "تأمين إصابات العمل",
    nameEn: "Work injury",
    employeeRate: 0,
    employerRate: 0,
    status: "not_configured",
    source:
      "no official rate table read yet; the authority's page only mentions the optional one-third reduction (0.5%)",
  },
  {
    key: "sickness",
    nameAr: "تأمين المرض",
    nameEn: "Sickness",
    employeeRate: 0,
    employerRate: 0,
    status: "not_configured",
    source:
      "no official rate table read yet (the executive regulations carry it)",
  },
  {
    key: "unemployment",
    nameAr: "تأمين البطالة",
    nameEn: "Unemployment",
    employeeRate: 0,
    employerRate: 0,
    status: "not_configured",
    source:
      "no official rate table read yet (the executive regulations carry it)",
  },
];

/** The branches a payslip is still missing, by name - empty when all are in. */
export function unconfiguredBranches(
  branches: readonly InsuranceBranch[] = EGYPT_INSURANCE_BRANCHES_2027,
): InsuranceBranch[] {
  return branches.filter((b) => b.status !== "grounded");
}

/** True while any branch is missing, which makes a run a partial calculation. */
export function payrollIsPartial(
  branches: readonly InsuranceBranch[] = EGYPT_INSURANCE_BRANCHES_2027,
): boolean {
  return unconfiguredBranches(branches).length > 0;
}

export type InsuranceResult = {
  /** The wage the contribution was computed on, after the floor and ceiling. */
  insuredWage: number;
  employeeShare: number;
  employerShare: number;
};

/**
 * Employee and employer social insurance for one month. A wage below the floor
 * is insured at the floor; one above the ceiling at the ceiling. Both shares
 * are computed on the same insured wage, and each is rounded to piastres.
 */
export function socialInsurance(
  monthlyWage: number,
  options: {
    floor?: number;
    ceiling?: number;
    rates?: { employee: number; employer: number };
  } = {},
): InsuranceResult {
  const floor = options.floor ?? EGYPT_INSURED_WAGE_2027.floor;
  const ceiling = options.ceiling ?? EGYPT_INSURED_WAGE_2027.ceiling;
  const rates = options.rates ?? EGYPT_INSURANCE_RATES_2027;
  const wage = Number.isFinite(monthlyWage) ? monthlyWage : 0;
  const insuredWage = Math.min(Math.max(wage, floor), ceiling);
  return {
    insuredWage: round2(insuredWage),
    employeeShare: round2(insuredWage * rates.employee),
    employerShare: round2(insuredWage * rates.employer),
  };
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Article 8's rounding: the annual net income goes down to the nearest ten. */
export function roundDownToTen(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.floor(amount / 10) * 10;
}

/**
 * Annual tax on an annual net income, band by band. The income is rounded down
 * to the nearest ten first, as Article 8 requires, so the same figures always
 * produce the same tax.
 */
export function annualIncomeTax(
  annualNetIncome: number,
  brackets: readonly TaxBracket[] = EGYPT_TAX_BRACKETS_2024,
): number {
  const income = roundDownToTen(annualNetIncome);
  let tax = 0;
  let lower = 0;
  for (const bracket of brackets) {
    const upper = bracket.upTo ?? Infinity;
    if (income <= lower) break;
    const slice = Math.min(income, upper) - lower;
    if (slice > 0) tax += slice * bracket.rate;
    lower = upper;
  }
  return round2(tax);
}

export type MonthlyTaxInput = {
  /** Taxable pay for this month, before the exemption and the tax. */
  grossThisMonth: number;
  /** The employee's own insurance share for this month, which is deductible. */
  employeeInsuranceThisMonth: number;
  /** Taxable pay and insurance already counted in earlier months of the year. */
  grossYearToDate: number;
  insuranceYearToDate: number;
  /** Tax already withheld in earlier months of this year. */
  taxWithheldYearToDate: number;
};

export type MonthlyTaxResult = {
  /** Tax due for this month alone. */
  taxThisMonth: number;
  /** Tax on the year to date, the figure December's cumulative must equal. */
  taxYearToDate: number;
  /** Annual taxable income after the exemption, for the payslip. */
  taxableYearToDate: number;
};

/**
 * Income tax for one month, computed the way Egyptian payroll does it: on the
 * year to date, then minus what has already been withheld. A month's tax is
 * therefore never an isolated guess - December's cumulative equals the annual
 * figure, and a raise in July is corrected in July rather than at year end.
 *
 * Deductible from the year's pay: the personal exemption (Article 13(1)) and
 * the employee's own social insurance share.
 */
export function monthlyIncomeTax(
  input: MonthlyTaxInput,
  options: {
    brackets?: readonly TaxBracket[];
    personalExemption?: number;
  } = {},
): MonthlyTaxResult {
  const brackets = options.brackets ?? EGYPT_TAX_BRACKETS_2024;
  const exemption = options.personalExemption ?? EGYPT_PERSONAL_EXEMPTION;

  const grossYtd = input.grossYearToDate + input.grossThisMonth;
  const insuranceYtd =
    input.insuranceYearToDate + input.employeeInsuranceThisMonth;
  const taxableYtd = Math.max(0, grossYtd - insuranceYtd - exemption);

  const taxYtd = annualIncomeTax(taxableYtd, brackets);
  const taxThisMonth = round2(
    Math.max(0, taxYtd - input.taxWithheldYearToDate),
  );

  return {
    taxThisMonth,
    taxYearToDate: taxYtd,
    taxableYearToDate: round2(taxableYtd),
  };
}

export type PayslipInput = {
  /** Basic salary plus allowances for the month. */
  gross: number;
  /** Anything else withheld this month (loans, penalties) - not tax or insurance. */
  otherDeductions?: number;
  grossYearToDate?: number;
  insuranceYearToDate?: number;
  taxWithheldYearToDate?: number;
  insurance?: {
    floor?: number;
    ceiling?: number;
    rates?: { employee: number; employer: number };
  };
  tax?: { brackets?: readonly TaxBracket[]; personalExemption?: number };
};

export type Payslip = {
  gross: string;
  employeeInsurance: string;
  incomeTax: string;
  otherDeductions: string;
  net: string;
  employerInsurance: string;
  /** What the hotel's cost is: gross plus the employer's share. */
  employerCost: string;
  insuredWage: string;
  taxableYearToDate: string;
  taxYearToDate: string;
};

/**
 * One employee's month: gross, the employee's insurance, the income tax, any
 * other deduction, and the net that reaches them. The employer's share is
 * carried separately because it is a cost of the hotel, not a deduction from
 * the person.
 */
export function payslip(input: PayslipInput): Payslip {
  const gross = round2(Math.max(0, input.gross || 0));
  const insurance = socialInsurance(gross, input.insurance);
  const tax = monthlyIncomeTax(
    {
      grossThisMonth: gross,
      employeeInsuranceThisMonth: insurance.employeeShare,
      grossYearToDate: input.grossYearToDate ?? 0,
      insuranceYearToDate: input.insuranceYearToDate ?? 0,
      taxWithheldYearToDate: input.taxWithheldYearToDate ?? 0,
    },
    input.tax,
  );
  const other = round2(Math.max(0, input.otherDeductions || 0));
  const net = round2(
    gross - insurance.employeeShare - tax.taxThisMonth - other,
  );
  return {
    gross: money2(gross),
    employeeInsurance: money2(insurance.employeeShare),
    incomeTax: money2(tax.taxThisMonth),
    otherDeductions: money2(other),
    net: money2(net),
    employerInsurance: money2(insurance.employerShare),
    employerCost: money2(gross + insurance.employerShare),
    insuredWage: money2(insurance.insuredWage),
    taxableYearToDate: money2(tax.taxableYearToDate),
    taxYearToDate: money2(tax.taxYearToDate),
  };
}

export type DepartmentLine = {
  department: string;
  gross: number;
  employeeInsurance: number;
  incomeTax: number;
  employerInsurance: number;
  net: number;
};

/**
 * The payroll split by department, so a department report shows the real cost
 * of its people: gross plus the employer's share, not just the net paid out.
 */
export function departmentSplit(lines: DepartmentLine[]): DepartmentLine[] {
  const byDepartment = new Map<string, DepartmentLine>();
  for (const line of lines) {
    const key = line.department?.trim() || "غير محدد";
    const current = byDepartment.get(key) ?? {
      department: key,
      gross: 0,
      employeeInsurance: 0,
      incomeTax: 0,
      employerInsurance: 0,
      net: 0,
    };
    current.gross = round2(current.gross + line.gross);
    current.employeeInsurance = round2(
      current.employeeInsurance + line.employeeInsurance,
    );
    current.incomeTax = round2(current.incomeTax + line.incomeTax);
    current.employerInsurance = round2(
      current.employerInsurance + line.employerInsurance,
    );
    current.net = round2(current.net + line.net);
    byDepartment.set(key, current);
  }
  return [...byDepartment.values()].sort((a, b) =>
    a.department.localeCompare(b.department),
  );
}
