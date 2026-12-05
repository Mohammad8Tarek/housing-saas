import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed room links for the door QR codes.
 *
 * A QR link is /room-service?p=<propertyId>&r=<roomId>&t=<token>. The token is
 * an HMAC of "<propertyId>:<roomId>" under a per-property key, so a visitor
 * cannot build a link for a room they have not scanned. Tokens carry no expiry
 * because they are printed on stickers.
 *
 * Keys:
 *   ROOM_QR_SECRET           signing secret. Falls back to SESSION_SECRET, which
 *                            is always set, but rotating SESSION_SECRET would
 *                            then invalidate every printed sticker, so set
 *                            ROOM_QR_SECRET explicitly in production.
 *   ROOM_QR_SECRET_PREVIOUS  optional, comma separated. Still accepted when
 *                            verifying. To rotate: move the old value here, set
 *                            the new ROOM_QR_SECRET, reprint, then drop it.
 *   ROOM_QR_LEGACY           "off" rejects old unsigned links (p and r only).
 *                            Any other value accepts them (transition period).
 */

const TOKEN_BYTES = 16;

function secrets(): string[] {
  const current =
    process.env["ROOM_QR_SECRET"] || process.env["SESSION_SECRET"] || "";
  const previous = (process.env["ROOM_QR_SECRET_PREVIOUS"] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [current, ...previous].filter(Boolean);
}

function tokenFor(secret: string, propertyId: number, roomId: number): string {
  const propertyKey = createHmac("sha256", secret)
    .update(`room-qr:v1:property:${propertyId}`)
    .digest();
  return createHmac("sha256", propertyKey)
    .update(`${propertyId}:${roomId}`)
    .digest()
    .subarray(0, TOKEN_BYTES)
    .toString("base64url");
}

export function signRoomToken(propertyId: number, roomId: number): string {
  const [current] = secrets();
  if (!current) throw new Error("ROOM_QR_SECRET or SESSION_SECRET is not set");
  return tokenFor(current, Number(propertyId), Number(roomId));
}

export function verifyRoomToken(
  propertyId: number,
  roomId: number,
  token: unknown,
): boolean {
  if (typeof token !== "string" || token.length === 0 || token.length > 64) {
    return false;
  }
  const given = Buffer.from(token);
  return secrets().some((secret) => {
    const expected = Buffer.from(
      tokenFor(secret, Number(propertyId), Number(roomId)),
    );
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

export function legacyRoomLinksAllowed(): boolean {
  return (process.env["ROOM_QR_LEGACY"] || "").toLowerCase() !== "off";
}

/** Decide whether a public request may use this room. */
export function checkRoomLink(
  propertyId: number,
  roomId: number,
  token: unknown,
): "signed" | "legacy" | "denied" {
  if (token !== undefined && token !== null && token !== "") {
    return verifyRoomToken(propertyId, roomId, token) ? "signed" : "denied";
  }
  return legacyRoomLinksAllowed() ? "legacy" : "denied";
}
