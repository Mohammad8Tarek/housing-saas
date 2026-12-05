import { describe, it, expect, vi } from "vitest";

vi.mock("../logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { bridgeSecretMatches } = await import("../websocket.js");

describe("bridgeSecretMatches", () => {
  it("accepts the exact secret", () => {
    expect(bridgeSecretMatches("abc", "abc")).toBe(true);
  });
  it("rejects a different or missing secret", () => {
    expect(bridgeSecretMatches("abd", "abc")).toBe(false);
    expect(bridgeSecretMatches(undefined, "abc")).toBe(false);
    expect(bridgeSecretMatches("", "abc")).toBe(false);
  });
  it("never matches when no secret is configured", () => {
    expect(bridgeSecretMatches("", "")).toBe(false);
    expect(bridgeSecretMatches("x", "")).toBe(false);
  });
});
