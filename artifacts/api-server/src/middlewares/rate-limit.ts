/**
 * middlewares/rate-limit.ts
 *
 * الإضافات:
 * 1. resetLoginAttempts() — تُستدعى بعد نجاح الدخول
 * 2. تنظيف دوري للـ store
 * 3. Redis integration for distributed rate limiting across instances
 */

import type { Request, Response, NextFunction } from "express";
import { getRedisConnection } from "@workspace/queue";
import { logger } from "../lib/logger.js";

interface StoreEntry {
  count: number;
  resetTime: number;
  blocked?: boolean;
}
const store = new Map<string, StoreEntry>();

// تنظيف كل 5 دقائق مع cleanup على shutdown
const cleanupInterval = setInterval(
  () => {
    const now = Date.now();
    for (const [key, val] of store.entries()) {
      if (val.resetTime < now) store.delete(key);
    }
  },
  5 * 60 * 1000,
);

export function clearRateLimitStore(): void {
  clearInterval(cleanupInterval);
  store.clear();
}

function getIp(req: Request): string {
  return req.ip ?? req.socket?.remoteAddress ?? "unknown";
}

/**
 * Login rate-limit key: per IP *and* per submitted identifier.
 *
 * Staff housing shares one NAT/Wi-Fi public IP, so an IP-only key let a handful
 * of residents' failed logins lock out the whole building. Keying by
 * IP+identifier gives each account its own small budget; per-account brute
 * force is still stopped by the account-lockout in the login handlers, and
 * volumetric abuse from one IP by the global apiRateLimit.
 */
export function loginAttemptKey(prefix: string, req: Request): string {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const raw =
    body.profileId ??
    body.employeeId ??
    body.username ??
    body.email ??
    body.identifier ??
    body.phone ??
    "?";
  const id = String(raw).trim().toLowerCase().slice(0, 80) || "?";
  return `${prefix}:${getIp(req)}:${id}`;
}

const EXEMPT_PATHS = [
  /^\/api\/health/,
  /^\/api\/notifications/,
  /^\/api\/auth\/me/,
  /^\/api\/portal-notifications/,
  /^\/api\/activity-logs/,
];

function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  message?: string;
  /** The same sentence in Arabic: the screen shows this one. */
  messageAr?: string;
  keyFn?: (req: Request) => string;
}) {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    // Exempt background polling and health check routes
    if (EXEMPT_PATHS.some((p) => p.test(req.originalUrl || req.path))) {
      next();
      return;
    }

    const key = opts.keyFn ? opts.keyFn(req) : getIp(req);
    const now = Date.now();
    const redis = getRedisConnection();

    if (redis) {
      try {
        const redisKey = `ratelimit:${key}`;
        // Increment the key
        const currentCount = await redis.incr(redisKey);

        // If it's the first request in the window, set the expiry
        if (currentCount === 1) {
          await redis.pexpire(redisKey, opts.windowMs);
        } else {
          // If the key has no expiry (shouldn't happen, but just in case), set it
          const ttl = await redis.pttl(redisKey);
          if (ttl === -1) {
            await redis.pexpire(redisKey, opts.windowMs);
          }
        }

        if (currentCount > opts.max) {
          const ttl = await redis.pttl(redisKey);
          const retryAfter = Math.ceil(ttl / 1000);
          res.set("Retry-After", String(Math.max(1, retryAfter)));
          res.status(429).json({
            error: opts.message ?? "Too many requests.",
            errorAr: opts.messageAr,
            retryAfter: Math.max(1, retryAfter),
          });
          return;
        }

        next();
        return;
      } catch (err) {
        // Fallback to in-memory if Redis errors out
        logger.warn({ err }, "Redis rate limit failed, falling back to memory");
      }
    }

    // In-Memory Fallback
    const entry = store.get(key);

    if (!entry || entry.resetTime < now) {
      store.set(key, { count: 1, resetTime: now + opts.windowMs });
      next();
      return;
    }

    entry.count++;
    if (entry.count > opts.max) {
      const retryAfter = Math.ceil((entry.resetTime - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      res.status(429).json({
        error: opts.message ?? "Too many requests.",
        errorAr: opts.messageAr,
        retryAfter,
      });
      return;
    }

    next();
  };
}

export const loginRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many login attempts. Try again after 15 minutes.",
  messageAr: "محاولات دخول كثيرة. أعد المحاولة بعد 15 دقيقة.",
  keyFn: (req) => loginAttemptKey("login", req),
});

export const portalLoginRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message:
    "Too many profile portal login attempts. Try again after 15 minutes.",
  keyFn: (req) => loginAttemptKey("portal_login", req),
});

export const apiRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 5000, // Generous quota of 5000 requests / minute
  keyFn: (req) => {
    const userId = (req as any).authUser?.id ?? (req.session as any)?.userId;
    return userId ? `api:user:${userId}` : `api:ip:${getIp(req)}`;
  },
});

// Public door-QR endpoints (no login). Residents of one building often share a
// NAT address, so the per-IP budget is generous; the per-room budget is what
// stops a flood of tickets for a single room.
function roomKey(req: Request): string {
  const q = (req.query ?? {}) as Record<string, unknown>;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const p = Number(b.propertyId ?? q.propertyId ?? q.p) || 0;
  const r = Number(b.roomId ?? q.roomId ?? q.r) || 0;
  return `${p}:${r}`;
}

export const publicRoomInfoRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: "Too many requests. Please try again shortly.",
  messageAr: "طلبات كثيرة. أعد المحاولة بعد قليل.",
  keyFn: (req) => `room_info:ip:${getIp(req)}`,
});

export const publicRoomRequestIpRateLimit = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 30,
  message: "Too many service requests from this network. Try again later.",
  messageAr: "طلبات خدمة كثيرة من هذه الشبكة. أعد المحاولة لاحقاً.",
  keyFn: (req) => `room_req:ip:${getIp(req)}`,
});

export const publicRoomRequestRoomRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many requests for this room. Try again later.",
  messageAr: "طلبات كثيرة على هذه الغرفة. أعد المحاولة لاحقاً.",
  keyFn: (req) => `room_req:room:${roomKey(req)}`,
});

export const changePasswordRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 5,
  message: "Too many password change attempts. Try again after 1 minute.",
  messageAr: "محاولات تغيير كلمة مرور كثيرة. أعد المحاولة بعد دقيقة.",
  keyFn: (req) =>
    `change_pw:${getIp(req)}:${(req.session as any)?.userId ?? "anon"}`,
});

// Forgot-password is an unauthenticated auth endpoint: without a budget an
// attacker can hammer OTP requests and code guesses from one address.
export const passwordResetRateLimit = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many password reset attempts. Try again after 15 minutes.",
  messageAr:
    "محاولات إعادة تعيين كلمة المرور كثيرة. أعد المحاولة بعد 15 دقيقة.",
  keyFn: (req) => loginAttemptKey("password_reset", req),
});
export const portalRateLimit = createRateLimiter({
  windowMs: 60 * 1000,
  max: 200,
  message: "Too many portal requests.",
  messageAr: "طلبات كثيرة على البوابة.",
  keyFn: (req) => {
    const empId = (req.session as any)?.portal?.profileId;
    return empId ? `portal:emp:${empId}` : `portal:ip:${getIp(req)}`;
  },
});

/**
 * resetLoginAttempts — يمسح عداد login بعد نجاح الدخول.
 */
export async function resetLoginAttempts(req: Request): Promise<void> {
  const key = loginAttemptKey("login", req);

  const redis = getRedisConnection();
  if (redis) {
    try {
      await redis.del(`ratelimit:${key}`);
    } catch (err) {
      logger.warn({ err }, "Failed to clear Redis rate limit on login success");
    }
  }

  store.delete(key);
}
