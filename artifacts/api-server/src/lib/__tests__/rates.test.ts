import { describe, it, expect } from "vitest";
import {
  addDays,
  computeStayRate,
  isValidDate,
  nightsBetween,
  monthlyRentDates,
  nightlyBaseAmount,
  seasonFor,
} from "../rates.js";

/**
 * The rate engine is the money decision of a stay, so it is pure and pinned
 * here: nights, room-type overrides, season multipliers, tax, and the pricing
 * modes that divide a weekly or monthly rate into nights.
 */

const plan = {
  code: "BAR",
  pricingMode: "nightly" as const,
  baseAmount: 200,
  taxPercent: 14,
};

describe("date arithmetic", () => {
  it("counts nights as a half-open interval", () => {
    expect(nightsBetween("2026-12-01", "2026-12-04")).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
    ]);
  });

  it("refuses an empty or inverted stay", () => {
    expect(() => nightsBetween("2026-12-01", "2026-12-01")).toThrow();
    expect(() => nightsBetween("2026-12-04", "2026-12-01")).toThrow();
  });

  it("crosses a month and a year boundary", () => {
    expect(nightsBetween("2026-12-30", "2027-01-02")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("only accepts real YYYY-MM-DD dates", () => {
    expect(isValidDate("2026-02-29")).toBe(false);
    expect(isValidDate("2026-02-28")).toBe(true);
    expect(isValidDate("01/02/2026")).toBe(false);
  });
});

describe("computeStayRate", () => {
  it("prices every night at the base rate and taxes the subtotal", () => {
    const rate = computeStayRate({
      plan,
      checkIn: "2026-12-01",
      checkOut: "2026-12-04",
    });
    expect(rate.nights).toBe(3);
    expect(rate.lines.map((l) => l.amount)).toEqual([200, 200, 200]);
    expect(rate.subtotal).toBe(600);
    expect(rate.tax).toBe(84);
    expect(rate.total).toBe(684);
  });

  it("prefers the room-type price over the plan base", () => {
    const rate = computeStayRate({
      plan,
      prices: [{ roomType: "Suite", amount: 450 }],
      checkIn: "2026-12-01",
      checkOut: "2026-12-03",
      roomType: "suite",
    });
    expect(rate.lines.every((l) => l.source === "room_type")).toBe(true);
    expect(rate.subtotal).toBe(900);
  });

  it("falls back to the base rate for an unknown room type", () => {
    const rate = computeStayRate({
      plan,
      prices: [{ roomType: "Suite", amount: 450 }],
      checkIn: "2026-12-01",
      checkOut: "2026-12-02",
      roomType: "Twin",
    });
    expect(rate.subtotal).toBe(200);
    expect(rate.lines[0].source).toBe("base");
  });

  it("applies a season multiplier only to the nights inside the season", () => {
    const rate = computeStayRate({
      plan,
      seasons: [
        {
          name: "High",
          startDate: "2026-12-02",
          endDate: "2026-12-03",
          multiplier: 1.5,
        },
      ],
      checkIn: "2026-12-01",
      checkOut: "2026-12-04",
    });
    expect(rate.lines.map((l) => l.amount)).toEqual([200, 300, 300]);
    expect(rate.lines.map((l) => l.seasonName)).toEqual([null, "High", "High"]);
    expect(rate.subtotal).toBe(800);
  });

  it("divides a weekly or monthly rate into a nightly amount", () => {
    expect(
      nightlyBaseAmount({ ...plan, pricingMode: "weekly", baseAmount: 700 }),
    ).toBe(100);
    expect(
      nightlyBaseAmount({ ...plan, pricingMode: "monthly", baseAmount: 3000 }),
    ).toBe(100);
    expect(nightlyBaseAmount(plan)).toBe(200);
  });

  it("honours a negotiated nightly override on the stay", () => {
    const rate = computeStayRate({
      plan,
      prices: [{ roomType: "Suite", amount: 450 }],
      checkIn: "2026-12-01",
      checkOut: "2026-12-02",
      roomType: "Suite",
      overrideNightly: 175,
    });
    expect(rate.subtotal).toBe(175);
  });

  it("rounds to two decimals, never leaving float dust", () => {
    const rate = computeStayRate({
      plan: { ...plan, baseAmount: 199.99, taxPercent: 14 },
      checkIn: "2026-12-01",
      checkOut: "2026-12-04",
    });
    expect(rate.subtotal).toBe(599.97);
    expect(rate.tax).toBe(84);
    expect(rate.total).toBe(683.97);
  });

  it("matches the first season when two overlap", () => {
    const seasons = [
      {
        name: "A",
        startDate: "2026-12-01",
        endDate: "2026-12-05",
        multiplier: 2,
      },
      {
        name: "B",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        multiplier: 3,
      },
    ];
    expect(seasonFor("2026-12-02", seasons)?.name).toBe("A");
  });
});

describe("monthlyRentDates", () => {
  it("charges one rent on each anniversary of the check-in", () => {
    expect(monthlyRentDates("2026-12-28", "2027-02-28", "2027-12-31")).toEqual([
      "2026-12-28",
      "2027-01-28",
      "2027-02-28",
    ]);
  });

  it("clamps to the month end without drifting", () => {
    expect(monthlyRentDates("2026-01-31", "2026-04-30", "2026-12-31")).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
  });

  it("stops at the departure when it is earlier", () => {
    expect(monthlyRentDates("2026-12-28", "2027-06-01", "2027-01-15")).toEqual([
      "2026-12-28",
    ]);
  });
});
