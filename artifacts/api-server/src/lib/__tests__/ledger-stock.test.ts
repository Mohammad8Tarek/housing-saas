import { describe, expect, it } from "vitest";
import {
  splitInvoiceNet,
  stockAccounts,
  stockMovePosting,
} from "../ledger-postings.js";

const move = {
  id: 7,
  moveNumber: "SM-2026-0007",
  quantity: "3",
  value: "40.00",
  category: "fnb",
  itemName: "Rice",
  entryDate: "2026-12-24",
};
const sides = (request: ReturnType<typeof stockMovePosting>) =>
  request?.lines.map((line) => [line.accountCode, line.debit, line.credit]);

describe("a stock movement in the books", () => {
  it.each([
    ["receipt", "3", "1040", "2050"],
    ["issue", "-3", "5010", "1040"],
    ["return", "3", "1040", "5010"],
    ["adjustment", "3", "1040", "5090"],
    ["adjustment", "-3", "5090", "1040"],
  ])("%s of %s debits %s and credits %s", (kind, quantity, debit, credit) => {
    expect(sides(stockMovePosting({ ...move, kind, quantity }))).toEqual([
      [debit, "40.00", undefined],
      [credit, undefined, "40.00"],
    ]);
  });

  it("has nothing to say about a transfer or a movement worth nothing", () => {
    expect(stockMovePosting({ ...move, kind: "transfer_in" })).toBeNull();
    expect(
      stockMovePosting({ ...move, kind: "issue", value: "0.00" }),
    ).toBeNull();
  });

  it("puts a category nobody mapped on supplies and general expenses", () => {
    expect(stockAccounts("something new")).toEqual({
      stock: "1050",
      cost: "5070",
    });
  });
});

describe("where the net of an order's invoice goes", () => {
  const lines = [
    { account: "5050", value: 100 },
    { account: "", value: 50 },
  ];
  const total = (parts: Array<{ amount: number }>) =>
    Math.round(parts.reduce((sum, part) => sum + part.amount, 0) * 100) / 100;

  it("follows the order's lines when nothing went into the store", () => {
    expect(
      splitInvoiceNet({
        subtotal: 150,
        uninvoiced: 150,
        stockUninvoiced: 0,
        lines,
      }),
    ).toEqual([
      { accountCode: "5050", amount: 100 },
      { accountCode: "5010", amount: 50 },
    ]);
  });

  it("clears received goods first for their share, to the piastre", () => {
    const parts = splitInvoiceNet({
      subtotal: 100,
      uninvoiced: 300,
      stockUninvoiced: 100,
      lines,
    });
    expect(parts[0]).toEqual({ accountCode: "2050", amount: 33.33 });
    expect(total(parts)).toBe(100);
  });

  it("never clears more than is owed for", () => {
    const parts = splitInvoiceNet({
      subtotal: 120,
      uninvoiced: 100,
      stockUninvoiced: 100,
      lines: [],
    });
    expect(parts).toEqual([
      { accountCode: "2050", amount: 100 },
      { accountCode: "5010", amount: 20 },
    ]);
  });

  it("sends the cost part, and only that, to the account chosen", () => {
    expect(
      splitInvoiceNet({
        subtotal: 250,
        uninvoiced: 250,
        stockUninvoiced: 100,
        lines,
        chosenAccount: "5070",
      }),
    ).toEqual([
      { accountCode: "2050", amount: 100 },
      { accountCode: "5070", amount: 150 },
    ]);
  });
});
