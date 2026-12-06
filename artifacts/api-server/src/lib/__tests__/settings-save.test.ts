import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { saveSettingsRow } from "../settings-save.js";

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /api/settings used to be update-only, so a property with no settings
// row answered 404 and could never be configured from the admin screen. It now
// creates the row on first save. These tests pin both halves of that: create
// when the property has no row, update when it does.
// ─────────────────────────────────────────────────────────────────────────────

function makeTenantDb(rows: any[]) {
  const calls: {
    selects: number;
    updated: { values: Record<string, any>; where: any } | null;
    inserted: { values: Record<string, any> } | null;
  } = { selects: 0, updated: null, inserted: null };

  const db = {
    select() {
      calls.selects += 1;
      return {
        from: () => ({
          limit: async () => rows,
        }),
      };
    },
    update(table: any) {
      return {
        set: (values: Record<string, any>) => ({
          where: (where: any) => {
            calls.updated = { values, where };
            return {
              returning: async () => [{ id: rows[0].id, ...values }],
            };
          },
        }),
      };
    },
    insert(table: any) {
      return {
        values: (values: Record<string, any>) => {
          calls.inserted = { values };
          return {
            returning: async () => [{ id: 42, ...values }],
          };
        },
      };
    },
  };

  return { db, calls };
}

describe("saveSettingsRow — create when the property has no settings row", () => {
  it("inserts the supplied fields and returns the new row", async () => {
    const { db, calls } = makeTenantDb([]);

    const saved = await saveSettingsRow(db, {
      smtpHost: "smtp.gmail.com",
      smtpPort: 587,
      smtpUser: "noreply@example.com",
    });

    expect(calls.inserted).not.toBeNull();
    expect(calls.inserted!.values).toEqual({
      smtpHost: "smtp.gmail.com",
      smtpPort: 587,
      smtpUser: "noreply@example.com",
    });
    expect(calls.updated).toBeNull();
    expect(saved).toMatchObject({ id: 42, smtpHost: "smtp.gmail.com" });
  });
});

describe("saveSettingsRow — update when the row already exists", () => {
  it("updates the existing row by id and does not insert a second one", async () => {
    const { db, calls } = makeTenantDb([{ id: 7, smtpHost: "old.example" }]);

    const saved = await saveSettingsRow(db, { smtpHost: "smtp.office365.com" });

    expect(calls.updated).not.toBeNull();
    expect(calls.updated!.values).toEqual({ smtpHost: "smtp.office365.com" });
    expect(calls.updated!.where).toBeTruthy();
    expect(calls.inserted).toBeNull();
    expect(saved).toMatchObject({ id: 7, smtpHost: "smtp.office365.com" });
  });
});

describe("PATCH /settings stays scoped to a property the caller has", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const source = readFileSync(
    join(here, "..", "..", "routes", "settings.ts"),
    "utf8",
  );
  // The PATCH handler: from its route registration to the next route.
  const patchBlock = source.slice(
    source.indexOf('router.patch(\n  "/settings"'),
    source.indexOf('router.post(\n  "/settings/email/test"'),
  );

  it("checks property access before writing into a tenant schema", () => {
    const accessCheck = patchBlock.indexOf(
      "assertPropertyAccess(req, res, propertyId)",
    );
    const write = patchBlock.indexOf("withTenant(propertyId");

    expect(accessCheck).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(-1);
    expect(accessCheck).toBeLessThan(write);
  });

  it("writes through saveSettingsRow so the create path is the scoped one", () => {
    expect(patchBlock).toContain("saveSettingsRow(tenantDb, updateData)");
    expect(patchBlock).not.toContain(".insert(settingsTable)");
  });
});
