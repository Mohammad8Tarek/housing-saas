import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("@workspace/db", () => ({
  pool: { connect: async () => ({ query, release: () => {} }) },
}));

const { runAutoSeeder } = await import("../seeder.js");

describe("runAutoSeeder", () => {
  afterEach(() => vi.restoreAllMocks());

  it("touches nothing when it cannot tell whether the database is empty", async () => {
    vi.spyOn(fs, "existsSync").mockImplementation(
      (p) => !String(p).endsWith(".done"),
    );
    const read = vi.spyOn(fs, "readFileSync");
    query.mockRejectedValueOnce(new Error("connection reset"));

    await runAutoSeeder();

    expect(query).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });
});
