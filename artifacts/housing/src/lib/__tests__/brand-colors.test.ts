import { describe, expect, it } from "vitest";
import { readableForeground } from "../brand-colors";

const WHITE = "0 0% 100%";
const NAVY = "215 51% 11%";

describe("readableForeground", () => {
  it("puts white text on dark brand fills", () => {
    expect(readableForeground("#0E1A2B")).toBe(WHITE);
    expect(readableForeground("#0F2A44")).toBe(WHITE);
    expect(readableForeground("#B91C1C")).toBe(WHITE);
  });

  it("puts navy text on light brand fills such as the default gold", () => {
    expect(readableForeground("#C9A24D")).toBe(NAVY);
    expect(readableForeground("#FACC15")).toBe(NAVY);
  });

  it("ignores values that are not #rrggbb", () => {
    expect(readableForeground("")).toBeNull();
    expect(readableForeground("red")).toBeNull();
  });
});
