import { createHmac, timingSafeEqual } from "node:crypto";
import { getGateSecret } from "./secret.js";

export const GATE_PASS_TTL_SECONDS =
  (Number(process.env["GATE_PASS_TTL_HOURS"]) || 72) * 3600;

function secret(): string {
  // Random per-process when unset (logged loudly at boot), never a literal.
  return getGateSecret();
}

/** Signature over the fields a scanner trusts, including the expiry. */
export function signGatePass(
  profileId: number,
  employeeId: string,
  propertyId: number,
  exp: number,
): string {
  return createHmac("sha256", secret())
    .update(`${profileId}:${employeeId}:${propertyId}:${exp}`)
    .digest("hex")
    .slice(0, 16);
}

export function buildGatePassPayload(opts: {
  propertyId: number;
  employeeId: string;
  profileId: number;
  roomNumber: string;
  now?: number;
  ttlSeconds?: number;
}): { payload: string; signature: string; exp: number } {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const exp = now + (opts.ttlSeconds ?? GATE_PASS_TTL_SECONDS);
  const signature = signGatePass(
    opts.profileId,
    opts.employeeId,
    opts.propertyId,
    exp,
  );
  return {
    payload: `SUNRISE:GATE:P${opts.propertyId}:E${opts.employeeId}:PID${opts.profileId}:R${opts.roomNumber}:EXP${exp}:SIG${signature}`,
    signature,
    exp,
  };
}

export type GatePassCheck =
  | {
      ok: true;
      propertyId: number;
      employeeId: string;
      profileId: number;
    }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

/** Checks a SUNRISE:GATE: QR payload: fields, signature, then expiry. */
export function verifyGatePassPayload(
  payload: string,
  now: number = Math.floor(Date.now() / 1000),
): GatePassCheck {
  const parts = payload.trim().split(":");
  let propertyId = 0;
  let employeeId = "";
  let profileId = 0;
  let exp = 0;
  let sig = "";
  for (const part of parts.slice(2)) {
    if (part.startsWith("PID")) profileId = Number(part.slice(3));
    else if (part.startsWith("EXP")) exp = Number(part.slice(3));
    else if (part.startsWith("SIG")) sig = part.slice(3);
    else if (part.startsWith("P")) propertyId = Number(part.slice(1));
    else if (part.startsWith("E")) employeeId = part.slice(1);
  }
  if (!propertyId || !profileId || !employeeId || !exp || !sig) {
    return { ok: false, reason: "malformed" };
  }
  const expected = Buffer.from(
    signGatePass(profileId, employeeId, propertyId, exp),
  );
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: "bad_signature" };
  }
  if (exp < now) return { ok: false, reason: "expired" };
  return { ok: true, propertyId, employeeId, profileId };
}
