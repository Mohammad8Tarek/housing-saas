import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * Stock value on hand must follow stock quantity on hand.
 *
 * A movement stores its worth as a positive number and its direction in the
 * sign of the quantity: receiving 10 pillows at 60.00 is +10 / 600.00, issuing
 * 2 of them is -2 / 120.00. Summing the stored value directly therefore adds
 * an issue to the store's value instead of taking it out - the store read 8 on
 * hand worth 720.00 when the true figure was 480.00, and it could only grow.
 *
 * The suite runs without a database, so the guarantee is pinned at the two
 * places the mistake can live: the aggregate expression itself, and the
 * inventory routes that build their figures from it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const inventoryDir = resolve(here, "../../routes/inventory");
const read = (file: string) =>
  readFileSync(resolve(inventoryDir, file), "utf-8");

/** The rule the SQL fragment encodes, applied to rows the way the database would. */
const stockValueOf = (moves: { quantity: number; value: number }[]): number =>
  moves.reduce(
    (total, move) => total + (move.quantity < 0 ? -move.value : move.value),
    0,
  );

describe("stock value is signed by the direction of the movement", () => {
  it("takes an issue out of the value instead of adding it", () => {
    const moves = [
      { quantity: 10, value: 600 },
      { quantity: -2, value: 120 },
    ];

    expect(stockValueOf(moves)).toBe(480);
  });

  it("adds a return and a transfer in, and takes a transfer out", () => {
    const moves = [
      { quantity: 10, value: 600 },
      { quantity: -2, value: 120 },
      { quantity: 3, value: 180 }, // return to store
      { quantity: -4, value: 240 }, // transfer out
      { quantity: 4, value: 240 }, // transfer in
    ];

    expect(stockValueOf(moves)).toBe(660);
  });

  it("follows the sign of an adjustment, which may be either way", () => {
    expect(
      stockValueOf([
        { quantity: 10, value: 600 },
        { quantity: -3, value: 180 }, // count found less than the system believed
      ]),
    ).toBe(420);
  });
});

describe("the inventory routes sum the signed value, never the raw one", () => {
  it("defines one signed aggregate in the module's shared helpers", () => {
    const shared = read("shared.ts");

    expect(shared).toContain("case when");
    expect(shared).toContain("stockMovesTable.quantity");
    expect(shared).toContain("stockValueAggregate");
  });

  it("uses that aggregate everywhere a stock figure is summed", () => {
    for (const file of ["moves.ts", "index.ts"]) {
      const source = read(file);

      expect(source, `${file} should use stockValueAggregate`).toContain(
        "stockValueAggregate",
      );

      // A raw sum is only honest where the query already filters to one
      // direction - the 30-day receipts figure does exactly that. Anything
      // else must go through the signed aggregate.
      const rawSums = [
        ...source.matchAll(
          /sum\(\$\{stockMovesTable\.value\}\)([\s\S]{0,120})/g,
        ),
      ];
      for (const match of rawSums) {
        expect(
          match[1],
          `${file} must not sum the unsigned value column outside a one-direction filter`,
        ).toContain("= 'receipt'");
      }
    }
  });
});
