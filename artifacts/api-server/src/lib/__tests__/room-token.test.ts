import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkRoomLink,
  signRoomToken,
  verifyRoomToken,
} from "../room-token.js";

const KEYS = ["ROOM_QR_SECRET", "ROOM_QR_SECRET_PREVIOUS", "ROOM_QR_LEGACY"];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  process.env["ROOM_QR_SECRET"] = "test-secret-one";
  delete process.env["ROOM_QR_SECRET_PREVIOUS"];
  delete process.env["ROOM_QR_LEGACY"];
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("room tokens", () => {
  it("verifies a token for the same property and room only", () => {
    const t = signRoomToken(3, 41);
    expect(verifyRoomToken(3, 41, t)).toBe(true);
    expect(verifyRoomToken(3, 42, t)).toBe(false);
    expect(verifyRoomToken(4, 41, t)).toBe(false);
    expect(verifyRoomToken(3, 41, "")).toBe(false);
    expect(verifyRoomToken(3, 41, undefined)).toBe(false);
  });

  it("is stable and url safe", () => {
    expect(signRoomToken(1, 2)).toBe(signRoomToken(1, 2));
    expect(signRoomToken(1, 2)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("accepts the previous secret during rotation", () => {
    const old = signRoomToken(1, 2);
    process.env["ROOM_QR_SECRET"] = "test-secret-two";
    expect(verifyRoomToken(1, 2, old)).toBe(false);
    process.env["ROOM_QR_SECRET_PREVIOUS"] = "test-secret-one";
    expect(verifyRoomToken(1, 2, old)).toBe(true);
    expect(verifyRoomToken(1, 2, signRoomToken(1, 2))).toBe(true);
  });

  it("checkRoomLink: signed, legacy and denied", () => {
    const t = signRoomToken(1, 2);
    expect(checkRoomLink(1, 2, t)).toBe("signed");
    expect(checkRoomLink(1, 2, "bad")).toBe("denied");
    expect(checkRoomLink(1, 2, undefined)).toBe("legacy");
    process.env["ROOM_QR_LEGACY"] = "off";
    expect(checkRoomLink(1, 2, undefined)).toBe("denied");
    expect(checkRoomLink(1, 2, t)).toBe("signed");
  });
});
