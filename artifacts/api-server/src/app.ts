/**
 * api-server/src/app.ts — Express Application
 *
 * Fixes:
 * 1. Correct Initialization: 'app' is defined BEFORE usage.
 * 2. Middleware Ordering: Sanitize and Security middlewares are placed before routes.
 * 3. Error Handling: Global handler for all async errors.
 */

import { setSessionStore } from "./lib/session-store-ref.js";
import "./env.js";
import { readFileSync } from "node:fs";
import express, { type Express, type Request } from "express";
import cors from "cors";
import compression from "compression";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { setWsSessionStore } from "./lib/websocket.js";
import pinoHttp from "pino-http";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";
import { parseAllowedOrigins, isOriginAllowed } from "./lib/cors-origins.js";
import { apiRateLimit } from "./middlewares/rate-limit.js";
import { auditLogMiddleware } from "./middlewares/audit-log.js";
import { sanitizeDates } from "./middlewares/sanitize-date.js";
import { securityHeadersMiddleware } from "./middlewares/security-headers.js";
import { csrfProtection } from "./middlewares/csrf.js";
import { getSessionSecret, resolveBootSecrets } from "./lib/secret.js";
import { pool } from "@workspace/db";
// @sentry/node imported dynamically below to prevent crash if not installed
import {
  broadcastSyncAll,
  broadcastSyncEverywhere,
  broadcastToProperty,
  broadcastDataUpdatedAll,
  type WsModule,
  type WsAction,
} from "./lib/websocket.js";
import { setupSwagger } from "./lib/swagger.js";
import {
  errorHandler,
  hideDatabaseErrors,
  notFoundHandler,
} from "./middlewares/error-handler.js";
import { clearReportDatasetCache } from "./lib/report-datasets.js";

// 1. تعريف الـ Express instance أولاً ✅
const app: Express = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

// تمكين ضغط البيانات (Gzip/Brotli) لتسريع استجابة السيرفر وتخفيض حجم البيانات
app.use(
  compression({
    threshold: 1024, // ضغط أي رد أكبر من 1KB
  }),
);

// 2. إعداد الـ Logging
app.use(
  pinoHttp({
    logger: logger as any,
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
    autoLogging: {
      ignore: (req) => {
        return (
          req.url?.includes("/health") || req.url?.includes("/notifications")
        );
      },
    },
    customLogLevel: (req, res) => {
      if (res.statusCode >= 500) return "error";
      if (res.statusCode >= 400) return "warn";
      return "info";
    },
    errorKey: "error",
  }),
);

// 3. إعداد الـ CORS
const allowList = parseAllowedOrigins(process.env);
if (allowList.length === 0 && process.env["NODE_ENV"] === "production") {
  logger.warn(
    "FRONTEND_ORIGINS is empty: browser requests from other origins will be refused.",
  );
}

app.use(
  cors({
    origin(origin, cb) {
      // Refuse by leaving the header off rather than throwing: an unhandled
      // CORS error used to surface as a 500 "Internal server error".
      cb(null, isOriginAllowed(origin, allowList, process.env));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "X-Session-Id",
    ],
  }),
);

// A browser on an origin that is not on the list gets a clear 403 instead of a
// server error. Requests without an Origin header (native apps, curl, the
// device bridges) are untouched.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !isOriginAllowed(origin, allowList, process.env)) {
    res
      .status(403)
      .json({
        success: false,
        message: "Origin not allowed",
        messageAr: "المصدر غير مسموح",
      });
    return;
  }
  next();
});

// Security headers for every response, including /healthz and /api/healthz,
// which are registered before the /api middleware chain below.
app.use(securityHeadersMiddleware);

// 4. الـ Body Parsers
app.use(hideDatabaseErrors);
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// 4.1. Custom JSON replacer لمعالجة Date objects بشكل آمن
app.set("json replacer", (key: string, value: any) => {
  if (value instanceof Date && typeof value.toISOString === "function") {
    return value.toISOString();
  }
  return value;
});

// 5. استخدام الـ Date Sanitizer بعد تعريف الـ app وقبل الـ Routes ✅
app.use("/api", sanitizeDates);

// The deployment-scoped values the platform gives the container, allow-listed
// by name. None of them is a secret; they are here so a deploy can be told
// apart from the one before it without a build-time marker.
function deploymentVars(): Record<string, string | null> {
  const keys = [
    "RAILWAY_DEPLOYMENT_ID",
    "RAILWAY_REPLICA_ID",
    "RAILWAY_SERVICE_NAME",
    "RAILWAY_ENVIRONMENT_NAME",
    "RAILWAY_GIT_COMMIT_SHA",
    "RAILWAY_GIT_BRANCH",
    "RAILWAY_PROJECT_NAME",
  ];
  const out: Record<string, string | null> = {};
  for (const key of keys) {
    out[key.replace(/^RAILWAY_/, "").toLowerCase()] = process.env[key] ?? null;
  }
  return out;
}

function readBuildInfo(): { commit: string; builtAt: string } | null {
  try {
    const raw = readFileSync(
      new URL("./build-info.json", import.meta.url),
      "utf-8",
    );
    const parsed = JSON.parse(raw) as { commit?: string; builtAt?: string };
    if (!parsed.commit) return null;
    return { commit: parsed.commit, builtAt: parsed.builtAt ?? "" };
  } catch {
    return null;
  }
}

// 5.5. Health Checks and Utilities
app.get("/healthz", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.get("/api/healthz", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    // Build marker: which commit this container is actually running. It is
    // written by build.mjs from the checkout that was compiled, so it cannot
    // drift from the code the way a service-level variable did. When the build
    // had no checkout to read, no marker is reported at all - a stale sha is
    // worse than none.
    const info = readBuildInfo();
    // The compiled-in marker wins; the platform's per-deployment commit is the
    // fallback. Both were checked against a live deploy, and the platform value
    // follows the deploy - the earlier "stale" sha came from two containers
    // answering during a rollout, not from a pinned variable.
    const build = info?.commit ?? process.env["RAILWAY_GIT_COMMIT_SHA"] ?? null;
    res.json({
      status: "ok",
      build: build ? build.slice(0, 7) : null,
      builtAt: info ? info.builtAt : null,
      deploy: deploymentVars(),
    });
  } catch {
    // Railway healthchecks will kill the container if we return 503.
    // If the DB is temporarily unreachable due to internal DNS delays, we want to stay alive.
    res
      .status(200)
      .json({
        status: "error",
        message: "Database temporarily unreachable",
        messageAr: "قاعدة البيانات غير متاحة مؤقتاً",
      });
  }
});

app.get("/api/ping", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

// 6. إعداد الـ Session
// How long a signed-in session lasts. Someone working in this all day should
// not be sent back to the login screen mid-task, so the session lasts a working
// day (12 hours) and the cookie is rolling, so any request pushes it out again.
// A shorter SESSION_TIMEOUT_MS left in the environment from earlier tuning is
// what logged people out every 15 minutes, so anything under 8 hours is ignored
// unless SESSION_TIMEOUT_ALLOW_SHORT=true says the short one is deliberate.
const SESSION_TIMEOUT_MS = (() => {
  const WORKING_DAY_MS = 12 * 60 * 60 * 1000;
  const raw = parseInt(process.env["SESSION_TIMEOUT_MS"] ?? "", 10);
  if (!Number.isFinite(raw) || raw <= 0) return WORKING_DAY_MS;
  if (process.env["SESSION_TIMEOUT_ALLOW_SHORT"] === "true") return raw;
  return Math.max(raw, 8 * 60 * 60 * 1000);
})();
const sessionStoreType = (
  process.env["SESSION_STORE"] ?? "memory"
).toLowerCase();
let sessionStore: session.Store;

if (sessionStoreType === "postgresql") {
  try {
    const PgSessionStore = connectPgSimple(session);
    sessionStore = new PgSessionStore({
      pool,
      tableName: process.env["SESSION_TABLE"] ?? "user_sessions",
      createTableIfMissing: false,
      pruneSessionInterval: 15 * 60,
      ttl: SESSION_TIMEOUT_MS / 1000,
      disableTouch: false,
    }) as unknown as session.Store;
  } catch (err) {
    console.error(
      "[Session] Failed to init PostgreSQL store, falling back to MemoryStore:",
      err,
    );
    sessionStore = new session.MemoryStore();
  }
} else {
  sessionStore = new session.MemoryStore();
}

setSessionStore(sessionStore);

const isProduction = process.env["NODE_ENV"] === "production";

// WebSocket upgrades authenticate against the same store as HTTP requests
setWsSessionStore(sessionStore as any);

// Boot-time secrets: a missing SESSION_SECRET / WS_TOKEN_SECRET / GATE_SECRET
// becomes a random per-process value with a loud log line, never a literal
// that anyone reading the source could forge.
resolveBootSecrets();

const sessionMiddleware = session({
  name: "sunrise.sid",
  secret: getSessionSecret(),
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    path: "/",
    httpOnly: true,
    // Secure unless explicitly switched off: a production cookie that can
    // travel over plain HTTP is the one thing this flag must not default to.
    secure:
      process.env["COOKIE_SECURE"] !== undefined
        ? process.env["COOKIE_SECURE"] === "true"
        : isProduction,
    sameSite: "lax",
    maxAge: SESSION_TIMEOUT_MS,
  },
});

app.use((req, res, next) => {
  if (
    req.path === "/api/ping" ||
    req.path === "/api/healthz" ||
    req.path === "/healthz"
  ) {
    return next();
  }
  return sessionMiddleware(req, res, () => {
    // If session already restored by cookie, proceed
    if ((req.session as any)?.userId || (req.session as any)?.portal) {
      return next();
    }

    // Fallback: Check X-Session-Id header or Authorization header
    const rawSid = (req.headers["x-session-id"] ||
      req.headers["authorization"]?.replace(/^Bearer\s+/i, "")) as
      | string
      | undefined;
    let xSid = typeof rawSid === "string" ? rawSid.trim() : "";

    if (
      !xSid ||
      xSid === "undefined" ||
      xSid === "null" ||
      xSid === "session_active"
    ) {
      return next();
    }

    // Strip signed cookie prefix if passed
    if (xSid.startsWith("s%3A") || xSid.startsWith("s:")) {
      const decoded = decodeURIComponent(xSid).slice(2);
      const dotIndex = decoded.indexOf(".");
      if (dotIndex > 0) {
        xSid = decoded.slice(0, dotIndex);
      }
    }

    if (sessionStore && typeof sessionStore.get === "function") {
      sessionStore.get(xSid, (err, storedSess) => {
        // Only the employee portal's native app (Capacitor, no cookie jar)
        // may present its session by header. Admin sessions are cookie-only,
        // so a leaked admin session id in storage or a log is useless.
        if (!err && storedSess && (storedSess as any).portal) {
          Object.assign(req.session, storedSess);
          (req as any).sessionID = xSid;
        }
        next();
      });
    } else {
      next();
    }
  });
});

// 7. الـ API Routes والـ Middlewares الخاصة بها
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const GLOBAL_SYNC_PATHS = [
  "/users",
  "/properties",
  "/settings",
  "/lookup-values",
  "/lookup_values",
];

function collectSyncPropertyIds(req: Request): number[] {
  const ids = new Set<number>();
  const candidates = [
    (req.query as any)?.propertyId,
    (req.body as any)?.propertyId,
    (req.session as any)?.propertyId,
    (req.session as any)?.portal?.propertyId,
  ];

  for (const value of candidates) {
    const id = Number(value);
    if (Number.isFinite(id) && id > 0) ids.add(id);
  }

  const propertyIds = (req.body as any)?.propertyIds;
  if (Array.isArray(propertyIds)) {
    for (const value of propertyIds) {
      const id = Number(value);
      if (Number.isFinite(id) && id > 0) ids.add(id);
    }
  }

  return [...ids];
}

function detectRouteModule(path: string): WsModule | null {
  if (path.startsWith("/assignments")) return "accommodation";
  if (path.startsWith("/reservations")) return "reservations";
  if (
    path.startsWith("/rooms") ||
    path.startsWith("/buildings") ||
    path.startsWith("/floors")
  )
    return "housing";
  if (path.startsWith("/profiles")) return "profiles";
  if (path.startsWith("/maintenance")) return "maintenance";
  if (path.startsWith("/housekeeping")) return "housekeeping";
  if (path.startsWith("/hostings") || path.startsWith("/hosting-requests"))
    return "hosting-requests";
  if (path.startsWith("/room-inventory")) return "housing";
  if (path.startsWith("/workers")) return "workers";
  if (path.startsWith("/evaluations")) return "evaluations";
  if (path.startsWith("/activities")) return "activities";
  if (path.startsWith("/users")) return "users";
  if (
    path.startsWith("/settings") ||
    path.startsWith("/lookup-values") ||
    path.startsWith("/lookup_values")
  )
    return "settings";
  if (path.startsWith("/properties")) return "properties";
  return null;
}

function detectAction(method: string): WsAction {
  switch (method) {
    case "POST":
      return "created";
    case "PUT":
    case "PATCH":
      return "updated";
    case "DELETE":
      return "deleted";
    default:
      return "sync";
  }
}

app.use("/api", (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method)) return next();

  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 400) return;

    const module = detectRouteModule(req.path);
    const action = detectAction(req.method);
    const shouldGlobalSync = GLOBAL_SYNC_PATHS.some((path) =>
      req.path.startsWith(path),
    );
    const propertyIds = collectSyncPropertyIds(req);

    // 1. If property is known and module detected: Send targeted update to that property only!
    if (module && propertyIds.length > 0) {
      for (const propertyId of propertyIds) {
        broadcastToProperty(propertyId, {
          module,
          action,
        });
      }
      return;
    }

    // 2. If global setting/user changed or property is unknown:
    if (shouldGlobalSync || propertyIds.length === 0) {
      if (module) {
        // Send module-targeted invalidation to all clients without nuclear full-refetch
        broadcastDataUpdatedAll(module, action);
      } else {
        broadcastSyncEverywhere();
      }
      return;
    }

    // 3. Fallback: Broadcast property sync
    for (const propertyId of propertyIds) {
      broadcastSyncAll(propertyId);
    }
  });

  next();
});

// منع تخزين الكاش للبيانات الديناميكية الخاصة بالـ API لضمان استرجاع أحدث البيانات دوماً
app.use("/api", (_req, res, next) => {
  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate",
  );
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
});

// Last activity time of signed-in sessions (saved at most once a minute).
app.use("/api", (req, _res, next) => {
  const s = req.session as any;
  if (s?.userId && Date.now() - Number(s.lastSeenAt ?? 0) > 60_000) {
    s.lastSeenAt = Date.now();
  }
  next();
});

app.use("/api", apiRateLimit);
app.use("/api", auditLogMiddleware);

// Setup Swagger UI at /api/docs
setupSwagger(app);

// Any write may change report data: drop the cached report lists once it succeeds.
app.use("/api", (req, res, next) => {
  if (
    req.method !== "GET" &&
    req.method !== "HEAD" &&
    req.method !== "OPTIONS"
  ) {
    res.on("finish", () => {
      if (res.statusCode < 400) clearReportDatasetCache();
    });
  }
  next();
});
app.use("/api", csrfProtection);
app.use("/api", router);

// 8. معالجة المسارات غير الموجودة (404) — bilingual
app.use(notFoundHandler);

// 9. الـ Global Error Handler (يجب أن يكون في النهاية)
// ZodError from validate() → bilingual HTTP 400; other errors → status or 500.
app.use(errorHandler);

export default app;
