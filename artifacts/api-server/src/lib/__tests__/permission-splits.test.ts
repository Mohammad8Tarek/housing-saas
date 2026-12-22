import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/db", () => ({ db: {}, usersTable: {} }));

const { MODULE_ACTIONS, ROLE_DEFAULT_PERMISSIONS } =
  await import("../../middlewares/permissions.js");
const { MOVED_BUTTONS, PERMISSION_SPLITS, permissionSplitUpgradeSql } =
  await import("../permission-splits.js");

const known = new Set(
  Object.entries(MODULE_ACTIONS).flatMap(([module, actions]) =>
    actions.map((action) => `${module}.${action}`),
  ),
);

const SRC = new URL("../..", import.meta.url).pathname;
const WEB = new URL("../../../../housing/src", import.meta.url).pathname;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === "__tests__" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Every "module", "action" pair the code asks about. */
function asked(dir: string): Map<string, string> {
  const found = new Map<string, string>();
  const patterns = [
    /(?:requirePermission|mayHere|denyPermission|hasPermission|\bcan)\(\s*(?:\w+,\s*)?"(\w+)",\s*"(\w+)"/g,
    /module="(\w+)"\s+action="(\w+)"/g,
  ];
  // Both guards that take a list: every ["module", "action"] inside the call.
  const lists =
    /(?:requireAnyPermission\(|anyPermission=\{)([\s\S]*?)(?:\),\n|\}\n|\}>)/g;
  const pair = /\[\s*"(\w+)",\s*"(\w+)",?\s*\]/g;
  for (const file of sources(dir)) {
    if (file.endsWith("permissions.ts")) continue;
    const text = readFileSync(file, "utf8");
    const matches = [
      ...patterns.flatMap((pattern) => [...text.matchAll(pattern)]),
      ...[...text.matchAll(lists)].flatMap(([, list]) => [
        ...list.matchAll(pair),
      ]),
    ];
    for (const [, module, action] of matches)
      if (module in MODULE_ACTIONS)
        found.set(`${module}.${action}`, file.replace(dir, ""));
  }
  return found;
}

describe("one permission per button", () => {
  it("asks only for permissions someone can be given", () => {
    for (const dir of [SRC, WEB])
      expect([...asked(dir)].filter(([key]) => !known.has(key))).toEqual([]);
  });

  it("offers no permission that nothing asks for", () => {
    const used = new Set([...asked(SRC).keys(), ...asked(WEB).keys()]);
    // Checked through a variable, so the scan cannot see them.
    const indirect = [
      "front_office.post_charge",
      "front_office.collect",
      "front_office.discount",
      "front_office.refund",
      "inventory.adjust",
      "accounting.close_period",
      "accounting.reopen_period",
    ];
    const idle = [...known].filter(
      (key) =>
        !used.has(key) && !indirect.includes(key) && !key.endsWith(".view"),
    );
    expect(idle).toEqual([]);
  });

  it("splits known permissions only, and leaves none behind", () => {
    for (const next of [PERMISSION_SPLITS, MOVED_BUTTONS].flatMap((map) =>
      Object.values(map).flat(),
    ))
      expect(known, next).toContain(next);
    // An old permission may be gone from the catalogue; every new one must
    // reach the people who held it, which is what the upgrade is for.
    const sql = permissionSplitUpgradeSql();
    for (const [old, to] of Object.entries(PERMISSION_SPLITS))
      for (const next of to)
        expect(sql).toContain(`('${old}', '${next}', true)`);
    for (const [old, to] of Object.entries(MOVED_BUTTONS))
      for (const next of to)
        expect(sql).toContain(`('${old}', '${next}', false)`);
  });

  it("keeps preparing money and releasing it in different hands", () => {
    const pairs = [
      ["hr.run_payroll", "hr.approve_payroll"],
      ["hr.run_payroll", "hr.pay_payroll"],
      ["procurement.record_invoice", "procurement.pay"],
      ["procurement.create", "procurement.approve"],
      ["accounting.create", "accounting.post"],
      ["front_office.collect", "front_office.refund"],
      ["restaurant.settle", "restaurant.void_check"],
    ];
    const jobs = [
      "accountant",
      "financial_controller",
      "payroll_officer",
      "purchasing_officer",
      "storekeeper",
      "restaurant_cashier",
      "front_office_cashier",
      "night_auditor",
      "club_desk",
    ];
    for (const job of jobs)
      for (const pair of pairs)
        expect(
          pair.every((key) => ROLE_DEFAULT_PERMISSIONS[job].includes(key)),
          `${job}: ${pair.join(" + ")}`,
        ).toBe(false);
  });
});
