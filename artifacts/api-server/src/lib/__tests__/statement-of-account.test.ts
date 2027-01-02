/**
 * The statement and the ageing, pinned.
 *
 * A partner statement is only worth printing if its running balance ends where
 * the ledger says the partner stands, and ageing is only worth acting on if a
 * line lands in the bucket its age earns. Both are arithmetic, so both are
 * tested as arithmetic.
 */
import { describe, expect, it } from "vitest";
import { ageingOf, statementFrom } from "../statement-of-account.js";

describe("a partner statement", () => {
  it("carries the balance down each line and closes where the ledger does", () => {
    const statement = statementFrom([
      {
        entryDate: "2027-01-05",
        entryNo: "JE-2",
        description: "Invoice INV-1",
        debit: 0,
        credit: 1000,
      },
      {
        entryDate: "2027-01-01",
        entryNo: "JE-1",
        description: "Invoice INV-0",
        debit: 1500,
        credit: 0,
      },
      {
        entryDate: "2027-01-10",
        entryNo: "JE-3",
        description: "Payment",
        debit: 500,
        credit: 0,
      },
    ]);
    // sorted by date, not by the order they were handed over
    expect(statement.lines.map((l) => l.entryNo)).toEqual([
      "JE-1",
      "JE-2",
      "JE-3",
    ]);
    expect(statement.lines.map((l) => l.balance)).toEqual([1500, 500, 1000]);
    expect(statement.closing).toBe(1000);
    expect(statement.totalDebit).toBe(2000);
    expect(statement.totalCredit).toBe(1000);
  });

  it("starts from the opening balance when one is given", () => {
    const statement = statementFrom(
      [
        {
          entryDate: "2027-02-01",
          description: "Payment",
          debit: 0,
          credit: 250,
        },
      ],
      1000,
    );
    expect(statement.opening).toBe(1000);
    expect(statement.closing).toBe(750);
    expect(statement.lines[0].balance).toBe(750);
  });

  it("is empty and zero when the partner has no lines", () => {
    const statement = statementFrom([]);
    expect(statement).toMatchObject({
      opening: 0,
      closing: 0,
      totalDebit: 0,
      totalCredit: 0,
      lines: [],
    });
  });
});

describe("ageing what a partner owes", () => {
  const asOf = "2027-03-31";

  it("puts each invoice in the bucket its age earns", () => {
    const buckets = ageingOf(
      [
        { dueDate: "2027-04-15", outstanding: 100 }, // not due yet
        { dueDate: "2027-03-31", outstanding: 200 }, // due today
        { dueDate: "2027-03-10", outstanding: 300 }, // 21 days late
        { dueDate: "2027-02-15", outstanding: 400 }, // 44 days late
        { dueDate: "2027-01-15", outstanding: 500 }, // 75 days late
        { dueDate: "2026-12-01", outstanding: 600 }, // 120 days late
      ],
      asOf,
    );
    expect(buckets).toEqual({
      current: 300, // 100 + the one due today
      days1to30: 300,
      days31to60: 400,
      days61to90: 500,
      over90: 600,
      total: 2100,
    });
  });

  it("ignores anything already paid off", () => {
    const buckets = ageingOf(
      [
        { dueDate: "2026-01-01", outstanding: 0 },
        { dueDate: "2026-01-01", outstanding: -50 },
        { dueDate: "2026-01-01", outstanding: 120 },
      ],
      asOf,
    );
    expect(buckets.total).toBe(120);
    expect(buckets.over90).toBe(120);
  });

  it("treats an invoice with no due date as due when it was raised", () => {
    const buckets = ageingOf([{ dueDate: "", outstanding: 700 }], asOf, {
      fallbackDueDate: () => "2026-12-15",
    });
    expect(buckets.over90).toBe(700);
  });

  it("returns zeroes when nothing is owed", () => {
    expect(ageingOf([], asOf)).toEqual({
      current: 0,
      days1to30: 0,
      days31to60: 0,
      days61to90: 0,
      over90: 0,
      total: 0,
    });
  });
});
