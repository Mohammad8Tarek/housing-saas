import { createHash, timingSafeEqual } from "node:crypto";

export type BridgeKeyEntry = { propertyId: number; key: string };

/**
 * Hotek bridge credentials are bound to a property:
 * HOTEK_BRIDGE_SECRETS="1:secretForProperty1,2:secretForProperty2".
 * One legacy HOTEK_BRIDGE_SECRET is accepted only when
 * HOTEK_BRIDGE_PROPERTY_ID names its property. A secret with no property is
 * never trusted, since it would let a bridge claim any property.
 */
export function parseBridgeKeys(env: NodeJS.ProcessEnv): BridgeKeyEntry[] {
  const out: BridgeKeyEntry[] = [];
  for (const part of String(env["HOTEK_BRIDGE_SECRETS"] || "").split(",")) {
    const i = part.indexOf(":");
    if (i < 1) continue;
    const propertyId = Number(part.slice(0, i).trim());
    const key = part.slice(i + 1).trim();
    if (propertyId > 0 && key) out.push({ propertyId, key });
  }
  const legacy = String(env["HOTEK_BRIDGE_SECRET"] || "").trim();
  const legacyProp = Number(env["HOTEK_BRIDGE_PROPERTY_ID"]);
  if (legacy && legacyProp > 0)
    out.push({ propertyId: legacyProp, key: legacy });
  return out;
}

function digest(v: string): Buffer {
  return createHash("sha256").update(v).digest();
}

/**
 * The property a bridge may serve, or null to refuse. The bridge must name its
 * property, and its secret must be the one configured for that property.
 */
export function authenticateBridge(opts: {
  providedSecret: unknown;
  requestedPropertyId: number;
  env: NodeJS.ProcessEnv;
}): number | null {
  const requested = Number(opts.requestedPropertyId) || 0;
  if (!requested || typeof opts.providedSecret !== "string") return null;
  const provided = digest(opts.providedSecret);
  let ok = false;
  for (const k of parseBridgeKeys(opts.env)) {
    // Check every entry so timing does not reveal which one matched.
    const match = timingSafeEqual(provided, digest(k.key));
    if (match && k.propertyId === requested) ok = true;
  }
  return ok ? requested : null;
}
