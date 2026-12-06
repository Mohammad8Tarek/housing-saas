import { describe, it, expect } from "vitest";
import {
  assertBridgeEnvSafe,
  generateBridgeSecret,
  hashBridgeSecret,
  matchBridgeCredential,
} from "../bridge-credentials.js";

/**
 * The Hotek bridge used to share one secret (defaulting to SESSION_SECRET) and
 * to take its property from the URL with a default of property 1, so one leaked
 * secret could reach every property. These tests pin the properties that make
 * that impossible now:
 *   • a credential only works for the property it was issued for,
 *   • a missing or default secret is refused,
 *   • a revoked credential is refused,
 *   • the old shared-secret shape stops the process at startup.
 */

const A = 7;
const B = 9;

function credential(
  id: number,
  propertyId: number,
  secret: string,
  revokedAt: Date | null = null,
) {
  return {
    id,
    propertyId,
    label: "default",
    secretHash: hashBridgeSecret(secret),
    revokedAt,
  };
}

describe("bridge credentials are bound to one property", () => {
  const secretA = "hk_secret_for_property_A";
  const secretB = "hk_secret_for_property_B";
  const rows = [credential(1, A, secretA), credential(2, B, secretB)];

  it("accepts the right secret for its own property", () => {
    expect(matchBridgeCredential(rows, A, secretA)).toBe(1);
    expect(matchBridgeCredential(rows, B, secretB)).toBe(2);
  });

  it("refuses property A's secret on property B (and the reverse)", () => {
    expect(matchBridgeCredential(rows, B, secretA)).toBeNull();
    expect(matchBridgeCredential(rows, A, secretB)).toBeNull();
    // A property with no credential at all cannot borrow another one.
    expect(matchBridgeCredential(rows, 42, secretA)).toBeNull();
  });

  it("refuses a missing, empty or unknown secret", () => {
    expect(matchBridgeCredential(rows, A, "")).toBeNull();
    expect(matchBridgeCredential(rows, A, undefined)).toBeNull();
    expect(matchBridgeCredential(rows, A, null)).toBeNull();
    expect(matchBridgeCredential(rows, A, "not-the-secret")).toBeNull();
    // No property named means no match, never a default property.
    expect(matchBridgeCredential(rows, 0, secretA)).toBeNull();
  });
});

describe("revocation", () => {
  it("refuses a revoked credential even with the correct secret", () => {
    const secret = "hk_revoked_secret";
    const rows = [credential(3, A, secret, new Date("2026-12-01T00:00:00Z"))];
    expect(matchBridgeCredential(rows, A, secret)).toBeNull();
  });

  it("still accepts the live credential after a sibling is revoked", () => {
    const live = "hk_live_secret";
    const revoked = "hk_old_secret";
    const rows = [
      credential(4, A, revoked, new Date("2026-12-01T00:00:00Z")),
      credential(5, A, live),
    ];
    expect(matchBridgeCredential(rows, A, revoked)).toBeNull();
    expect(matchBridgeCredential(rows, A, live)).toBe(5);
  });
});

describe("secrets are stored hashed, never in plaintext", () => {
  it("stores a hash that does not contain the secret", () => {
    const secret = generateBridgeSecret();
    const hash = hashBridgeSecret(secret);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(secret);
    expect(hashBridgeSecret(secret)).toBe(hash);
  });

  it("generates a distinct, high-entropy secret each time", () => {
    const a = generateBridgeSecret();
    const b = generateBridgeSecret();
    expect(a).not.toBe(b);
    expect(a.startsWith("hk_")).toBe(true);
    expect(a.length).toBeGreaterThanOrEqual(40);
  });
});

describe("the old shared-secret shape refuses to start", () => {
  it("refuses a bridge secret that is the session secret", () => {
    expect(() =>
      assertBridgeEnvSafe({
        SESSION_SECRET: "same-value",
        HOTEK_BRIDGE_SECRET: "same-value",
        HOTEK_BRIDGE_PROPERTY_ID: "1",
      } as NodeJS.ProcessEnv),
    ).toThrow(/SESSION_SECRET/);
  });

  it("refuses a bridge secret with no property named (no property-1 default)", () => {
    expect(() =>
      assertBridgeEnvSafe({
        HOTEK_BRIDGE_SECRET: "some-secret",
      } as NodeJS.ProcessEnv),
    ).toThrow(/HOTEK_BRIDGE_PROPERTY_ID/);
  });

  it("allows a property-bound bootstrap secret, which is what the demo uses", () => {
    expect(() =>
      assertBridgeEnvSafe({
        SESSION_SECRET: "session-value",
        HOTEK_BRIDGE_SECRET: "demo-secret",
        HOTEK_BRIDGE_PROPERTY_ID: "1",
      } as NodeJS.ProcessEnv),
    ).not.toThrow();
  });

  it("allows a deployment with no bridge secret at all", () => {
    expect(() =>
      assertBridgeEnvSafe({
        SESSION_SECRET: "session-value",
      } as NodeJS.ProcessEnv),
    ).not.toThrow();
  });
});
