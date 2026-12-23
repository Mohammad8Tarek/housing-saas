import type { NextFunction, Request, RequestHandler, Response } from "express";

/**
 * A write must say which property it is for.
 *
 * getTenantId falls back to the session's property when a request names none,
 * so a screen that forgot the parameter silently wrote into whatever property
 * the session happened to hold - which is how a hosting request created from
 * the Sandbox ended up in another property. Admin writes now have to name the
 * property; reads keep the fallback, and the portal resolves its own.
 */

const MUTATING = new Set(["POST", "PATCH", "PUT", "DELETE"]);

// Routes that authenticate by another means or resolve their own property:
// login/2fa/password, the resident portal, the gate and HR-sync API keys, the
// public room-service and survey endpoints, and platform licensing.
const SKIP_PREFIXES = [
  "/auth",
  "/portal-auth",
  "/portal-data",
  "/portal-",
  "/gate",
  "/hr-sync",
  "/bridge-credentials",
  "/room-service",
  "/public-surveys",
  "/public",
  "/licensing",
  "/healthz",
  "/ping",
];

export function requireExplicitPropertyForWrites(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!MUTATING.has(req.method)) return next();

    const path = req.path ?? "";
    if (SKIP_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
      return next();
    }

    const candidates = [
      req.query?.propertyId,
      (req.params as Record<string, unknown> | undefined)?.propertyId,
      (req.body as Record<string, unknown> | undefined)?.propertyId,
    ];
    const named = candidates
      .flat()
      .map((raw) => Number(raw))
      .some((n) => Number.isFinite(n) && n > 0);

    if (!named) {
      res.status(400).json({
        error: "معرّف الفندق مطلوب لهذه العملية",
        errorEn: "propertyId is required for this write",
        errorAr: "معرّف الفندق مطلوب لهذه العملية",
        code: "PROPERTY_REQUIRED",
      });
      return;
    }

    next();
  };
}
