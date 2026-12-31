import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/db", () => ({ db: {}, usersTable: {} }));

const { MODULE_ACTIONS, ROLE_DEFAULT_PERMISSIONS } =
  await import("../../middlewares/permissions.js");

const readOnly: string[] = ROLE_DEFAULT_PERMISSIONS.read_only ?? [];

const everyViewPermission = Object.entries(MODULE_ACTIONS).flatMap(
  ([module, actions]) =>
    (actions as string[])
      .filter((action) => action === "view")
      .map((action) => `${module}.${action}`),
);

describe("the read-only role", () => {
  it("grants every read permission the system has", () => {
    expect([...readOnly].sort()).toEqual([...everyViewPermission].sort());
  });

  it("grants nothing that writes, approves or deletes", () => {
    const writes = readOnly.filter(
      (permission) => !permission.endsWith(".view"),
    );
    expect(writes).toEqual([]);
  });

  it("grants no module's export, so personal data cannot leave the system", () => {
    expect(
      readOnly.filter((permission) => permission.endsWith(".export")),
    ).toEqual([]);
  });
});
