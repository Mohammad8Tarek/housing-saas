import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { buildGatePassPayload, verifyGatePassPayload } from "../gate-pass.js";

const saved = { ...process.env };
beforeEach(() => {
  process.env["GATE_SECRET"] = "test-gate-secret";
});
afterEach(() => {
  process.env = { ...saved };
});

const make = (now = 1000, ttl = 100) =>
  buildGatePassPayload({
    propertyId: 2,
    employeeId: "E77",
    profileId: 9,
    roomNumber: "101",
    now,
    ttlSeconds: ttl,
  });

describe("gate pass payload", () => {
  it("round-trips while valid", () => {
    const { payload } = make();
    expect(verifyGatePassPayload(payload, 1050)).toEqual({
      ok: true,
      propertyId: 2,
      employeeId: "E77",
      profileId: 9,
    });
  });
  it("rejects an expired pass", () => {
    expect(verifyGatePassPayload(make().payload, 1101)).toEqual({
      ok: false,
      reason: "expired",
    });
  });
  it("rejects a changed property, profile or expiry", () => {
    const { payload } = make();
    expect(
      verifyGatePassPayload(payload.replace(":P2:", ":P3:"), 1050),
    ).toMatchObject({ ok: false, reason: "bad_signature" });
    expect(
      verifyGatePassPayload(payload.replace(":PID9:", ":PID8:"), 1050),
    ).toMatchObject({ ok: false, reason: "bad_signature" });
    expect(
      verifyGatePassPayload(payload.replace("EXP1100", "EXP9999"), 1050),
    ).toMatchObject({ ok: false, reason: "bad_signature" });
  });
  it("rejects a pass signed with another secret", () => {
    const { payload } = make();
    process.env["GATE_SECRET"] = "other";
    expect(verifyGatePassPayload(payload, 1050)).toMatchObject({
      ok: false,
      reason: "bad_signature",
    });
  });
  it("rejects an old unsigned or malformed payload", () => {
    expect(
      verifyGatePassPayload("SUNRISE:GATE:P1:E5:PID3:R10:SIGabcd", 1),
    ).toEqual({ ok: false, reason: "malformed" });
    expect(verifyGatePassPayload("SUNRISE:GATE:garbage", 1)).toEqual({
      ok: false,
      reason: "malformed",
    });
  });
  it("signs with a generated secret when GATE_SECRET is missing, never a literal", () => {
    delete process.env["GATE_SECRET"];
    const { payload } = make();
    // It still produces a pass, and that pass verifies with the same process.
    expect(verifyGatePassPayload(payload, 1050)).toMatchObject({ ok: true });
    // A pass signed with the old hardcoded default is not accepted.
    process.env["GATE_SECRET"] = "sunrise-dev-secret";
    expect(verifyGatePassPayload(payload, 1050)).toMatchObject({
      ok: false,
      reason: "bad_signature",
    });
  });
});
