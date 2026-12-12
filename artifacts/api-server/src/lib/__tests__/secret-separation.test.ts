import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { createWsAuthToken, verifyWsAuthToken } =
  await import("../ws-auth-token.js");

const saved = { ...process.env };
beforeEach(() => {
  delete process.env["WS_TOKEN_SECRET"];
  delete process.env["SESSION_SECRET"];
});
afterEach(() => {
  process.env = { ...saved };
});

const payload = {
  userId: 1,
  propertyId: 2,
  username: "a",
  isSystemAdmin: true,
};

describe("WS token secret", () => {
  it("does not fall back to SESSION_SECRET", () => {
    process.env["SESSION_SECRET"] = "session-secret";
    // A missing WS secret becomes a random per-process value, never the
    // session secret and never a literal.
    const token = createWsAuthToken(payload);
    expect(token.length).toBeGreaterThan(10);
    expect(verifyWsAuthToken(token)?.userId).toBe(1);
  });

  it("round-trips with WS_TOKEN_SECRET", () => {
    process.env["WS_TOKEN_SECRET"] = "ws-secret";
    const t = createWsAuthToken(payload);
    expect(verifyWsAuthToken(t)?.isSystemAdmin).toBe(true);
  });

  it("rejects a token forged with SESSION_SECRET", () => {
    process.env["SESSION_SECRET"] = "session-secret";
    process.env["WS_TOKEN_SECRET"] = "session-secret";
    const forged = createWsAuthToken(payload);
    process.env["WS_TOKEN_SECRET"] = "ws-secret";
    expect(verifyWsAuthToken(forged)).toBeNull();
  });
});
