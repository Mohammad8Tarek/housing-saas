import { createHmac, timingSafeEqual } from "node:crypto";
import { getCsrfSecret } from "./secret.js";

/**
 * CSRF tokens.
 *
 * The token is an HMAC of the caller's session id, so it needs no storage and
 * follows the session: a new session (after login regenerates it) gets a new
 * token, and a stolen token is useless without the matching session cookie.
 *
 * This layer sits on top of, not instead of, the existing protections: the
 * session cookie is SameSite=Lax and the Origin allow-list already refuses
 * cross-site callers. It is what stops a same-site forgery and any browser that
 * does not honour SameSite.
 */

export function csrfTokenFor(sessionId: string | undefined): string {
  const sid = String(sessionId ?? "");
  return createHmac("sha256", getCsrfSecret())
    .update(`csrf:${sid}`)
    .digest("base64url");
}

export function verifyCsrfToken(
  sessionId: string | undefined,
  token: string | null | undefined,
): boolean {
  const sid = String(sessionId ?? "");
  const presented = String(token ?? "");
  if (!sid || !presented) return false;
  const expected = csrfTokenFor(sid);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(presented, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
