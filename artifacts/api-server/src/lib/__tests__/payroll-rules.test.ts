import { describe, expect, it } from "vitest";
import { payrollPosting } from "../ledger-postings.js";
import { monthWorked } from "../payroll-attendance.js";
import {
  adjustPayrollLine,
  draftPayroll,
  insurableWage,
  payRules,
  payrollRunBalances,
  payrollRunTotals,
  yearlyTax,
} from "../payroll-math.js";

const BANDS = [
  { upTo: 40_000, rate: 0 },
  { upTo: 55_000, rate: 10 },
  { upTo: 70_000, rate: 15 },
  { upTo: 200_000, rate: 20 },
  { upTo: 400_000, rate: 22.5 },
  { upTo: 1_200_000, rate: 25 },
  { upTo: null, rate: 27.5 },
];
const rules = payRules({
  fromAttendance: true,
  deductInsurance: true,
  insuranceRate: 11,
  employerInsuranceRate: 18.75,
  insuranceLimits: [
    { from: "2027-01", min: 3200, max: 19300 },
    { from: "2026-01", min: 2700, max: 16700 },
  ],
  deductTax: true,
  taxExemption: 20_000,
  taxBands: BANDS,
  fundRate: 0.05,
});
const member = (pay: number, extra = {}) => ({
  id: 1,
  fullNameAr: "أ",
  baseSalary: pay,
  housingAllowance: 0,
  transportAllowance: 0,
  ...extra,
});
const full = {
  unpaidDays: 0,
  notEmployed: 0,
  lateMinutes: 0,
  overtimeMinutes: 0,
};
const lineOf = (pay: number, month = {}, extra = {}) =>
  draftPayroll([member(pay, extra)], new Map(), {
    rules,
    period: "2026-12",
    worked: new Map([[1, { ...full, ...month }]]),
  }).lines[0];

describe("a year's tax", () => {
  const { taxBands } = rules;
  it("takes each band at its own rate", () => {
    expect(yearlyTax(40_000, taxBands)).toBe(0);
    expect(yearlyTax(55_000, taxBands)).toBe(1_500);
    expect(yearlyTax(70_000, taxBands)).toBe(3_750);
    expect(yearlyTax(200_000, taxBands)).toBe(29_750);
    expect(yearlyTax(400_000, taxBands)).toBe(74_750);
    expect(yearlyTax(1_300_000, taxBands)).toBe(302_250);
  });

  it("taxes a lost band's money at the next band's rate", () => {
    const lost = payRules({
      taxBands: BANDS.map((band, i) =>
        i === 0 ? { ...band, lostAbove: 600_000 } : band,
      ),
    }).taxBands;
    expect(yearlyTax(600_000, lost)).toBe(yearlyTax(600_000, taxBands));
    // the first 40,000 now pay the second band's 10%
    expect(yearlyTax(600_001, lost)).toBeCloseTo(
      yearlyTax(600_001, taxBands) + 4_000,
    );
  });

  it("refuses bands out of order or with no last one", () => {
    const bands = (taxBands: unknown) => () => payRules({ taxBands });
    expect(bands([{ upTo: 100, rate: 1 }])).toThrow();
    expect(
      bands([
        { upTo: 200, rate: 1 },
        { upTo: 100, rate: 2 },
        { upTo: null, rate: 3 },
      ]),
    ).toThrow();
  });
});

describe("the insured wage", () => {
  it("stays inside the limits of the month being paid", () => {
    const limits = rules.insuranceLimits;
    expect(insurableWage(1_000, "2026-12", limits)).toBe(2_700);
    expect(insurableWage(30_000, "2026-12", limits)).toBe(16_700);
    expect(insurableWage(30_000, "2027-01", limits)).toBe(19_300);
    expect(insurableWage(30_000, "2025-12", limits)).toBe(30_000);
  });
});

describe("a month's line under the rules", () => {
  it("is what it always was while no rule is on", () => {
    const { lines } = draftPayroll([member(10_000)]);
    expect(lines[0]).toMatchObject({ deductions: "0.00", net: "10000.00" });
  });

  it("takes insurance, then tax on what is left, then the fund", () => {
    // 11% of 10,000 = 1,100. (8,900 × 12 − 20,000) = 86,800 a year:
    // 1,500 + 2,250 + 16,800 × 20% = 7,110, a twelfth is 592.50, and 0.05% is 5
    expect(lineOf(10_000)).toMatchObject({
      insurance: "1100.00",
      employerInsurance: "1875.00",
      tax: "597.50",
      deductions: "1697.50",
      net: "8302.50",
    });
  });

  it("insures the wage on the person's file when it has one, and nobody exempt", () => {
    expect(lineOf(10_000, {}, { insurableWage: "5000.00" }).insurance).toBe(
      "550.00",
    );
    expect(lineOf(10_000, {}, { insured: false })).toMatchObject({
      insurance: "0.00",
      employerInsurance: "0.00",
    });
  });

  it("prices absence, lateness and overtime from the same day", () => {
    // 300 a day, 37.50 an hour
    expect(
      lineOf(9_000, { unpaidDays: 2, lateMinutes: 60, overtimeMinutes: 120 }),
    ).toMatchObject({ absence: "637.50", overtime: "101.25" });
  });

  it("never leaves a person owing the hotel their salary", () => {
    const line = lineOf(9_000, { unpaidDays: 31 });
    expect(line).toMatchObject({
      absence: "9000.00",
      insurance: "0.00",
      tax: "0.00",
      net: "0.00",
      employerInsurance: "1687.50",
    });
  });

  it("works tax out again when overtime or absence is corrected", () => {
    const line = lineOf(10_000, { unpaidDays: 3 });
    const fixed = adjustPayrollLine(
      line,
      { absence: 0, deductions: 100 },
      rules,
    );
    expect(fixed).toMatchObject({
      absence: "0.00",
      tax: "597.50",
      deductions: "1797.50",
      net: "8202.50",
    });
  });

  it("keeps a typed deduction apart from the worked out ones", () => {
    const typed = adjustPayrollLine(lineOf(10_000), { deductions: 100 }, rules);
    if (typed.tooMuch) throw new Error("refused");
    const again = adjustPayrollLine(
      { ...lineOf(10_000), ...typed },
      { overtime: 500 },
      rules,
    );
    if (again.tooMuch) throw new Error("refused");
    expect(
      Number(again.deductions) - Number(again.insurance) - Number(again.tax),
    ).toBeCloseTo(100);
  });

  it("adds up to a run the approval accepts, and an entry that balances", () => {
    const lines = [lineOf(10_000), lineOf(7_777.77, { unpaidDays: 1.5 })];
    const totals = payrollRunTotals(lines);
    const sum = (key: "deductions" | "net") =>
      lines.reduce((total, line) => total + Number(line[key]), 0);
    expect(
      payrollRunBalances(totals, {
        gross: Number(totals.totalGross),
        deductions: sum("deductions"),
        net: sum("net"),
      }),
    ).toBe(true);
    const entry = payrollPosting({ id: 1, period: "2026-12", ...totals });
    const side = (key: "debit" | "credit") =>
      Math.round(
        entry.lines.reduce((total, line) => total + Number(line[key] ?? 0), 0) *
          100,
      );
    expect(side("debit")).toBe(side("credit"));
    const owed = entry.lines.find((line) => line.accountCode === "2030");
    expect(Number(owed?.credit).toFixed(2)).toBe(totals.totalNet);
  });
});

describe("a person's month", () => {
  const month = { start: "2026-12-01", end: "2026-12-31" };
  const person = { hireDate: "2020-01-01", endDate: null };
  const day = (workDate: string, status = "absent") => ({
    workDate,
    status,
    lateMinutes: status === "late" ? 20 : 0,
    overtimeMinutes: 0,
  });
  const leave = (leaveType: string, startDate: string, endDate: string) => ({
    leaveType,
    startDate,
    endDate,
  });

  it("counts a day once, and not at all inside paid leave", () => {
    expect(
      monthWorked(
        person,
        month,
        [
          day("2026-12-03"),
          day("2026-12-10"),
          day("2026-12-20"),
          day("2026-12-21", "late"),
        ],
        [
          leave("unpaid", "2026-11-29", "2026-12-03"),
          leave("sick", "2026-12-10", "2026-12-11"),
        ],
      ),
    ).toEqual({
      unpaidDays: 4,
      notEmployed: 0,
      lateMinutes: 20,
      overtimeMinutes: 0,
    });
  });

  it("leaves out the days before joining and after leaving", () => {
    const joined = monthWorked(
      { hireDate: "2026-12-17", endDate: "2026-12-30" },
      month,
      [day("2026-12-05"), day("2026-12-18")],
      [],
    );
    expect(joined.unpaidDays).toBe(1);
    expect(joined.notEmployed).toBeCloseTo(17 / 31);
  });
});
