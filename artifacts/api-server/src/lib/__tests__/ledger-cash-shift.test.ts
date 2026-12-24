import { describe, expect, it } from "vitest";
import { cashDifferencePosting } from "../ledger-postings.js";

const shift = {
  id: 3,
  shiftNumber: "SH-2026-0003",
  userName: "mona",
  expectedCash: "275.10",
  date: "2026-12-24",
};
const lines = (countedCash: string) =>
  cashDifferencePosting({ ...shift, countedCash })?.lines.map((line) => [
    line.accountCode,
    line.debit ?? 0,
    line.credit ?? 0,
  ]);

describe("what a drawer was short or over", () => {
  it("moves the till to the count, against its own account", () => {
    expect(lines("265.00")).toEqual([
      ["5100", 10.1, 0],
      ["1010", 0, 10.1],
    ]);
    expect(lines("275.13")).toEqual([
      ["1010", 0.03, 0],
      ["5100", 0, 0.03],
    ]);
  });

  it("posts nothing for a drawer that balances", () => {
    expect(lines("275.10")).toBeUndefined();
  });
});
