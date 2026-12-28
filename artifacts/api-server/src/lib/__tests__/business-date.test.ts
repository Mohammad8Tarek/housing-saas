import { describe, it, expect } from "vitest";
import {
  collectCloseExceptions,
  dayTotals,
  nextBusinessDate,
  todayIn,
} from "../business-date.js";

/**
 * The night audit: the date rolls forward, exceptions are recorded rather than
 * silently dropped, and the day's totals come from the ledger only.
 */

describe("business date", () => {
  it("advances one day at a time across month and year ends", () => {
    expect(nextBusinessDate("2026-12-06")).toBe("2026-12-07");
    expect(nextBusinessDate("2026-12-31")).toBe("2027-01-01");
    expect(nextBusinessDate("2028-02-28")).toBe("2028-02-29");
  });

  it("refuses a malformed date", () => {
    expect(() => nextBusinessDate("06/12/2026")).toThrow();
  });

  it("reads today in the property's timezone", () => {
    const lateUtc = new Date("2026-12-06T23:30:00Z");
    expect(todayIn("Africa/Cairo", lateUtc)).toBe("2026-12-07");
    expect(todayIn("UTC", lateUtc)).toBe("2026-12-06");
  });
});

describe("close exceptions", () => {
  const base = {
    businessDate: "2026-12-06",
    openFolios: [],
    staysWithoutRate: [],
    unpostedNights: [],
    zeroPostings: [],
  };

  it("reports nothing for a clean day", () => {
    expect(collectCloseExceptions(base)).toEqual([]);
  });

  it("reports an open balance as a warning and a credit as an error", () => {
    const out = collectCloseExceptions({
      ...base,
      openFolios: [
        { id: 1, guestName: "Ahmed", balance: 250 },
        { id: 2, guestName: "Mona", balance: -40 },
      ],
    });
    expect(out.map((e) => e.code)).toEqual([
      "OPEN_BALANCE",
      "NEGATIVE_BALANCE",
    ]);
    expect(out[0].severity).toBe("warning");
    expect(out[1].severity).toBe("error");
    expect(out[0].message).toContain("250.00");
  });

  it("reports a stay with no rate, unposted nights and zero postings", () => {
    const out = collectCloseExceptions({
      ...base,
      staysWithoutRate: [{ id: 3, guestName: "Sara" }],
      unpostedNights: [{ id: 4, guestName: "Omar", nights: 2 }],
      zeroPostings: [{ id: 9, folioId: 4 }],
    });
    expect(out.map((e) => e.code)).toEqual([
      "NO_RATE_PLAN",
      "UNPOSTED_NIGHTS",
      "ZERO_POSTING",
    ]);
    expect(out[1].messageEn).toContain("2 night");
  });

  it("ignores a folio whose balance is exactly zero", () => {
    const out = collectCloseExceptions({
      ...base,
      openFolios: [{ id: 1, guestName: "Ahmed", balance: 0 }],
    });
    expect(out).toEqual([]);
  });
});

describe("day totals", () => {
  it("splits revenue, tax, payments and adjustments, and groups by code and method", () => {
    const totals = dayTotals([
      { kind: "charge", code: "ROOM", amount: 200 },
      { kind: "charge", code: "TAX", amount: 28, source: "tax" },
      { kind: "payment", code: "PAY", amount: -150, method: "cash" },
      { kind: "payment", code: "PAY", amount: -50, method: "card" },
      { kind: "adjustment", code: "ADJ", amount: -10 },
    ]);
    expect(totals.revenue).toBe(200);
    expect(totals.tax).toBe(28);
    expect(totals.payments).toBe(200);
    expect(totals.adjustments).toBe(-10);
    expect(totals.byCode).toMatchObject({ ROOM: 200, TAX: 28, ADJ: -10 });
    expect(totals.byMethod).toMatchObject({ CASH: 150, CARD: 50 });
  });

  it("excludes voided postings from the day", () => {
    const totals = dayTotals([
      { kind: "charge", code: "ROOM", amount: 200 },
      { kind: "charge", code: "ROOM", amount: 999, voidedAt: new Date() },
    ]);
    expect(totals.revenue).toBe(200);
  });
});
