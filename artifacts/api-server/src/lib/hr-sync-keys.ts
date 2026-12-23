import { timingSafeEqual } from "node:crypto";

export type HrKeyEntry = { propertyId: number; key: string };

/**
 * HR webhook keys are bound to a property. Configure them as
 * HR_SYNC_API_KEYS="1:keyForProperty1,2:keyForProperty2".
 * A single legacy HR_SYNC_API_KEY is accepted only when
 * HR_SYNC_API_KEY_PROPERTY_ID says which property it belongs to. A key with
 * no property is never trusted, because it could write into any property.
 */
export function parseHrKeys(env: NodeJS.ProcessEnv): HrKeyEntry[] {
  const out: HrKeyEntry[] = [];
  for (const part of String(env["HR_SYNC_API_KEYS"] || "").split(",")) {
    const i = part.indexOf(":");
    if (i < 1) continue;
    const propertyId = Number(part.slice(0, i).trim());
    const key = part.slice(i + 1).trim();
    if (propertyId > 0 && key) out.push({ propertyId, key });
  }
  const legacyKey = String(env["HR_SYNC_API_KEY"] || "").trim();
  const legacyProp = Number(env["HR_SYNC_API_KEY_PROPERTY_ID"]);
  if (legacyKey && legacyProp > 0) {
    out.push({ propertyId: legacyProp, key: legacyKey });
  }
  return out;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type HrAuthResult =
  | { ok: true; propertyId: number }
  | { ok: false; status: number; error: string; errorEn?: string };

/**
 * Decides which property an x-api-key request may act on. The property comes
 * from the key. A request that names a different property is refused.
 */
export function resolveHrWebhookProperty(opts: {
  providedKey: unknown;
  requestedPropertyId: number;
  env: NodeJS.ProcessEnv;
}): HrAuthResult {
  const { env } = opts;
  const requested = Number(opts.requestedPropertyId) || 0;
  const keys = parseHrKeys(env);

  if (keys.length === 0) {
    if (env["NODE_ENV"] === "production") {
      return {
        ok: false,
        status: 403,
        error:
          "HR_SYNC_API_KEYS not configured: webhook access denied in production",
      };
    }
    if (!requested) {
      return {
        ok: false,
        status: 400,
        error: "معرّف العقار مطلوب",
        errorEn: "propertyId required",
      };
    }
    return { ok: true, propertyId: requested };
  }

  const provided = String(
    Array.isArray(opts.providedKey)
      ? opts.providedKey[0]
      : (opts.providedKey ?? ""),
  ).trim();
  let matched: number | null = null;
  for (const k of keys) {
    // No early exit, so timing does not reveal which entry matched.
    if (safeEqual(provided, k.key) && matched === null) matched = k.propertyId;
  }
  if (matched === null) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  if (requested && requested !== matched) {
    return {
      ok: false,
      status: 403,
      error: "This key is not valid for that property",
    };
  }
  return { ok: true, propertyId: matched };
}
