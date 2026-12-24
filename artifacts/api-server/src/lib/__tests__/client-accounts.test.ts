import { describe, expect, it } from "vitest";
import { openCharges } from "../client-accounts.js";

const line = (amount: string, dueDate: string) => ({ amount, dueDate });
const left = (lines: ReturnType<typeof line>[]) => {
  const { open, credit } = openCharges(lines);
  return [open.map((row) => [row.dueDate, row.left]), credit];
};

describe("which charges a company still owes", () => {
  it("clears the oldest due first, whatever order they came in", () => {
    expect(
      left([
        line("100.10", "2026-03-01"),
        line("50.00", "2026-01-01"),
        line("-60.05", "2026-02-01"),
      ]),
    ).toEqual([[["2026-03-01", 90.05]], 0]);
  });

  it("keeps what was paid beyond every charge as a credit", () => {
    expect(
      left([line("-80.00", "2026-01-01"), line("30.00", "2026-02-01")]),
    ).toEqual([[], 50]);
  });

  it("counts an opening credit as money paid", () => {
    expect(left([line("-20.00", "2026-01-01")])).toEqual([[], 20]);
  });
});
