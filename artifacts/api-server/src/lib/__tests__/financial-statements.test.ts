import { describe, expect, it } from "vitest";
import {
  ageBand,
  ageDebts,
  balanceSheetFrom,
  type Debt,
} from "../financial-statements.js";

const account = (
  code: string,
  accountType: string,
  debit: number,
  credit: number,
) => ({
  accountId: Number(code),
  code,
  nameAr: code,
  nameEn: code,
  accountType,
  debit,
  credit,
});

describe("balance sheet", () => {
  it("counts profit not closed yet with the owners", () => {
    const sheet = balanceSheetFrom([
      account("1010", "asset", 1000, 250),
      account("2010", "liability", 0, 300),
      account("3010", "equity", 0, 400),
      account("4010", "revenue", 0, 200),
      account("5010", "expense", 150, 0),
      account("1020", "asset", 80, 80),
    ]);
    expect(sheet.earnings).toBe(50);
    expect(sheet.totals).toEqual({
      assets: 750,
      liabilities: 300,
      equity: 450,
      balanced: true,
    });
    expect(sheet.assets.map((row) => row.code)).toEqual(["1010"]);
  });

  it("says so when the two sides differ", () => {
    const { totals } = balanceSheetFrom([account("1010", "asset", 5, 0)]);
    expect(totals.balanced).toBe(false);
  });
});

describe("aged debts", () => {
  it.each([
    ["2026-12-24", "notDue"],
    ["2026-12-23", "d30"],
    ["2026-11-24", "d30"],
    ["2026-11-23", "d60"],
    ["2026-10-24", "d90"],
    ["2026-09-24", "older"],
  ])("a bill due %s is %s on the 24th of December", (due, band) => {
    expect(ageBand(due, "2026-12-24")).toBe(band);
  });

  it("adds up a supplier per currency, oldest debt first", () => {
    const debt = (partyKey: string, extra: Partial<Debt>): Debt => ({
      id: 1,
      partyKey,
      name: partyKey,
      nameAr: "",
      document: "x",
      date: "2026-12-01",
      dueDate: "2026-12-30",
      currency: "EGP",
      amount: 10,
      ...extra,
    });
    const aged = ageDebts(
      [
        debt("a", { amount: 100 }),
        debt("a", { amount: 0.1, dueDate: "2026-12-20" }),
        debt("a", { amount: 7, currency: "USD" }),
        debt("b", { amount: 5, dueDate: "2026-01-01" }),
        debt("c", { amount: 0 }),
      ],
      "2026-12-24",
    );
    expect(aged.parties.map((p) => [p.name, p.currency, p.total])).toEqual([
      ["b", "EGP", 5],
      ["a", "EGP", 100.1],
      ["a", "USD", 7],
    ]);
    expect(aged.totals[0]).toMatchObject({
      currency: "EGP",
      notDue: 100,
      d30: 0.1,
      older: 5,
      total: 105.1,
    });
  });
});
