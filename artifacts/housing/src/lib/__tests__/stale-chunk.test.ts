import { describe, expect, it, vi } from "vitest";
import { handleStaleChunk, isChunkLoadError } from "../stale-chunk";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

describe("isChunkLoadError", () => {
  it("recognises the ways a stale chunk fails", () => {
    expect(
      isChunkLoadError(
        new Error("Failed to fetch dynamically imported module: /assets/x.js"),
      ),
    ).toBe(true);
    expect(
      isChunkLoadError(new Error("error loading dynamically imported module")),
    ).toBe(true);
    expect(
      isChunkLoadError(
        new Error("Refused to apply style: disallowed MIME type"),
      ),
    ).toBe(true);
    const named = new Error("boom");
    named.name = "ChunkLoadError";
    expect(isChunkLoadError(named)).toBe(true);
  });

  it("leaves ordinary errors alone", () => {
    expect(
      isChunkLoadError(new Error("Cannot read properties of undefined")),
    ).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe("handleStaleChunk", () => {
  it("reloads the first time and remembers when", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(handleStaleChunk(storage, reload, () => 1_000)).toBe("reloaded");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.getItem("sunrise_last_chunk_reload")).toBe("1000");
  });

  it("does not reload again inside the window, so it cannot loop", () => {
    const storage = memoryStorage({ sunrise_last_chunk_reload: "1000" });
    const reload = vi.fn();
    expect(handleStaleChunk(storage, reload, () => 30_000)).toBe(
      "already-reloaded",
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("tries again once the window has passed", () => {
    const storage = memoryStorage({ sunrise_last_chunk_reload: "1000" });
    const reload = vi.fn();
    expect(handleStaleChunk(storage, reload, () => 1_000 + 61_000)).toBe(
      "reloaded",
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
