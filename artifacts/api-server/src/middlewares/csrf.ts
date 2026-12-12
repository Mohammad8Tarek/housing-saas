import type { Request, Response, NextFunction } from "express";
import { verifyCsrfToken } from "../lib/csrf.js";

/**
 * CSRF guard for state-changing requests.
 *
 * Only requests that are authenticated by the session cookie are checked. That
 * keeps every non-browser caller working untouched:
 *  - the employee portal's native app and any script authenticate with an
 *    X-Session-Id / Authorization header, not a cookie;
 *  - login, password reset and two-step verification run before a session
 *    exists, so there is nothing to bind a token to yet;
 *  - the HR webhook (x-api-key), the gate device webhook (x-device-key) and the
 *    public QR routes never carry a session at all.
 */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Paths (relative to the /api mount) that authenticate outside the session. */
const EXEMPT_PREFIXES = [
  "/public/",
  "/hr-sync",
  "/gate/device",
  "/health",
  "/ping",
  "/docs",
  // Sign-in, sign-out and recovery. A client can only hold a session here if it
  // already signed in, and it must always be able to sign in again, including
  // from a cached bundle that predates the token. Login CSRF stays covered by
  // SameSite=Lax and the origin allow-list.
  "/auth/",
  "/portal-auth/",
];

export const CSRF_HEADER = "x-csrf-token";

export function csrfProtection(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (SAFE_METHODS.has(String(req.method).toUpperCase())) {
    next();
    return;
  }

  // A request that proves itself with a header is not riding on a cookie.
  if (req.headers["x-session-id"] || req.headers["authorization"]) {
    next();
    return;
  }

  const path = req.path ?? "";
  if (EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    next();
    return;
  }

  const session = (req.session ?? {}) as unknown as Record<string, unknown>;
  const authenticated = Boolean(session["userId"] || session["portal"]);
  if (!authenticated) {
    // Nothing to protect yet: the request cannot act as a signed-in user.
    next();
    return;
  }

  const presented = req.headers[CSRF_HEADER];
  if (
    !verifyCsrfToken(
      (req as Request & { sessionID?: string }).sessionID,
      typeof presented === "string" ? presented : "",
    )
  ) {
    res.status(403).json({
      success: false,
      code: "CSRF_TOKEN_INVALID",
      message:
        "طلب غير موثوق: رمز الحماية مفقود أو غير صحيح / Missing or invalid CSRF token",
    });
    return;
  }

  next();
}
