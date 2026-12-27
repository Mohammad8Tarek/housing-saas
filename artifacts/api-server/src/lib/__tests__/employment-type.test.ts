import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { employmentTypeFrom } from "../employment-type.js";

describe("employmentTypeFrom", () => {
  it.each([
    ["EXTERNAL", "THIRD_PARTY"],
    ["external", "THIRD_PARTY"],
    ["خارجي", "THIRD_PARTY"],
    ["طرف ثالث (عمالة خارجية)", "THIRD_PARTY"],
    ["مقاول", "THIRD_PARTY"],
    ["Third Party", "THIRD_PARTY"],
    ["contractor", "CONTRACTOR"],
    ["INTERNAL", "INTERNAL"],
    ["ساكن داخلي", "INTERNAL"],
    ["", "INTERNAL"],
    [undefined, "INTERNAL"],
    ["CASUAL", "INTERNAL"],
  ])("stores %s as %s", (from, to) => {
    expect(employmentTypeFrom(from)).toBe(to);
  });

  it("only gives values the database rule lists", () => {
    const sql = fs.readFileSync(
      path.resolve(
        __dirname,
        "../../../../../lib/db/src/migrations/20260904_complete_schema_and_constraints.sql",
      ),
      "utf-8",
    );
    const rule = sql.match(
      /chk_profiles_employment_type\s+CHECK \(employment_type IN \(([^)]*)\)/,
    );
    const allowed = rule![1].match(/\w+/g)!;
    for (const value of [...allowed, "EXTERNAL", "", "x"])
      expect(allowed).toContain(employmentTypeFrom(value));
  });
});
