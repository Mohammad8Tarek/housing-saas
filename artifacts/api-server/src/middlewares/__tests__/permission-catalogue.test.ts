import { describe, expect, it, vi } from "vitest";

// permissions.ts only needs these symbols to import; the lists are pure data.
vi.mock("@workspace/db", () => ({ db: {}, usersTable: {} }));

const api = await import("../permissions");
// The admin app keeps its own copy of the catalogue. The path goes through a
// variable so the API's typecheck does not pull the web app into its rootDir.
const webFile = new URL(
  "../../../../housing/src/lib/permissions.ts",
  import.meta.url,
).pathname;
const web = await import(/* @vite-ignore */ webFile);

const sorted = (list: readonly string[]) => [...new Set(list)].sort();

describe("the API and the admin app agree on permissions", () => {
  it("has the same modules", () => {
    expect(sorted(web.MODULES)).toEqual(sorted(api.PERMISSION_MODULES));
  });

  it("has the same actions", () => {
    expect(sorted(web.ACTIONS)).toEqual(sorted(api.PERMISSION_ACTIONS));
  });

  it("has the same actions on every module", () => {
    for (const m of api.PERMISSION_MODULES) {
      expect(sorted(web.MODULE_ACTIONS[m]), m).toEqual(
        sorted(api.MODULE_ACTIONS[m]),
      );
    }
  });

  it("has the same role presets", () => {
    for (const role of Object.keys(api.ROLE_DEFAULT_PERMISSIONS)) {
      expect(sorted(web.ROLE_DEFAULT_PERMISSIONS[role]), role).toEqual(
        sorted(api.ROLE_DEFAULT_PERMISSIONS[role]),
      );
    }
  });
});
