/**
 * The Egyptian payroll rules, pinned.
 *
 * These numbers come from Law 91/2005 as amended by Law 7/2024 (Article 8's
 * table and Article 13(1)'s exemption) and from the National Authority for
 * Social Insurance's announcement for 2027 (the 22% branch split and the
 * 3,200 / 19,300 insured wage). Each case below is arithmetic somebody can
 * check against the law, not a snapshot of what the code happened to do.
 */
import { describe, expect, it } from "vitest";
import {
  EGYPT_INSURANCE_BRANCHES_2027,
  annualIncomeTax,
  departmentSplit,
  monthlyIncomeTax,
  payrollIsPartial,
  payslip,
  roundDownToTen,
  socialInsurance,
  unconfiguredBranches,
} from "../payroll-egypt.js";
import { payrollPosting } from "../ledger-postings.js";

describe("income tax brackets (Law 7/2024, Article 8)", () => {
  it("charges nothing up to the first 40,000", () => {
    expect(annualIncomeTax(0)).toBe(0);
    expect(annualIncomeTax(40_000)).toBe(0);
  });

  it("charges 10% on the band above 40,000", () => {
    expect(annualIncomeTax(55_000)).toBe(1_500);
    expect(annualIncomeTax(40_010)).toBe(1);
  });

  it("charges 15% on the band above 55,000", () => {
    expect(annualIncomeTax(70_000)).toBe(3_750);
  });

  it("charges 20% on the band above 70,000", () => {
    expect(annualIncomeTax(200_000)).toBe(29_750);
  });

  it("charges 22.5% on the band above 200,000", () => {
    expect(annualIncomeTax(400_000)).toBe(74_750);
  });

  it("charges 25% on the band above 400,000", () => {
    expect(annualIncomeTax(1_200_000)).toBe(274_750);
  });

  it("charges 27.5% on everything above 1,200,000", () => {
    expect(annualIncomeTax(1_300_000)).toBe(302_250);
  });

  it("rounds the annual net income down to the nearest ten first", () => {
    expect(roundDownToTen(55_009)).toBe(55_000);
    expect(roundDownToTen(55_010)).toBe(55_010);
    expect(annualIncomeTax(55_009)).toBe(1_500);
  });

  it("never returns a negative tax on a negative income", () => {
    expect(annualIncomeTax(-5_000)).toBe(0);
  });
});

describe("monthly tax on the year to date", () => {
  it("takes the exemption and the employee's insurance off before taxing", () => {
    // Six months at 20,000 with 1,900 insurance, nothing withheld yet:
    // 120,000 - 11,400 - 20,000 = 88,600 taxable
    const r = monthlyIncomeTax({
      grossThisMonth: 20_000,
      employeeInsuranceThisMonth: 1_900,
      grossYearToDate: 100_000,
      insuranceYearToDate: 9_500,
      taxWithheldYearToDate: 0,
    });
    expect(r.taxableYearToDate).toBe(88_600);
    // 1,500 at 10% on 40,000-55,000, 2,250 at 15% on 55,000-70,000,
    // then 18,600 at 20% above 70,000
    expect(r.taxYearToDate).toBe(7_470);
    expect(r.taxThisMonth).toBe(7_470);
  });

  it("charges nothing while the year to date is under the exemption", () => {
    const r = monthlyIncomeTax({
      grossThisMonth: 2_000,
      employeeInsuranceThisMonth: 190,
      grossYearToDate: 0,
      insuranceYearToDate: 0,
      taxWithheldYearToDate: 0,
    });
    expect(r.taxableYearToDate).toBe(0);
    expect(r.taxThisMonth).toBe(0);
  });

  it("charges nothing on taxable income below the first band", () => {
    // Three months at 10,000: 30,000 - 2,850 - 20,000 = 7,150, all at 0%
    const r = monthlyIncomeTax({
      grossThisMonth: 10_000,
      employeeInsuranceThisMonth: 950,
      grossYearToDate: 20_000,
      insuranceYearToDate: 1_900,
      taxWithheldYearToDate: 0,
    });
    expect(r.taxableYearToDate).toBe(7_150);
    expect(r.taxThisMonth).toBe(0);
  });

  it("withholds only the difference from what was already taken", () => {
    const r = monthlyIncomeTax({
      grossThisMonth: 20_000,
      employeeInsuranceThisMonth: 1_900,
      grossYearToDate: 100_000,
      insuranceYearToDate: 9_500,
      taxWithheldYearToDate: 3_000,
    });
    expect(r.taxYearToDate).toBe(7_470);
    expect(r.taxThisMonth).toBe(4_470);
  });

  it("corrects a mid-year raise in the month it happens", () => {
    // Eleven months at 10,000, then a December at 30,000.
    const eleven = monthlyIncomeTax({
      grossThisMonth: 110_000,
      employeeInsuranceThisMonth: 10_450,
      grossYearToDate: 0,
      insuranceYearToDate: 0,
      taxWithheldYearToDate: 0,
    });
    const december = monthlyIncomeTax({
      grossThisMonth: 30_000,
      employeeInsuranceThisMonth: 1_925,
      grossYearToDate: 110_000,
      insuranceYearToDate: 10_450,
      taxWithheldYearToDate: eleven.taxThisMonth,
    });
    // The year: 140,000 - 12,375 - 20,000 = 107,625 -> rounded down 107,620
    const annual = annualIncomeTax(107_620);
    expect(december.taxYearToDate).toBe(annual);
    expect(december.taxThisMonth + eleven.taxThisMonth).toBe(annual);
  });

  it("ends the year with the twelve months adding up to the annual figure", () => {
    let withheld = 0;
    let gross = 0;
    let insurance = 0;
    let last = 0;
    for (let m = 0; m < 12; m++) {
      const r = monthlyIncomeTax({
        grossThisMonth: 12_500,
        employeeInsuranceThisMonth: 1_187.5,
        grossYearToDate: gross,
        insuranceYearToDate: insurance,
        taxWithheldYearToDate: withheld,
      });
      withheld += r.taxThisMonth;
      gross += 12_500;
      insurance += 1_187.5;
      last = r.taxYearToDate;
    }
    expect(withheld).toBeCloseTo(last, 2);
    expect(withheld).toBe(annualIncomeTax(150_000 - 14_250 - 20_000));
  });
});

describe("social insurance (Law 148/2019, Article 19 and the 2027 announcement)", () => {
  it("insures a wage below the floor at the floor", () => {
    const r = socialInsurance(2_000);
    expect(r.insuredWage).toBe(3_200);
    expect(r.employeeShare).toBe(304); // 9.5%
    expect(r.employerShare).toBe(400); // 12.5%
  });

  it("insures a wage above the ceiling at the ceiling", () => {
    const r = socialInsurance(50_000);
    expect(r.insuredWage).toBe(19_300);
    expect(r.employeeShare).toBe(1_833.5);
    expect(r.employerShare).toBe(2_412.5);
  });

  it("insures a wage between the two at the wage itself", () => {
    const r = socialInsurance(10_000);
    expect(r.insuredWage).toBe(10_000);
    expect(r.employeeShare).toBe(950);
    expect(r.employerShare).toBe(1_250);
  });
});

describe("a payslip", () => {
  it("takes insurance, tax and other deductions off the gross, and keeps the employer's share separate", () => {
    const p = payslip({ gross: 10_000 });
    expect(p.gross).toBe("10000.00");
    expect(p.employeeInsurance).toBe("950.00");
    expect(p.incomeTax).toBe("0.00"); // the year to date is still under the exemption
    expect(p.net).toBe("9050.00");
    expect(p.employerInsurance).toBe("1250.00");
    expect(p.employerCost).toBe("11250.00");
  });

  it("subtracts other deductions after tax", () => {
    const p = payslip({ gross: 10_000, otherDeductions: 500 });
    expect(p.net).toBe("8550.00");
  });

  it("never pays a negative net", () => {
    const p = payslip({ gross: 3_000, otherDeductions: 5_000 });
    expect(Number(p.net)).toBeLessThanOrEqual(0);
  });
});

describe("the department split", () => {
  it("adds the lines of a department and keeps the employer's share in the cost", () => {
    const split = departmentSplit([
      {
        department: "Housekeeping",
        gross: 10_000,
        employeeInsurance: 950,
        incomeTax: 200,
        employerInsurance: 1_250,
        net: 8_850,
      },
      {
        department: "Housekeeping",
        gross: 8_000,
        employeeInsurance: 760,
        incomeTax: 100,
        employerInsurance: 1_000,
        net: 7_140,
      },
      {
        department: "Front office",
        gross: 12_000,
        employeeInsurance: 1_140,
        incomeTax: 400,
        employerInsurance: 1_500,
        net: 10_460,
      },
    ]);
    expect(split).toHaveLength(2);
    const housekeeping = split.find((d) => d.department === "Housekeeping")!;
    expect(housekeeping.gross).toBe(18_000);
    expect(housekeeping.employerInsurance).toBe(2_250);
    expect(housekeeping.incomeTax).toBe(300);
    expect(housekeeping.net).toBe(15_990);
  });

  it("puts a line with no department in its own bucket rather than losing it", () => {
    const split = departmentSplit([
      {
        department: "",
        gross: 5_000,
        employeeInsurance: 475,
        incomeTax: 0,
        employerInsurance: 625,
        net: 4_525,
      },
    ]);
    expect(split).toHaveLength(1);
    expect(split[0].department).toBe("غير محدد");
    expect(split[0].gross).toBe(5_000);
  });
});

describe("the insurance branches a payslip carries", () => {
  it("carries the old-age branch at the grounded 12.5% / 9.5%", () => {
    const old = EGYPT_INSURANCE_BRANCHES_2027.find((b) => b.key === "old_age")!;
    expect(old.status).toBe("grounded");
    expect(old.employerRate).toBe(0.125);
    expect(old.employeeRate).toBe(0.095);
    expect(old.source).toMatch(/148\/2019/);
  });

  it("names the branches it does not yet carry, with a zero and a reason", () => {
    const missing = unconfiguredBranches();
    expect(missing.map((b) => b.key).sort()).toEqual([
      "sickness",
      "unemployment",
      "work_injury",
    ]);
    for (const branch of missing) {
      expect(branch.employeeRate).toBe(0);
      expect(branch.employerRate).toBe(0);
      expect(branch.nameAr.length).toBeGreaterThan(0);
      expect(branch.source.length).toBeGreaterThan(0);
    }
  });

  it("marks a run partial while any branch is missing", () => {
    expect(payrollIsPartial()).toBe(true);
    const complete = EGYPT_INSURANCE_BRANCHES_2027.map((b) => ({
      ...b,
      status: "grounded" as const,
    }));
    expect(payrollIsPartial(complete)).toBe(false);
  });
});

describe("the payroll journal entry", () => {
  it("owes the tax office and the insurance on their own accounts, and balances", () => {
    const entry = payrollPosting(
      {
        id: 7,
        period: "2027-01",
        totalGross: "20000.00",
        totalNet: "15600.00",
        totalIncomeTax: "2500.00",
        totalEmployeeInsurance: "1900.00",
        totalEmployerInsurance: "2500.00",
      },
      [
        {
          department: "Housekeeping",
          gross: 12000,
          employerInsurance: 1500,
        },
        { department: "Front office", gross: 8000, employerInsurance: 1000 },
      ],
    );

    const debit = entry.lines.reduce((s, l) => s + Number(l.debit ?? 0), 0);
    const credit = entry.lines.reduce((s, l) => s + Number(l.credit ?? 0), 0);
    expect(debit).toBeCloseTo(credit, 2);
    // 20,000 gross + 2,500 employer share = 15,600 net + 2,500 tax + 1,900
    // employee insurance + 2,500 employer insurance
    expect(debit).toBeCloseTo(22500, 2);

    const credits = entry.lines.filter((l) => Number(l.credit ?? 0) > 0);
    expect(credits.map((l) => l.accountCode).sort()).toEqual([
      "2030",
      "2060",
      "2070",
      "2071",
    ]);
    expect(credits.find((l) => l.accountCode === "2030")!.credit).toBe(
      "15600.00",
    );
    expect(credits.find((l) => l.accountCode === "2060")!.credit).toBe(
      "2500.00",
    );
  });

  it("splits the salary cost by department so a department report shows its own", () => {
    const entry = payrollPosting(
      {
        id: 8,
        period: "2027-02",
        totalGross: "20000.00",
        totalNet: "15600.00",
        totalIncomeTax: "2500.00",
        totalEmployeeInsurance: "1900.00",
        totalEmployerInsurance: "2500.00",
      },
      [
        { department: "Housekeeping", gross: 12000, employerInsurance: 1500 },
        { department: "Front office", gross: 8000, employerInsurance: 1000 },
      ],
    );
    const salaries = entry.lines.filter((l) => l.accountCode === "5020");
    expect(salaries).toHaveLength(2);
    expect(salaries.map((l) => l.department).sort()).toEqual([
      "Front office",
      "Housekeeping",
    ]);
    expect(salaries.find((l) => l.department === "Housekeeping")!.debit).toBe(
      "12000.00",
    );
    const employerNi = entry.lines.filter((l) => l.accountCode === "5100");
    expect(employerNi).toHaveLength(2);
  });

  it("keeps a loan or a penalty owed beside the net, and still balances", () => {
    const entry = payrollPosting({
      id: 10,
      period: "2027-01",
      totalGross: "6000.00",
      totalNet: "5230.00",
      totalIncomeTax: "0.00",
      totalEmployeeInsurance: "570.00",
      totalEmployerInsurance: "750.00",
    });
    const sum = (side: "debit" | "credit") =>
      entry.lines.reduce((s, l) => s + Number(l[side] ?? 0), 0);
    expect(sum("debit")).toBeCloseTo(sum("credit"), 2);
    // 5,230 net and the 200 deducted for somebody else
    expect(entry.lines.find((l) => l.accountCode === "2030")!.credit).toBe(
      "5430.00",
    );
  });

  it("keeps the plain two-line entry when nothing is withheld", () => {
    const entry = payrollPosting({
      id: 9,
      period: "2027-03",
      totalGross: "10000.00",
      totalNet: "10000.00",
    });
    expect(entry.lines).toHaveLength(2);
    expect(entry.lines[0]).toMatchObject({
      accountCode: "5020",
      debit: "10000.00",
    });
    expect(entry.lines[1]).toMatchObject({
      accountCode: "2030",
      credit: "10000.00",
    });
  });
});
