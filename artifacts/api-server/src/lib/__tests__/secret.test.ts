import { describe, it, expect, beforeEach } from "vitest";
import { resolveSecret, resetSecretCacheForTests } from "../secret.js";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

beforeEach(() => resetSecretCacheForTests());

describe("resolveSecret", () => {
  it("uses the configured value when there is one", () => {
    expect(
      resolveSecret("SESSION_SECRET", {
        env: env({
          SESSION_SECRET: "configured-value",
          NODE_ENV: "production",
        }),
        quiet: true,
      }),
    ).toBe("configured-value");
  });

  it("never falls back to the old literal in production", () => {
    const value = resolveSecret("SESSION_SECRET", {
      env: env({ NODE_ENV: "production" }),
      quiet: true,
    });
    expect(value).not.toBe("sunrise-dev-secret");
    expect(value.length).toBeGreaterThanOrEqual(32);
  });

  it("generates a different secret for each name", () => {
    const e = env({ NODE_ENV: "production" });
    const a = resolveSecret("SESSION_SECRET", { env: e, quiet: true });
    const b = resolveSecret("WS_TOKEN_SECRET", { env: e, quiet: true });
    const c = resolveSecret("GATE_SECRET", { env: e, quiet: true });
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it("keeps one generated secret stable for the life of the process", () => {
    const e = env({ NODE_ENV: "production" });
    const first = resolveSecret("SESSION_SECRET", { env: e, quiet: true });
    const second = resolveSecret("SESSION_SECRET", { env: e, quiet: true });
    expect(second).toBe(first);
  });

  it("generates a fresh secret after a restart (cache cleared)", () => {
    const e = env({ NODE_ENV: "production" });
    const first = resolveSecret("SESSION_SECRET", { env: e, quiet: true });
    resetSecretCacheForTests();
    const second = resolveSecret("SESSION_SECRET", { env: e, quiet: true });
    expect(second).not.toBe(first);
  });

  it("treats a blank value as missing", () => {
    const value = resolveSecret("SESSION_SECRET", {
      env: env({ SESSION_SECRET: "   ", NODE_ENV: "production" }),
      quiet: true,
    });
    expect(value.trim().length).toBeGreaterThan(0);
    expect(value).not.toBe("   ");
  });
});
