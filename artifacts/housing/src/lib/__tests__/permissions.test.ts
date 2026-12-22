import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  ACTION_LABELS,
  MODULES,
  MODULE_ACTIONS,
  MODULE_DESCRIPTIONS,
  MODULE_LABELS,
  PERMISSION_GROUPS,
  ROLE_DEFAULT_PERMISSIONS,
  permKey,
} from "../permissions";

// The user permissions tab and the permission matrix draw their modules from
// PERMISSION_GROUPS, so a module missing there cannot be granted to anyone.
describe("permission catalogue", () => {
  it("shows every module in exactly one group", () => {
    const shown = PERMISSION_GROUPS.flatMap((g) => g.modules);
    expect([...shown].sort()).toEqual([...MODULES].sort());
  });

  it("gives every module a view action, a label and a description", () => {
    for (const m of MODULES) {
      expect(MODULE_ACTIONS[m], m).toContain("view");
      expect(MODULE_LABELS[m]?.ar, m).toBeTruthy();
      expect(MODULE_LABELS[m]?.en, m).toBeTruthy();
      expect(MODULE_DESCRIPTIONS[m]?.ar, m).toBeTruthy();
    }
  });

  it("lists and labels every action a module uses", () => {
    for (const a of new Set(Object.values(MODULE_ACTIONS).flat())) {
      expect(ACTIONS, a).toContain(a);
      expect(ACTION_LABELS[a]?.ar, a).toBeTruthy();
      expect(ACTION_LABELS[a]?.en, a).toBeTruthy();
    }
  });

  it("only puts known permissions in the role presets", () => {
    const known = new Set(
      MODULES.flatMap((m) => MODULE_ACTIONS[m].map((a) => permKey(m, a))),
    );
    for (const [role, perms] of Object.entries(ROLE_DEFAULT_PERMISSIONS)) {
      expect(
        perms.filter((p) => !known.has(p)),
        role,
      ).toEqual([]);
    }
  });
});
