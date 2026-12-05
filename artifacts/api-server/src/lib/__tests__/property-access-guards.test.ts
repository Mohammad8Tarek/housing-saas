import { describe, it, expect } from "vitest";
import {
  userCanAccessProperty,
  canListAllProperties,
  assertPropertyAccess,
} from "../request-utils.js";

describe("userCanAccessProperty", () => {
  it("lets a system admin into any property", () => {
    expect(userCanAccessProperty({ isSystemAdmin: true }, 9)).toBe(true);
  });
  it("lets a user into their own property only", () => {
    const u = { propertyIds: [1, 2] };
    expect(userCanAccessProperty(u, 2)).toBe(true);
    expect(userCanAccessProperty(u, 3)).toBe(false);
  });
  it("fails closed for a user with no properties", () => {
    expect(userCanAccessProperty({ propertyIds: [] }, 1)).toBe(false);
    expect(userCanAccessProperty({}, 1)).toBe(false);
    expect(userCanAccessProperty(undefined, 1)).toBe(false);
  });
  it("matches assertPropertyAccess", () => {
    const res: any = { status: () => ({ json: () => undefined }) };
    for (const u of [{ propertyIds: [1] }, { propertyIds: [] }, {}]) {
      for (const id of [1, 2]) {
        expect(assertPropertyAccess({ authUser: u }, res, id)).toBe(
          userCanAccessProperty(u, id),
        );
      }
    }
  });
});

describe("canListAllProperties (switcher list)", () => {
  it("is true for system admins and super/system admin roles", () => {
    expect(canListAllProperties({ isSystemAdmin: true })).toBe(true);
    expect(canListAllProperties({ roles: ["Super_Admin"] })).toBe(true);
    expect(canListAllProperties({ roles: ["system_admin"] })).toBe(true);
  });
  it("is false for a user who only has properties.view", () => {
    expect(
      canListAllProperties({
        roles: ["manager"],
        permissions: ["properties.view"],
        propertyIds: [1],
      }),
    ).toBe(false);
    expect(canListAllProperties(undefined)).toBe(false);
  });
});
