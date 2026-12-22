import { describe, it, expect } from "vitest";
import {
  canCloseFolio,
  folioBalance,
  runningBalance,
  signedAmount,
  summarizePostings,
  validatePostingInput,
} from "../folio.js";

/**
 * The folio ledger is append-only and the balance is always computed, so these
 * rules are what make the end-of-day reconciliation trustworthy.
 */

const postings = [
  { kind: "charge", amount: 200 },
  { kind: "charge", amount: 28 }, // tax
  { kind: "payment", amount: -100 },
];

describe("signed amounts", () => {
  it("charges and adjustments are positive, payments negative", () => {
    expect(signedAmount("charge", 250)).toBe(250);
    expect(signedAmount("payment", 250)).toBe(-250);
    expect(signedAmount("adjustment", 50)).toBe(50);
  });

  it("an amount below zero is a refund or a discount", () => {
    expect(signedAmount("payment", -250)).toBe(250);
    expect(signedAmount("adjustment", -50)).toBe(-50);
    const refunded = summarizePostings([
      ...postings,
      { kind: "payment", amount: 30 },
    ]);
    expect(refunded.payments).toBe(70);
    expect(refunded.balance).toBe(158);
  });
});

describe("balance", () => {
  it("sums live postings only", () => {
    expect(folioBalance(postings)).toBe(128);
  });

  it("ignores a voided posting without deleting it", () => {
    const withVoid = [
      ...postings,
      { kind: "charge", amount: 500, voidedAt: new Date() },
    ];
    expect(folioBalance(withVoid)).toBe(128);
    expect(withVoid).toHaveLength(4);
  });

  it("summarises charges, payments and adjustments separately", () => {
    const summary = summarizePostings([
      ...postings,
      { kind: "adjustment", amount: -8 },
    ]);
    expect(summary.charges).toBe(228);
    expect(summary.payments).toBe(100);
    expect(summary.adjustments).toBe(-8);
    expect(summary.balance).toBe(120);
    expect(summary.postings).toBe(4);
  });

  it("keeps a running balance per row", () => {
    expect(runningBalance(postings).map((p) => p.runningBalance)).toEqual([
      200, 228, 128,
    ]);
  });

  it("only closes a folio at zero", () => {
    expect(canCloseFolio(postings)).toBe(false);
    expect(
      canCloseFolio([...postings, { kind: "payment", amount: -128 }]),
    ).toBe(true);
    expect(canCloseFolio([])).toBe(true);
  });
});

describe("validatePostingInput", () => {
  it("computes amount from quantity and unit amount", () => {
    const out = validatePostingInput({
      kind: "charge",
      quantity: 3,
      unitAmount: 45.5,
    });
    expect(out).toMatchObject({ ok: true, amount: 136.5, quantity: 3 });
  });

  it("refuses a zero or missing amount", () => {
    expect(validatePostingInput({ kind: "charge" }).ok).toBe(false);
    expect(validatePostingInput({ kind: "charge", amount: 0 }).ok).toBe(false);
    expect(
      validatePostingInput({ kind: "charge", quantity: 0, unitAmount: 10 }).ok,
    ).toBe(false);
  });

  it("requires a method on a payment", () => {
    expect(validatePostingInput({ kind: "payment", amount: 100 }).ok).toBe(
      false,
    );
    expect(
      validatePostingInput({ kind: "payment", amount: 100, method: "cash" }).ok,
    ).toBe(true);
  });

  it("takes a discount and a refund, but never a charge below zero", () => {
    expect(
      validatePostingInput({ kind: "adjustment", amount: -50 }),
    ).toMatchObject({ ok: true, amount: -50 });
    expect(
      validatePostingInput({ kind: "payment", amount: -50, method: "cash" }),
    ).toMatchObject({ ok: true, amount: -50 });
    expect(validatePostingInput({ kind: "charge", amount: -50 }).ok).toBe(
      false,
    );
  });

  it("rejects an unknown kind", () => {
    expect(validatePostingInput({ kind: "refund", amount: 10 }).ok).toBe(false);
  });
});
