import { describe, expect, it } from "vitest";
import { intoBooks } from "../exchange.js";

const pay = (amount: number, open: { amount: number; worth: number }) =>
  intoBooks(
    [
      { accountCode: "1010", amount },
      { accountCode: "1030", amount: -amount },
    ],
    52,
    { accountCode: "1030", open, byMoney: true },
  );

describe("a foreign amount in the books", () => {
  it("is worth the day's rate", () => {
    expect(
      intoBooks(
        [
          { accountCode: "1030", amount: 114 },
          { accountCode: "4010", amount: -114 },
        ],
        50,
      ),
    ).toEqual({ worths: [5700, -5700], exchange: 0 });
  });

  it("keeps an entry balanced when its parts round apart", () => {
    const { worths, exchange } = intoBooks(
      [
        { accountCode: "5010", amount: 0.33 },
        { accountCode: "5030", amount: 0.33 },
        { accountCode: "2010", amount: -0.66 },
      ],
      50.255,
    );
    expect(exchange).toBe(0);
    expect(worths.reduce((sum, worth) => sum + worth * 100, 0)).toBeCloseTo(0);
  });

  it("clears a debt at what it came in for, and names the difference", () => {
    // owed 100 at 50, paid at 52: two pounds a dollar better
    expect(pay(100, { amount: 100, worth: 5000 })).toEqual({
      worths: [5200, -5000],
      exchange: -200,
    });
    // half of it, and then more than is left
    expect(pay(50, { amount: 100, worth: 5000 }).worths).toEqual([2600, -2500]);
    expect(pay(60, { amount: 50, worth: 2500 }).worths).toEqual([3120, -3020]);
  });

  it("takes a discount off at the rate the charge was made at", () => {
    expect(
      intoBooks(
        [
          { accountCode: "4010", amount: 10 },
          { accountCode: "1030", amount: -10 },
        ],
        52,
        {
          accountCode: "1030",
          open: { amount: 100, worth: 5000 },
          byMoney: false,
        },
      ),
    ).toEqual({ worths: [500, -500], exchange: 0 });
  });

  it("counts the money in the drawer as it was handed over", () => {
    expect(
      intoBooks(
        [
          { accountCode: "1010", amount: 114.02, worth: 5701 },
          { accountCode: "1030", amount: -114.02 },
        ],
        50,
      ),
    ).toEqual({ worths: [5701, -5701], exchange: 0 });
  });
});
