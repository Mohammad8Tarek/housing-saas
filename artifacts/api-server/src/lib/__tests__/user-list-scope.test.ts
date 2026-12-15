import { describe, it, expect } from "vitest";
import {
  userListScope,
  canAccessOwnJob,
  canActOnUser,
} from "../user-access.js";

const manager = {
  id: 10,
  roles: ["manager"],
  propertyId: 1,
  propertyIds: [1],
  permissions: ["users.view"],
};
const multiHotel = {
  id: 11,
  roles: ["manager"],
  propertyId: 1,
  propertyIds: [1, 2],
  permissions: ["users.view", "properties.view"],
};
const root = { id: 1, roles: ["super_admin"], isSystemAdmin: true };

describe("userListScope (GET /users)", () => {
  it("lets a root account see every hotel", () => {
    expect(userListScope(root, {})).toEqual({ all: true });
    expect(userListScope({ roles: ["system_admin"] }, {})).toEqual({
      all: true,
    });
  });

  it("narrows a single-property user to the property they are working in", () => {
    expect(
      userListScope(manager, {
        sessionPropertyId: 1,
        hasGlobalPropertiesView: false,
      }),
    ).toEqual({ all: false, ids: [1] });
  });

  it("never widens the list to other hotels just because the actor has properties.view", () => {
    const scope = userListScope(multiHotel, {
      sessionPropertyId: 1,
      hasGlobalPropertiesView: true,
    });
    expect(scope).toEqual({ all: false, ids: [1, 2] });
    // A hotel the actor does not belong to is not in the scope.
    expect((scope as any).ids).not.toContain(3);
  });

  it("honours an explicitly requested property the actor belongs to", () => {
    expect(
      userListScope(multiHotel, {
        requestedPropertyId: 2,
        sessionPropertyId: 1,
      }),
    ).toEqual({ all: false, ids: [2] });
  });

  it("returns nothing for a requested property the actor does not belong to", () => {
    expect(
      userListScope(manager, { requestedPropertyId: 9, sessionPropertyId: 1 }),
    ).toEqual({ all: false, ids: [] });
  });

  it("fails closed for an actor with no properties", () => {
    expect(
      userListScope({ id: 5, roles: ["manager"], propertyIds: [] }, {}),
    ).toEqual({ all: false, ids: [] });
    expect(userListScope(null, { sessionPropertyId: 1 })).toEqual({
      all: false,
      ids: [1],
    });
  });
});

describe("canAccessOwnJob (GET /jobs/:id/status|download)", () => {
  it("lets the owner read their own export job", () => {
    expect(canAccessOwnJob({ userId: 7 }, 7)).toBe(true);
  });
  it("refuses another user's job", () => {
    expect(canAccessOwnJob({ userId: 7 }, 8)).toBe(false);
  });
  it("refuses an unowned job to a normal user instead of allowing everyone", () => {
    expect(canAccessOwnJob({ userId: 7 }, undefined)).toBe(false);
    expect(canAccessOwnJob({ userId: 7 }, null)).toBe(false);
  });
  it("lets a system admin read any job, owned or not", () => {
    expect(canAccessOwnJob({ userId: 1, isSystemAdmin: true }, 8)).toBe(true);
    expect(canAccessOwnJob({ userId: 1, isSystemAdmin: true }, undefined)).toBe(
      true,
    );
    expect(canAccessOwnJob({ userId: 1, userRole: "super_admin" }, 8)).toBe(
      true,
    );
  });
  it("refuses when there is no session at all", () => {
    expect(canAccessOwnJob(null, 7)).toBe(false);
  });
});

describe("canActOnUser gates the permission-history endpoint", () => {
  it("refuses a user from another hotel", () => {
    expect(
      canActOnUser(
        { id: 10, propertyIds: [1] },
        { id: 20, propertyId: 3 },
        "view",
      ),
    ).toBe(false);
  });
  it("allows a user who shares a property", () => {
    expect(
      canActOnUser(
        { id: 10, propertyIds: [1] },
        { id: 20, propertyId: 1 },
        "view",
      ),
    ).toBe(true);
  });
});
