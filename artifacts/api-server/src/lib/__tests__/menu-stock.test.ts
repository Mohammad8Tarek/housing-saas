import { describe, expect, it } from "vitest";
import { dueMove } from "../menu-stock.js";

describe("what a sale takes from the store", () => {
  it("waits until the grams add up to something the store can count", () => {
    expect(dueMove(0.007, 0, 5)).toBe(0);
    expect(dueMove(0.014, 0, 5)).toBe(0.01);
    expect(dueMove(0.021, 0.01, 5)).toBe(0.01);
  });

  it("takes in the end exactly what was used", () => {
    let used = 0;
    let taken = 0;
    for (let sale = 0; sale < 1000; sale++) {
      used += 0.007;
      taken += dueMove(used, taken, 50);
    }
    expect(taken).toBeCloseTo(7, 6);
  });

  it("never takes more than the shelf holds, and catches up later", () => {
    expect(dueMove(3, 0, 1.25)).toBe(1.25);
    expect(dueMove(3, 1.25, 0)).toBe(0);
    expect(dueMove(3, 1.25, 10)).toBe(1.75);
    expect(dueMove(3, 0, -2)).toBe(0);
  });

  it("gives back what a voided check had taken, whatever is on the shelf", () => {
    expect(dueMove(0, 0.5, 0)).toBe(-0.5);
    // it never got the other 0.25, so it cannot give it back
    expect(dueMove(1, 1.25, 0)).toBe(-0.25);
  });
});
