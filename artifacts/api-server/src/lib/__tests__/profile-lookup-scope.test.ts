import { beforeEach, describe, expect, it, vi } from "vitest";

// Property schemas that exist, and which of them hold profile id 7.
const PROPERTIES = [{ id: 1 }, { id: 2 }, { id: 3 }];
const HOLDS_PROFILE = new Set([2, 3]);
const opened: number[] = [];

vi.mock("@workspace/db", () => {
  const chain = (rows: unknown[]) => ({
    from: () => Promise.resolve(rows),
  });
  return {
    db: { select: () => chain(PROPERTIES) },
    withTenant: async (propertyId: number, fn: (db: unknown) => unknown) => {
      opened.push(propertyId);
      const tenantDb = {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve(
                  HOLDS_PROFILE.has(propertyId)
                    ? [{ id: 7, firstName: `p${propertyId}` }]
                    : [],
                ),
            }),
          }),
        }),
      };
      return fn(tenantDb);
    },
    propertiesTable: { id: "id", name: "name" },
    profilesTable: { id: "id" },
    profileDocumentsTable: {},
    assignmentsTable: {},
    roomsTable: {},
    hostingsTable: {},
    reservationsTable: {},
  };
});
vi.mock("../logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("../websocket.js", () => ({ broadcastToProperty: vi.fn() }));
vi.mock("../activity-logger.js", () => ({ logActivity: vi.fn() }));
vi.mock("../../middlewares/permissions.js", () => ({
  hasPermission: vi.fn(),
}));

import { findProfileAcrossAllProperties } from "../cross-property-service.js";
import { propertyScopeOf } from "../request-utils.js";

beforeEach(() => {
  opened.length = 0;
});

describe("findProfileAcrossAllProperties scope", () => {
  it("never opens a property outside the scope", async () => {
    const hit = await findProfileAcrossAllProperties(7, [1]);
    expect(hit).toBeNull();
    expect(opened).toEqual([1]);
  });

  it("finds the profile only in an allowed property", async () => {
    const hit = await findProfileAcrossAllProperties(7, [1, 3]);
    expect(hit?.propertyId).toBe(3);
    expect(opened).toEqual([1, 3]);
  });

  it("an empty scope searches nothing", async () => {
    expect(await findProfileAcrossAllProperties(7, [])).toBeNull();
    expect(opened).toEqual([]);
  });

  it('"all" keeps the system-wide search for background jobs', async () => {
    const hit = await findProfileAcrossAllProperties(7, "all");
    expect(hit?.propertyId).toBe(2);
    expect(opened).toEqual([1, 2]);
  });
});

describe("propertyScopeOf", () => {
  it("is all for a system admin", () => {
    expect(
      propertyScopeOf({ authUser: { isSystemAdmin: true, propertyIds: [] } }),
    ).toBe("all");
  });
  it("is the user's own properties otherwise", () => {
    expect(
      propertyScopeOf({
        authUser: { isSystemAdmin: false, propertyIds: [2, 5] },
      }),
    ).toEqual([2, 5]);
  });
  it("is empty with no user or no properties", () => {
    expect(propertyScopeOf({})).toEqual([]);
    expect(
      propertyScopeOf({ authUser: { isSystemAdmin: false, propertyIds: [] } }),
    ).toEqual([]);
  });
});
