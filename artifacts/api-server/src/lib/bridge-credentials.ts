import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { pool } from "@workspace/db";
import { logger } from "./logger.js";

/**
 * Hotek PMS bridge credentials.
 *
 * The bridge is one physical PC per property. It used to authenticate with a
 * single shared secret (defaulting to SESSION_SECRET) and to take the property
 * from the URL with a default of property 1, so one leaked secret could reach
 * every property's PMS data. Credentials are now issued PER PROPERTY, stored
 * hashed, and revocable:
 *
 *   • public.bridge_credentials holds one row per issued secret, bound to a
 *     property, with revoked_at for revocation. The plaintext is shown once at
 *     issue time and never stored.
 *   • HOTEK_BRIDGE_SECRETS="7:secret,9:secret" remains as an explicit
 *     property-bound bootstrap (the demo property uses it), and a secret with
 *     no property is never trusted.
 *   • Nothing falls back to SESSION_SECRET, and nothing defaults the property
 *     to 1. A bridge that does not name its property is refused.
 */

export type BridgeCredentialRow = {
  id: number;
  propertyId: number;
  label: string;
  secretHash: string;
  revokedAt: Date | string | null;
};

const HASH_BYTES = 32;

export function hashBridgeSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** A fresh, high-entropy bridge secret. Shown to the operator once. */
export function generateBridgeSecret(): string {
  return `hk_${randomBytes(HASH_BYTES).toString("base64url")}`;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/**
 * Pure check: the id of the live credential of `propertyId` that matches the
 * provided secret, or null. A credential of another property never matches,
 * and a revoked one never matches, whatever the secret.
 */
export function matchBridgeCredential(
  rows: BridgeCredentialRow[],
  propertyId: number,
  providedSecret: unknown,
): number | null {
  const requested = Number(propertyId) || 0;
  if (!requested || typeof providedSecret !== "string" || !providedSecret)
    return null;
  const provided = digest(providedSecret);
  let matched: number | null = null;
  // Check every row so timing does not reveal which one matched.
  for (const row of rows) {
    let same = false;
    try {
      same = timingSafeEqual(provided, Buffer.from(row.secretHash, "hex"));
    } catch {
      same = false;
    }
    const live = !row.revokedAt;
    if (same && live && Number(row.propertyId) === requested) {
      matched = row.id;
    }
  }
  return matched;
}

/**
 * Database-backed authentication: is this secret a live credential of this
 * property? Fails closed — a missing table, a query error or an unknown secret
 * all mean "no".
 */
export async function authenticateBridgeInDb(opts: {
  propertyId: number;
  providedSecret: unknown;
}): Promise<boolean> {
  const propertyId = Number(opts.propertyId) || 0;
  if (!propertyId || typeof opts.providedSecret !== "string") return false;
  if (!opts.providedSecret) return false;

  try {
    const { rows } = await pool.query(
      `SELECT id, property_id, label, secret_hash, revoked_at
         FROM public.bridge_credentials
        WHERE property_id = $1`,
      [propertyId],
    );
    const matched = matchBridgeCredential(
      rows.map((r: any) => ({
        id: Number(r.id),
        propertyId: Number(r.property_id),
        label: r.label,
        secretHash: r.secret_hash,
        revokedAt: r.revoked_at ?? null,
      })),
      propertyId,
      opts.providedSecret,
    );
    if (!matched) return false;
    await pool.query(
      `UPDATE public.bridge_credentials SET last_used_at = now() WHERE id = $1`,
      [matched],
    );
    return true;
  } catch (err: any) {
    logger.error(
      { err },
      "[bridge-credentials] verification failed — refusing the bridge",
    );
    return false;
  }
}

/**
 * Startup guard for the tunnel listener. Refuses the old shared-secret shape:
 * a legacy HOTEK_BRIDGE_SECRET that is the session secret, or one that does not
 * name the property it serves. Throwing here stops the process rather than
 * leaving a bridge that can reach any property.
 */
export function assertBridgeEnvSafe(env: NodeJS.ProcessEnv): void {
  const legacy = String(env["HOTEK_BRIDGE_SECRET"] || "").trim();
  if (!legacy) return;

  const sessionSecret = String(env["SESSION_SECRET"] || "").trim();
  if (sessionSecret && legacy === sessionSecret) {
    throw new Error(
      "HOTEK_BRIDGE_SECRET must not be the SESSION_SECRET. Issue a bridge credential per property instead.",
    );
  }

  const propertyId = Number(env["HOTEK_BRIDGE_PROPERTY_ID"]);
  if (!(propertyId > 0)) {
    throw new Error(
      "HOTEK_BRIDGE_SECRET is set without HOTEK_BRIDGE_PROPERTY_ID. A bridge must name the property it serves.",
    );
  }
}

/** Issue a credential. The plaintext secret is returned once, never stored. */
export async function issueBridgeCredential(opts: {
  propertyId: number;
  label?: string;
  createdBy?: string | null;
}): Promise<{ id: number; propertyId: number; label: string; secret: string }> {
  const propertyId = Number(opts.propertyId) || 0;
  if (!propertyId) throw new Error("propertyId is required");
  const label = String(opts.label || "default").trim() || "default";
  const secret = generateBridgeSecret();
  const { rows } = await pool.query(
    `INSERT INTO public.bridge_credentials
       (property_id, label, secret_hash, secret_prefix, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, property_id, label`,
    [
      propertyId,
      label,
      hashBridgeSecret(secret),
      secret.slice(0, 10),
      opts.createdBy ?? null,
    ],
  );
  return {
    id: Number(rows[0].id),
    propertyId: Number(rows[0].property_id),
    label: rows[0].label,
    secret,
  };
}

/** Revoke a credential. Returns false when it does not exist or was revoked. */
export async function revokeBridgeCredential(id: number): Promise<boolean> {
  const credentialId = Number(id) || 0;
  if (!credentialId) return false;
  const { rowCount } = await pool.query(
    `UPDATE public.bridge_credentials
        SET revoked_at = now()
      WHERE id = $1 AND revoked_at IS NULL`,
    [credentialId],
  );
  return (rowCount ?? 0) > 0;
}

export async function listBridgeCredentials(propertyId?: number) {
  const scoped = Number(propertyId) || 0;
  const { rows } = await pool.query(
    `SELECT c.id, c.property_id, c.label, c.secret_prefix, c.created_by,
            c.created_at, c.last_used_at, c.revoked_at, p.name AS property_name
       FROM public.bridge_credentials c
       LEFT JOIN public.properties p ON p.id = c.property_id
      ${scoped ? "WHERE c.property_id = $1" : ""}
      ORDER BY c.created_at DESC`,
    scoped ? [scoped] : [],
  );
  return rows;
}
