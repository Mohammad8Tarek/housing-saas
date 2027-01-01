/**
 * The browser half of the status-casing guard.
 *
 * A status compared in the wrong case is not an error, it is just false: the
 * assignee list came out empty and the ticket showed no resident because the
 * rows said ACTIVE and the code asked for "active". Nothing threw, so nothing
 * was noticed until someone looked at the screen.
 *
 * This scans the admin app for comparisons against a lower-case literal on the
 * lists whose rows the database stores in upper case - the profile and stay
 * tables. Anything like that goes through sameStatus() instead, which ignores
 * the case. A line that really does compare a lower-case status (properties,
 * inventory, suppliers, memberships and the family-visit requests all store
 * lower case) carries the marker below and is skipped.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = new URL("../..", import.meta.url).pathname;

/** Rows from these lists carry an upper-case status in the database. */
const UPPER_CASE_LISTS = [
  "profiles",
  "employees",
  "residents",
  "assignments",
  "reservations",
  "hostings",
];

/** Opt out on a line that compares a genuinely lower-case status. */
const ALLOW = "status-casing: allow";

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === "__tests__" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const list = UPPER_CASE_LISTS.join("|");

/** `profile.status === "active"` and the callback form `profiles.filter((p) => p.status === "active")`. */
const patterns = [
  new RegExp(`\\b(?:${list})\\b[^\\n]*?\\.status\\s*[!=]==\\s*"([^"]*)"`, "g"),
  new RegExp(
    `\\b(?:${list})\\b[^\\n]*?\\((?:\\w+)[^)]*?\\)\\s*=>[^\\n]*?\\.status\\s*[!=]==\\s*"([^"]*)"`,
    "g",
  ),
];

describe("status casing in the admin app", () => {
  it("compares the upper-case statuses through sameStatus()", () => {
    const wrong: string[] = [];
    for (const file of sources(SRC)) {
      if (file.endsWith("status.ts")) continue;
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        if (line.includes(ALLOW) || line.includes("sameStatus(")) return;
        for (const pattern of patterns) {
          pattern.lastIndex = 0;
          for (const match of line.matchAll(pattern)) {
            const value = match[1];
            if (!value || value === value.toUpperCase()) continue;
            wrong.push(
              `${file.replace(SRC, "")}:${index + 1} ${match[0].trim()}`,
            );
          }
        }
      });
    }
    expect(wrong).toEqual([]);
  });
});
