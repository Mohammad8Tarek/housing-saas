/**
 * Some status columns are stored in upper case, and a query that compares them
 * to a lower-case literal does not fail - it quietly matches nothing. That is
 * how the residents room link, the ticket assignee list and a dashboard figure
 * each went missing while every screen still looked fine.
 *
 * The database decides: whatever default a column declares in lib/db is the
 * casing the rest of the code has to speak. This test reads those defaults and
 * fails when a server query asks for a different case.
 *
 * It covers the server, where a wrong comparison returns empty data. The web
 * app is checked by hand for now, because a row's status casing depends on the
 * table it came from and the browser code does not carry that type.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SCHEMA = new URL("../../../../../lib/db/src/schema", import.meta.url)
  .pathname;
const SERVER = new URL("../..", import.meta.url).pathname;

/** table variable in the code -> column -> the default it declares */
function upperCaseColumns(): Map<string, Set<string>> {
  const upper = new Map<string, Set<string>>();
  for (const file of readdirSync(SCHEMA)) {
    if (!file.endsWith(".ts")) continue;
    const text = readFileSync(join(SCHEMA, file), "utf8");
    for (const table of text.matchAll(/export const (\w+)\s*=\s*pgTable\(/g)) {
      const start = table.index ?? 0;
      const next = text.indexOf("export const", start + 1);
      const block = text.slice(start, next === -1 ? undefined : next);
      for (const column of block.matchAll(
        /(\w+):\s*(?:text|varchar)\(\s*"[a-z_]+"[^)]*\)[^,;]*?\.default\(\s*"([^"]+)"\s*\)/g,
      )) {
        const [, name, value] = column;
        if (value !== value.toUpperCase()) continue;
        if (!/[A-Z]/.test(value)) continue;
        const set = upper.get(table[1]) ?? new Set<string>();
        set.add(name);
        upper.set(table[1], set);
      }
    }
  }
  return upper;
}

function serverSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === "__tests__" ? [] : serverSources(path);
    return /\.ts$/.test(entry.name) ? [path] : [];
  });
}

const upper = upperCaseColumns();

describe("status casing", () => {
  it("reads the upper-case columns it guards", () => {
    expect([...upper.keys()].sort()).toEqual(
      expect.arrayContaining(["assignmentsTable", "profilesTable"]),
    );
  });

  it("compares every upper-case status column in its own case", () => {
    const wrong: string[] = [];
    for (const file of serverSources(SERVER)) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, index) => {
        // statusEq() compares case-insensitively on purpose.
        if (line.includes("statusEq(")) return;
        for (const match of line.matchAll(/(\w+)\.(\w+)\s*,\s*"([^"]*)"/g)) {
          const [, table, column, value] = match;
          if (!upper.get(table)?.has(column)) continue;
          if (!value || value === value.toUpperCase()) continue;
          wrong.push(
            `${file.replace(SERVER, "")}:${index + 1} ${table}.${column} = "${value}"`,
          );
        }
      });
    }
    expect(wrong).toEqual([]);
  });
});
