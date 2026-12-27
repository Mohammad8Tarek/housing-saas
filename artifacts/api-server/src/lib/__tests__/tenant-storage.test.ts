import { describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("@workspace/db", () => ({ pool: { query } }));

const { listTenantStorage, onePerStorage } =
  await import("../tenant-storage.js");

const property = (id: number, schema: string, has: boolean) => ({
  id,
  name: `Hotel ${id}`,
  schema_name: schema,
  has_schema: has,
});

describe("tenant storage", () => {
  // Three hotels without a schema all read `public`. Comparing them made every
  // resident look like a duplicate, and each restart closed their stays.
  it("counts hotels that share the same tables once", async () => {
    query.mockResolvedValueOnce({
      rows: [
        property(1, "one", false),
        property(2, "two", false),
        property(7, "seven", true),
        property(8, "eight", false),
      ],
    });
    const storages = await listTenantStorage();
    expect(storages.map((s) => s.storage)).toEqual([
      "public",
      "public",
      "seven",
      "public",
    ]);
    expect([...onePerStorage(storages)]).toEqual([1, 7]);
  });
});
