import { describe, expect, it } from "vitest";

import { folioPostingEntry, folioVoidEntry } from "../ledger-postings.js";

/**
 * The front desk took money for months without telling the ledger. These pin
 * the shape of what it now tells it: which side each line lands on, and that a
 * void reverses rather than erases.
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

  it("posts nothing when there is no money on the line", () => {
    expect(folioPostingEntry({ ...night, amount: "0" })).toBeNull();
    expect(folioPostingEntry({ ...night, amount: "" })).toBeNull();
  });
});

describe("folioVoidEntry", () => {
  it("swaps the sides and says it is a void", () => {
    const original = folioPostingEntry(night)!;
    const voided = folioVoidEntry(night)!;
    expect(voided.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual(
      [
        ["1030", undefined, 450],
        ["4010", 450, undefined],
      ],
    );
    expect(voided.descriptionAr).toContain("إلغاء");
    expect(voided.sourceType).toBe(original.sourceType);
    expect(voided.sourceId).toBe(original.sourceId);
  });

  it("voids a payment by taking the money back out of the drawer", () => {
    const payment = {
      ...night,
      kind: "payment",
      source: "payment",
      amount: "-450.00",
      method: "cash",
    };
    // the cash line keeps its place and loses its debit: Dr 1030 / Cr 1010
    expect(
      folioVoidEntry(payment)!.lines.map((l) => [
        l.accountCode,
        l.debit,
        l.credit,
      ]),
    ).toEqual([
      ["1010", undefined, 450],
      ["1030", 450, undefined],
    ]);
  });

  it("has nothing to void when the posting carried no money", () => {
    expect(folioVoidEntry({ ...night, amount: "0" })).toBeNull();
  });
});
