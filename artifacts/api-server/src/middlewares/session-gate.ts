import type { NextFunction, Request, Response } from "express";
import { loadAuthUser } from "./permissions.js";

/**
 * Global gate for the admin API. Public and self-authenticating paths pass
 * through. Everything else needs a session AND a loaded auth user, so the
 * per-property scope check in loadAuthUser (requested property ids must be
 * the caller's own) runs for every route, not only those that remember to
 * call requireAuth or requirePermission.
 */
export function sessionGate(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Allow public room service endpoints
  if (req.path.startsWith("/public/")) return next();
  // Allow HR sync webhook endpoints that authenticate via x-api-key, and mock feed for testing
  if (
    req.path.startsWith("/hr-sync") &&
    (req.headers["x-api-key"] || req.path.startsWith("/hr-sync/mock-feed"))
  ) {
    return next();
  }
  // Allow gate routes which handle their own dual auth (admin session / portal session)
  if (req.path.startsWith("/gate")) return next();

  // The backup pull token is a machine credential that may only read a
  // database dump; routes/system-backup.ts verifies the value itself. Kept to
  // that path so nothing else can be reached with it.
  if (req.path.startsWith("/system/backups") && req.headers["x-backup-token"]) {
    return next();
  }

  // @ts-ignore
  if (!req.session?.userId) {
    res.status(401).json({
      success: false,
      message: "لم يتم تسجيل الدخول",
      messageEn: "Unauthorized",
    });
    return;
  }

  // The two-step setup endpoints must stay reachable while setup is pending,
  // and they read the session directly, so they skip the user load.
  if (req.path.startsWith("/auth/")) return next();

  loadAuthUser(req, res)
    .then((user) => {
      if (user) next();
    })
    .catch(next);
}
