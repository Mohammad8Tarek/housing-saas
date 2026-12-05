import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The gate routes need a database to run, so this guards the source: neither
// the pass nor the verify handler may walk every property looking for a
// resident, and both must check the operator's property first.
const src = readFileSync(
  fileURLToPath(new URL("../gate.ts", import.meta.url)),
  "utf8",
);

describe("gate pass and verify stay inside the operator's property", () => {
  it("has no all-properties fallback", () => {
    expect(src).not.toMatch(/FROM public\.properties WHERE is_active/);
  });
  it("checks property access in both handlers", () => {
    const uses = src.match(/userCanAccessProperty\(/g) ?? [];
    expect(uses.length).toBeGreaterThanOrEqual(2);
  });
  it("writes device punches to the table the log screen reads", () => {
    expect(src).toMatch(/db\.insert\(gateLogsTable\)\.values\(logRow\)/);
  });
});
