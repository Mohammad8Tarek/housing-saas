import { describe, expect, it } from "vitest";

import type { LedgerRequest } from "../ledger.js";
import {
  membershipDuesPosting,
  payrollPosting,
  payrollPaymentPosting,
  restaurantCheckPosting as checkPosting,
  sportsEnrolmentPosting,
  supplierInvoicePosting,
  supplierPaymentPosting,
} from "../ledger-postings.js";
import {
  adjustPayrollLine,
  contractsInForce,
  draftPayroll,
  payrollRunBalances,
  payrollRunTotals,
} from "../payroll-math.js";
import { checkTotals, isEmptyCheck } from "../restaurant-check.js";
import { classifyMatch, invoiceCap } from "../procurement-match.js";
import { vatReturnFrom, type TaxDefinition } from "../vat-return.js";
import {
  STARTER_CHART,
  normalBalanceOf,
  parentCodeOf,
} from "../starter-chart.js";

/**
 * The money rules of the ERP modules, read without a database: which accounts
 * each event posts to, and the arithmetic of payroll, checks, the three-way
 * match and the VAT return.
 */

const side = (req: LedgerRequest, key: "debit" | "credit") =>
  Math.round(
    req.lines.reduce((sum, line) => sum + Number(line[key] ?? 0), 0) * 100,
  ) / 100;

const accounts = (req: LedgerRequest, key: "debit" | "credit") =>
  req.lines
    .filter((line) => Number(line[key] ?? 0) > 0)
    .map((line) => line.accountCode)
    .sort();

const expectBalanced = (req: LedgerRequest) =>
  expect(side(req, "debit")).toBe(side(req, "credit"));

/** A check that is paid for always has an entry. */
const checkEntry = (...args: Parameters<typeof checkPosting>) =>
  checkPosting(...args)!;

describe("ledger postings", () => {
  it("payroll: Dr 5020 / Cr 2030 for the gross, dated the first of its month", () => {
    const req = payrollPosting({
      id: 7,
      period: "2027-01",
      totalGross: "12500.00",
      totalNet: "11000.00",
    });
    expectBalanced(req);
    expect(accounts(req, "debit")).toEqual(["5020"]);
    expect(accounts(req, "credit")).toEqual(["2030"]);
    expect(side(req, "debit")).toBe(12500);
    expect(req.entryDate).toBe("2027-01-01");
    expect(req.sourceType).toBe("payroll");
  });

  it("restaurant check without service charge: cash, revenue and VAT balance", () => {
    const totals = checkTotals({
      subtotal: 200,
      discountPercent: 0,
      serviceChargePercent: 0,
      taxPercent: 14,
    });
    const req = checkEntry({ id: 1, checkNumber: "C-1", ...totals }, "cash");
    expectBalanced(req);
    expect(accounts(req, "debit")).toEqual(["1010"]);
    expect(accounts(req, "credit")).toEqual(["2020", "4020"]);
  });

  it("restaurant check on a room or member account debits the receivable 1030", () => {
    const row = { id: 2, checkNumber: "C-2", total: "100.00", taxAmount: "0" };
    expect(accounts(checkEntry(row, "room_charge"), "debit")).toEqual(["1030"]);
    expect(accounts(checkEntry(row, "member_account"), "debit")).toEqual([
      "1030",
    ]);
    expect(accounts(checkEntry(row, "card"), "debit")).toEqual(["1020"]);
    // nothing was taken and nothing was earned
    expect(checkPosting(row, "complimentary")).toBeNull();
  });

  it("paying a run clears what the approval accrued, net only", () => {
    const run = { id: 3, period: "2026-12", totalNet: "4500.00" };
    const req = payrollPaymentPosting(run, "bank_transfer", "2026-12-28")!;
    expectBalanced(req);
    expect(accounts(req, "debit")).toEqual(["2030"]);
    expect(accounts(req, "credit")).toEqual(["1020"]);
    expect(req.entryDate).toBe("2026-12-28");
    expect(
      payrollPaymentPosting({ ...run, totalNet: 0 }, "cash", "2026-12-28"),
    ).toBeNull();
  });

  it("money handed back on a subscription comes out of its revenue", () => {
    const req = membershipDuesPosting(
      { id: 9, subscriptionNumber: "SUB-9", paidAmount: "-200" },
      "2026-12-20",
      "card",
    )!;
    expectBalanced(req);
    expect(accounts(req, "debit")).toEqual(["4030"]);
    expect(accounts(req, "credit")).toEqual(["1020"]);
  });

  // The check's total already holds the service charge, so revenue is the
  // total less tax and service: counting the service charge in both lines
  // left credits above debits and the ledger refused every such check.
  it("restaurant check with a service charge balances, service on its own line", () => {
    const totals = checkTotals({
      subtotal: 1000,
      discountPercent: 0,
      serviceChargePercent: 12,
      taxPercent: 14,
    });
    const req = checkEntry({ id: 5, checkNumber: "C-5", ...totals }, "cash");
    expectBalanced(req);
    expect(side(req, "debit")).toBe(1276.8);
    const credits = req.lines
      .filter((line) => Number(line.credit ?? 0) > 0)
      .map((line) => [line.accountCode, line.credit, line.description]);
    expect(credits).toEqual([
      ["4020", "1000.00", "Check C-5 revenue"],
      ["2020", "156.80", "Check C-5 VAT"],
      ["4020", "120.00", "Check C-5 service charge"],
    ]);
  });

  it("restaurant check with a member discount and awkward rates still balances to the piastre", () => {
    for (const subtotal of [33.33, 101.01, 47.5, 999.99, 0.07]) {
      const totals = checkTotals({
        subtotal,
        discountPercent: 15,
        serviceChargePercent: 12.5,
        taxPercent: 14,
      });
      expectBalanced(
        checkEntry({ id: 6, checkNumber: "C-6", ...totals }, "card"),
      );
    }
  });

  it("supplier invoice: Dr expense + Dr 1070 input VAT / Cr 2010 for the gross", () => {
    const req = supplierInvoicePosting({
      id: 3,
      invoiceNumber: "INV-9",
      entryDate: "2026-12-01",
      expenseAccountCode: "5030",
      subtotal: 1000,
      taxAmount: 140,
      total: 1140,
    });
    expectBalanced(req);
    expect(accounts(req, "debit")).toEqual(["1070", "5030"]);
    expect(accounts(req, "credit")).toEqual(["2010"]);
    expect(side(req, "credit")).toBe(1140);
  });

  it("supplier invoice without VAT has no 1070 line", () => {
    const req = supplierInvoicePosting({
      id: 4,
      invoiceNumber: "INV-10",
      entryDate: "2026-12-01",
      expenseAccountCode: "5010",
      subtotal: 500,
      taxAmount: 0,
      total: 500,
    });
    expectBalanced(req);
    expect(accounts(req, "debit")).toEqual(["5010"]);
  });

  it("supplier payment: Dr 2010 / Cr 1010 cash or 1020 bank", () => {
    const base = {
      invoiceId: 3,
      invoiceNumber: "INV-9",
      entryDate: "2026-12-16",
      amount: 600,
    };
    const cash = supplierPaymentPosting({ ...base, method: "cash" });
    const bank = supplierPaymentPosting({ ...base, method: "bank_transfer" });
    expectBalanced(cash);
    expectBalanced(bank);
    expect(accounts(cash, "debit")).toEqual(["2010"]);
    expect(accounts(cash, "credit")).toEqual(["1010"]);
    expect(accounts(bank, "credit")).toEqual(["1020"]);
  });

  it("the supplier is named on every line of its invoice and its payment", () => {
    const invoice = supplierInvoicePosting({
      id: 7,
      invoiceNumber: "INV-77",
      entryDate: "2026-12-01",
      expenseAccountCode: "5010",
      subtotal: 1000,
      taxAmount: 140,
      total: 1140,
      supplierId: 42,
    });
    expect(invoice.lines.map((line) => line.partnerType)).toEqual([
      "supplier",
      "supplier",
      "supplier",
    ]);
    expect(invoice.lines.map((line) => line.partnerId)).toEqual([42, 42, 42]);

    const payment = supplierPaymentPosting({
      invoiceId: 7,
      invoiceNumber: "INV-77",
      entryDate: "2026-12-16",
      method: "bank_transfer",
      amount: 1140,
      supplierId: 42,
    });
    expect(payment.lines.every((line) => line.partnerId === 42)).toBe(true);

    // an invoice with no supplier named posts exactly as it did before: no
    // partner rather than a wrong one
    const anonymous = supplierInvoicePosting({
      id: 8,
      invoiceNumber: "INV-78",
      entryDate: "2026-12-01",
      expenseAccountCode: "5010",
      subtotal: 100,
      taxAmount: 0,
      total: 100,
    });
    expect(anonymous.lines.every((line) => !line.partnerType)).toBe(true);
  });

  it("membership dues post Dr 1010 / Cr 4030 only when money was taken", () => {
    const paid = membershipDuesPosting(
      { id: 5, subscriptionNumber: "S-5", paidAmount: "750.00" },
      "2026-12-16",
    );
    expect(paid).not.toBeNull();
    expectBalanced(paid!);
    expect(accounts(paid!, "debit")).toEqual(["1010"]);
    expect(accounts(paid!, "credit")).toEqual(["4030"]);
    expect(paid!.entryDate).toBe("2026-12-16");
    expect(
      membershipDuesPosting({ id: 6, paidAmount: "0" }, "2026-12-16"),
    ).toBeNull();
  });

  it("sports enrolment posts Dr 1010 / Cr 4040 only when paid, on the enrolment date", () => {
    const paid = sportsEnrolmentPosting(
      { id: 8, paidAmount: 300, enrolledAt: "2026-12-10" },
      "2026-12-16",
    );
    expectBalanced(paid!);
    expect(accounts(paid!, "credit")).toEqual(["4040"]);
    expect(paid!.entryDate).toBe("2026-12-10");
    // it says sports, not membership: the journal names the module that earned it
    expect(paid!.sourceType).toBe("sports");
    expect(
      sportsEnrolmentPosting({ id: 9, paidAmount: 0 }, "2026-12-16"),
    ).toBeNull();
  });

  it("every account a posting rule names exists and is postable in the starter chart", () => {
    const postable = new Set(
      STARTER_CHART.filter((a) => a.isPostable).map((a) => a.code),
    );
    for (const code of [
      "1010",
      "1020",
      "1030",
      "1070",
      "2010",
      "2020",
      "2030",
      "4020",
      "4030",
      "4040",
      "5010",
      "5020",
    ]) {
      expect(postable.has(code), `account ${code}`).toBe(true);
    }
  });
});

describe("starter chart", () => {
  it("has unique codes and every account hangs under an existing heading", () => {
    const codes = STARTER_CHART.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const account of STARTER_CHART) {
      const parent = parentCodeOf(account);
      if (parent) expect(codes).toContain(parent);
    }
  });

  it("gives liabilities, equity and revenue a credit normal balance", () => {
    expect(normalBalanceOf("asset")).toBe("debit");
    expect(normalBalanceOf("expense")).toBe("debit");
    expect(normalBalanceOf("liability")).toBe("credit");
    expect(normalBalanceOf("equity")).toBe("credit");
    expect(normalBalanceOf("revenue")).toBe("credit");
  });
});

describe("payroll", () => {
  it("drafts each line at base + allowances, with no overtime or deductions", () => {
    const { lines, gross, net } = draftPayroll([
      {
        id: 1,
        fullNameAr: "أ",
        baseSalary: "5000",
        housingAllowance: "1000",
        transportAllowance: "500",
      },
      {
        id: 2,
        fullNameAr: "ب",
        baseSalary: "4000",
        housingAllowance: "0",
        transportAllowance: "250",
      },
    ]);
    expect(lines[0]).toMatchObject({
      basicSalary: "5000.00",
      allowances: "1500.00",
      overtime: "0.00",
      deductions: "0.00",
      net: "6500.00",
    });
    expect(gross).toBe(10750);
    expect(net).toBe(10750);
  });

  it("pays the contract in force, and the profile only without one", () => {
    const employees = [
      {
        id: 1,
        fullNameAr: "أ",
        baseSalary: "5000",
        housingAllowance: "1000",
        transportAllowance: "500",
      },
      {
        id: 2,
        fullNameAr: "ب",
        baseSalary: "4000",
        housingAllowance: "0",
        transportAllowance: "250",
      },
    ];
    const contracts = contractsInForce(
      [
        // the old contract, replaced by the renewal below
        {
          employeeId: 1,
          basicSalary: "6000",
          allowances: "800",
          status: "active",
          startDate: "2025-01-01",
          endDate: null,
        },
        {
          employeeId: 1,
          basicSalary: "8000",
          allowances: "500",
          status: "active",
          startDate: "2026-06-01",
          endDate: null,
        },
        // starts after the month, ended before it, or not active: none count
        {
          employeeId: 2,
          basicSalary: "9000",
          allowances: "0",
          status: "active",
          startDate: "2027-01-01",
          endDate: null,
        },
        {
          employeeId: 2,
          basicSalary: "9000",
          allowances: "0",
          status: "active",
          startDate: "2025-01-01",
          endDate: "2026-11-30",
        },
        {
          employeeId: 2,
          basicSalary: "9000",
          allowances: "0",
          status: "terminated",
          startDate: "2025-01-01",
          endDate: null,
        },
      ],
      { start: "2026-12-01", end: "2026-12-31" },
    );
    const { lines, gross } = draftPayroll(employees, contracts);
    expect(lines[0]).toMatchObject({
      basicSalary: "8000.00",
      allowances: "500.00",
      net: "8500.00",
    });
    expect(lines[1]).toMatchObject({
      basicSalary: "4000.00",
      allowances: "250.00",
      net: "4250.00",
    });
    expect(gross).toBe(12750);
  });

  it("net = base + allowances + overtime - deductions", () => {
    const line = {
      basicSalary: "5000.00",
      allowances: "1500.00",
      overtime: "0.00",
      deductions: "0.00",
    };
    expect(adjustPayrollLine(line, { overtime: 300, deductions: 200 })).toEqual(
      {
        tooMuch: false,
        overtime: "300.00",
        deductions: "200.00",
        net: "6600.00",
      },
    );
  });

  it("keeps the stored figure when a field is left out of the edit", () => {
    const line = {
      basicSalary: "5000.00",
      allowances: "0.00",
      overtime: "100.00",
      deductions: "50.00",
    };
    const result = adjustPayrollLine(line, { deductions: "" });
    expect(result).toMatchObject({ overtime: "100.00", deductions: "50.00" });
  });

  it("refuses deductions larger than the line's earnings", () => {
    const line = {
      basicSalary: "1000.00",
      allowances: "0.00",
      overtime: "0.00",
      deductions: "0.00",
    };
    expect(adjustPayrollLine(line, { deductions: 1000.01 })).toEqual({
      tooMuch: true,
    });
  });

  it("totals a run and checks gross - deductions = net before approval", () => {
    const totals = payrollRunTotals([
      {
        basicSalary: "5000",
        allowances: "1500",
        overtime: "300",
        deductions: "200",
        net: "6600",
      },
      {
        basicSalary: "4000",
        allowances: "250",
        overtime: "0",
        deductions: "0",
        net: "4250",
      },
    ]);
    expect(totals).toEqual({
      employeeCount: 2,
      totalGross: "11050.00",
      totalDeductions: "200.00",
      totalIncomeTax: "0.00",
      totalEmployeeInsurance: "0.00",
      totalEmployerInsurance: "0.00",
      totalNet: "10850.00",
    });
    const sums = { gross: 11050, deductions: 200, net: 10850 };
    expect(payrollRunBalances(totals, sums)).toBe(true);
    expect(payrollRunBalances(totals, { ...sums, net: 10849 })).toBe(false);
    expect(
      payrollRunBalances(
        { totalGross: "100", totalDeductions: "10", totalNet: "80" },
        { gross: 100, deductions: 10, net: 80 },
      ),
    ).toBe(false);
  });
});

describe("restaurant check totals", () => {
  it("takes the member discount first, then service charge, then tax on both", () => {
    expect(
      checkTotals({
        subtotal: 1000,
        discountPercent: 10,
        serviceChargePercent: 12,
        taxPercent: 14,
      }),
    ).toEqual({
      subtotal: "1000.00",
      discountAmount: "100.00",
      serviceCharge: "108.00",
      taxAmount: "141.12",
      total: "1149.12",
    });
  });

  it("treats a zero or missing total as an empty check", () => {
    expect(isEmptyCheck({ total: "0.00" })).toBe(true);
    expect(isEmptyCheck(null)).toBe(true);
    expect(isEmptyCheck({ total: "0.01" })).toBe(false);
  });
});

describe("three-way match", () => {
  it("classifies an order by what arrived and what was billed", () => {
    expect(classifyMatch(100, 0, 0)).toBe("awaiting_receipt");
    expect(classifyMatch(100, 100, 0)).toBe("awaiting_invoice");
    expect(classifyMatch(100, 100, 100)).toBe("matched");
    expect(classifyMatch(100, 100, 100.005)).toBe("matched");
    expect(classifyMatch(100, 60, 80)).toBe("over_invoiced");
    expect(classifyMatch(100, 120, 120)).toBe("over_received");
    expect(classifyMatch(100, 100, 90)).toBe("variance");
  });

  it("caps a new invoice's net at what was received less what was billed", () => {
    expect(invoiceCap(400, 1000, 600)).toEqual({ allowed: 400, over: false });
    expect(invoiceCap(400.01, 1000, 600).over).toBe(false);
    expect(invoiceCap(400.02, 1000, 600).over).toBe(true);
  });
});

describe("VAT return", () => {
  const vat: TaxDefinition[] = [
    {
      code: "VAT14",
      nameAr: "ضريبة قيمة مضافة 14% - مبيعات",
      rate: "14.000",
      scope: "sales",
      accountCode: "2020",
    },
    {
      code: "VAT14-IN",
      nameAr: "ضريبة قيمة مضافة 14% - مشتريات",
      rate: "14.000",
      scope: "purchase",
      accountCode: "1070",
    },
  ];

  it("nets output VAT against input VAT through the tax model", () => {
    const due = vatReturnFrom(
      vat,
      [
        { code: "2020", debit: 10, credit: 1410 },
        { code: "1070", debit: 560, credit: 0 },
      ],
      "2026-12",
    );
    expect(due).toMatchObject({
      period: "2026-12",
      outputVat: 1400,
      inputVat: 560,
      net: 840,
      due: true,
    });
    // the return can be read back to the rate and the account behind it
    expect(due.taxes).toEqual([
      {
        code: "VAT14",
        nameAr: "ضريبة قيمة مضافة 14% - مبيعات",
        nameEn: "",
        rate: 14,
        scope: "sales",
        accountCode: "2020",
        amount: 1400,
      },
      {
        code: "VAT14-IN",
        nameAr: "ضريبة قيمة مضافة 14% - مشتريات",
        nameEn: "",
        rate: 14,
        scope: "purchase",
        accountCode: "1070",
        amount: 560,
      },
    ]);
  });

  it("follows whatever accounts a property maps its taxes to", () => {
    const mapped: TaxDefinition[] = [
      {
        code: "VAT14",
        nameAr: "ضريبة مبيعات",
        rate: 14,
        scope: "sales",
        accountCode: "2100",
      },
      {
        code: "VAT14-IN",
        nameAr: "ضريبة مشتريات",
        rate: 14,
        scope: "purchase",
        accountCode: "1085",
      },
    ];
    const result = vatReturnFrom(
      mapped,
      [
        { code: "2100", debit: 0, credit: 700 },
        { code: "1085", debit: 200, credit: 0 },
        // an unrelated account must not leak into the return
        { code: "2020", debit: 0, credit: 9999 },
      ],
      "2027-01",
    );
    expect(result).toMatchObject({ outputVat: 700, inputVat: 200, net: 500 });
  });

  it("is reclaimable when input VAT is the larger figure", () => {
    const reclaim = vatReturnFrom(
      vat,
      [{ code: "1070", debit: 300, credit: 0 }],
      "",
    );
    expect(reclaim).toMatchObject({ period: "all", net: -300, due: false });
  });

  it("returns zeros and names no tax when the property has none", () => {
    const empty = vatReturnFrom([], [], "2027-02");
    expect(empty).toMatchObject({
      outputVat: 0,
      inputVat: 0,
      net: 0,
      due: false,
      taxes: [],
    });
  });
});
