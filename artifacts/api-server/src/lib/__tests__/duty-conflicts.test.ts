import { describe, expect, it } from "vitest";
import {
  MODULE_ACTIONS,
  ROLE_DEFAULT_PERMISSIONS,
  type PermissionModule,
} from "../../middlewares/permissions.js";
import { DUTY_CONFLICTS, dutyConflicts } from "../duty-conflicts.js";

const keys = (perms: string[]) => dutyConflicts(perms).map((c) => c.key);

describe("duties one person should not hold together", () => {
  it("only names permissions that exist", () => {
    for (const p of DUTY_CONFLICTS.flatMap((c) => [...c.first, ...c.second])) {
      const [module, action] = p.split(".") as [PermissionModule, string];
      expect(MODULE_ACTIONS[module], p).toContain(action);
    }
  });

  it("needs both sides", () => {
    expect(keys(["procurement.pay"])).toEqual([]);
    expect(keys(["procurement.pay", "suppliers.edit"])).toEqual([
      "supplier_and_payment",
    ]);
  });

  // The ready-made jobs a hotel hands out. A manager is meant to be able to
  // undo what the till did, and the HR admin of a small hotel runs payroll end
  // to end, so those stay and the review shows them.
  it.each([
    ["accountant", []],
    ["financial_controller", []],
    ["payroll_officer", []],
    ["purchasing_officer", []],
    ["storekeeper", []],
    ["restaurant_cashier", []],
    ["front_office_cashier", []],
    ["night_auditor", []],
    ["club_desk", []],
    ["receptionist", []],
    ["hr_admin", ["payroll_and_approval"]],
    ["restaurant_manager", ["check_and_void"]],
  ])("%s", (role, expected) => {
    expect(keys(ROLE_DEFAULT_PERMISSIONS[role] ?? [])).toEqual(expected);
    expect(ROLE_DEFAULT_PERMISSIONS[role]?.length).toBeGreaterThan(0);
  });
});
