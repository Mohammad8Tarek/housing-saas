import { describe, expect, it } from "vitest";

import { folioPostingEntry } from "../ledger-postings.js";

/**
 * The front desk took money for months without telling the ledger. These pin
 * the shape of what it now tells it: which side each line lands on.
 */

const night = {
  id: 41,
  folioId: 7,
  businessDate: "2026-12-15",
  kind: "charge",
  source: "rate",
  amount: "450.00",
  method: null,
  description: "Room 204 - 15 Dec",
};

describe("folioPostingEntry", () => {
  it("puts a room night in the guest's debt and credits room revenue", () => {
    const entry = folioPostingEntry(night);
    expect(entry).not.toBeNull();
    expect(entry!.entryDate).toBe("2026-12-15");
    expect(entry!.sourceType).toBe("front_office");
    expect(entry!.sourceId).toBe(41);
    expect(entry!.lines).toEqual([
      {
        accountCode: "1030",
        debit: 450,
        credit: undefined,
        description: "Room 204 - 15 Dec",
      },
      {
        accountCode: "4010",
        credit: 450,
        debit: undefined,
        description: "Room 204 - 15 Dec",
      },
    ]);
  });

  it("sends the tax line to VAT payable, not to revenue", () => {
    const entry = folioPostingEntry({
      ...night,
      id: 42,
      source: "tax",
      amount: "63.00",
    });
    expect(entry!.lines.map((l) => l.accountCode)).toEqual(["1030", "2020"]);
  });

  it("takes a hand-typed charge to other revenue, not room revenue", () => {
    const entry = folioPostingEntry({ ...night, source: "manual" });
    expect(entry!.lines.map((l) => l.accountCode)).toEqual(["1030", "4050"]);
  });

  it("clears the guest's debt into the drawer when the payment is cash", () => {
    const entry = folioPostingEntry({
      ...night,
      id: 43,
      kind: "payment",
      source: "payment",
      amount: "-450.00",
      method: "cash",
      description: "Cash payment",
    });
    expect(entry!.lines.map((l) => l.accountCode)).toEqual(["1010", "1030"]);
    // both sides carry the absolute value: the sign chose the side, not the size
    expect(entry!.lines.every((l) => Number(l.debit ?? l.credit) === 450)).toBe(
      true,
    );
  });

  it("sends a card payment to the bank account", () => {
    const entry = folioPostingEntry({
      ...night,
      kind: "payment",
      source: "payment",
      amount: "-450.00",
      method: "card",
    });
    expect(entry!.lines.map((l) => l.accountCode)).toEqual(["1020", "1030"]);
  });

  it("reverses the pair for a negative adjustment, so a discount credits the guest", () => {
    const entry = folioPostingEntry({
      ...night,
      kind: "adjustment",
      source: "adjustment",
      amount: "-50.00",
    });
    expect(entry!.lines.map((l) => l.accountCode)).toEqual(["4050", "1030"]);
  });

  it("takes a discount on the room off room revenue", () => {
    const entry = folioPostingEntry({
      ...night,
      kind: "adjustment",
      source: "adjustment",
      code: "ROOM",
      amount: "-50.00",
    });
    expect(entry!.lines.map((l) => l.accountCode)).toEqual(["4010", "1030"]);
  });

  it("gives a refund back out of the drawer", () => {
    const entry = folioPostingEntry({
      ...night,
      kind: "payment",
      source: "payment",
      amount: "100.00",
      method: "cash",
    });
    expect(entry!.lines.map((l) => l.accountCode)).toEqual(["1030", "1010"]);
  });

  it("leaves a restaurant check to its own entry", () => {
    expect(folioPostingEntry({ ...night, source: "restaurant" })).toBeNull();
  });

  it("says which currency the line is in", () => {
    expect(folioPostingEntry({ ...night, currency: "USD" })!.currency).toBe(
      "USD",
    );
  });

  it("posts nothing when there is no money on the line", () => {
    expect(folioPostingEntry({ ...night, amount: "0" })).toBeNull();
    expect(folioPostingEntry({ ...night, amount: "" })).toBeNull();
  });
});
