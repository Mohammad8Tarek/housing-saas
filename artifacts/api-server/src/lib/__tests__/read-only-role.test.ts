import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/db", () => ({ db: {}, usersTable: {} }));

const { MODULE_ACTIONS, ROLE_DEFAULT_PERMISSIONS } =
  await import("../../middlewares/permissions.js");

const readOnly: string[] = ROLE_DEFAULT_PERMISSIONS.read_only ?? [];

const HELD_BACK = new Set(["view_sensitive", "view_salary"]);

const everyReadPermission = Object.entries(MODULE_ACTIONS).flatMap(
  ([module, actions]) =>
    (actions as string[])
      .filter((action) => action.startsWith("view") && !HELD_BACK.has(action))
      .map((action) => `${module}.${action}`),
);

describe("the read-only role", () => {
  it("grants every ordinary read permission the system has", () => {
    expect([...readOnly].sort()).toEqual([...everyReadPermission].sort());
  });

  it("leaves salary and sensitive personal reads to a separate grant", () => {
    expect(readOnly.filter((p) => HELD_BACK.has(p.split(".")[1]))).toEqual([]);
  });

  it("grants nothing that writes, approves or deletes", () => {
    // "view" is the read verb; the module may name the thing being viewed
    // (maintenance.view_housekeeping), so test the action, not the suffix.
    const writes = readOnly.filter(
      (permission) => !(permission.split(".")[1] ?? "").startsWith("view"),
    );
    expect(writes).toEqual([]);
  });

  it("grants no module's export, so personal data cannot leave the system", () => {
    expect(
      readOnly.filter((permission) => permission.endsWith(".export")),
    ).toEqual([]);
  });
});
