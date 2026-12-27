import { describe, it, expect } from "vitest";
import { ensurePortalAccountsForImport } from "../portal-accounts.js";

function fakeDb(existing: string[]) {
  const saved: any[][] = [];
  return {
    saved,
    select: () => ({
      from: () => ({
        where: async () => existing.map((profileId) => ({ profileId })),
      }),
    }),
    insert: () => ({
      values: (rows: any[]) => {
        saved.push(rows);
        return { onConflictDoNothing: async () => {} };
      },
    }),
  };
}

describe("ensurePortalAccountsForImport", () => {
  it("gives every resident of a large import an account", async () => {
    const db = fakeDb([]);
    const ids = Array.from({ length: 1200 }, (_, i) => `E-${i}`);
    expect(await ensurePortalAccountsForImport(db, ids)).toBe(1200);
    expect(db.saved.flat().map((row) => row.profileId)).toEqual(ids);
    expect(db.saved.flat().every((row) => row.mustChangePassword)).toBe(true);
  });

  it("leaves an existing account alone and ignores blanks and repeats", async () => {
    const db = fakeDb(["E-1"]);
    expect(
      await ensurePortalAccountsForImport(db, ["E-1", " E-2 ", "E-2", ""]),
    ).toBe(1);
    expect(db.saved.flat().map((row) => row.profileId)).toEqual(["E-2"]);
  });

  it("writes nothing when there is nobody to add", async () => {
    const db = fakeDb([]);
    expect(await ensurePortalAccountsForImport(db, [])).toBe(0);
    expect(db.saved).toEqual([]);
  });
});
