/**
 * ✅ FINAL PRODUCTION INDEX.TS (FIXED & OPTIMIZED)
 * Location: api-server/src/index.ts
 */

import "./env.js";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import v8 from "node:v8";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ==========================================
// ✅ ENV LOADER (Safe loading from multiple levels)
// ==========================================
function loadEnvFile(filePath: string): void {
  if (!existsSync(filePath)) return;

  const raw = readFileSync(filePath, "utf-8");

  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;

    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed
      .slice(eqIdx + 1)
      .trim()
      .replace(/^(["'`])(.*)\1$/, "$2");

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

// تحميل ملفات الـ .env من المسارات المحتملة
loadEnvFile(resolve(__dirname, "..", ".env"));
loadEnvFile(resolve(__dirname, "..", "..", ".env"));
loadEnvFile(resolve(__dirname, "..", "..", "..", ".env"));

// Sentry init removed to prevent any crash

// ==========================================
// ✅ ENV VALIDATION
// ==========================================
function requireEnv(name: string): string {
  const val = process.env[name];
  if (!val) {
    console.error(`❌ Missing required environment variable: ${name}`);
    process.exit(1);
  }
  return val;
}

const PORT = 4000;
const DATABASE_URL = requireEnv("DATABASE_URL"); //
const SESSION_SECRET = requireEnv("SESSION_SECRET"); //
// Dedicated secret for WebSocket tokens. No fallback to SESSION_SECRET.
// Signs gate pass QR codes. No built-in default.
requireEnv("GATE_SECRET");
const WS_TOKEN_SECRET = requireEnv("WS_TOKEN_SECRET");
if (WS_TOKEN_SECRET === SESSION_SECRET) {
  console.warn(
    "⚠️ WS_TOKEN_SECRET equals SESSION_SECRET. Use a different random value.",
  );
}
if (
  !process.env["HOTEK_BRIDGE_SECRETS"] &&
  !process.env["HOTEK_BRIDGE_SECRET"]
) {
  console.warn(
    "⚠️ No Hotek bridge secrets are set: Hotek bridge connections are refused.",
  );
}

// Hotek Encoder (optional - loaded on demand)
const HOTEK_ENCODER_HOST = process.env.HOTEK_ENCODER_HOST || "127.0.0.1";
const HOTEK_ENCODER_PORT = process.env.HOTEK_ENCODER_PORT || "5000";

// ==========================================
// ✅ IMPORTS (Must be after Env Loading)
// ==========================================
import { createServer } from "node:http";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { initWebSocket, closeWebSocket } from "./lib/websocket.js";
import { assertBridgeEnvSafe } from "./lib/bridge-credentials.js";
import {
  runSchemaMigrations,
  runPostMigrationTasks,
  bootstrapSchemaIfEmpty,
} from "./lib/migrations/index.js";
import { runAutoSeeder } from "./lib/seeder.js";
import { separateHotels } from "./lib/migrations/separate-hotels.js";
import {
  pool,
  healthCheck,
  warmupPool,
  prewarmSchemaCache,
} from "@workspace/db";
import { startAllPmsServers } from "./lib/pms-server.js";
import { startAllWorkers, shutdownQueue } from "@workspace/queue";
import { writeQueuedLog } from "./lib/activity-logger.js";

// ==========================================
// ✅ SERVER INIT (Plain HTTP on PORT)
// ==========================================
const server = createServer(app);
server.headersTimeout = Number(
  process.env["SERVER_HEADERS_TIMEOUT_MS"] ?? 66_000,
);
server.requestTimeout = Number(
  process.env["SERVER_REQUEST_TIMEOUT_MS"] ?? 120_000,
);
server.keepAliveTimeout = Number(
  process.env["SERVER_KEEP_ALIVE_TIMEOUT_MS"] ?? 65_000,
);
server.maxHeadersCount = Number(process.env["SERVER_MAX_HEADERS_COUNT"] ?? 100);

try {
  // Refuse to open the Hotek tunnel with the old shared-secret shape (a secret
  // that is the session secret, or one that does not name its property).
  try {
    assertBridgeEnvSafe(process.env);
  } catch (err: any) {
    logger.error(
      { err },
      "[bridge] unsafe bridge configuration — refusing to start the tunnel",
    );
    throw err;
  }
  initWebSocket(server);
} catch (err) {
  logger.error({ err }, "WebSocket initialization failed");
  process.exit(1);
}

// ==========================================
// ✅ GRACEFUL SHUTDOWN (نظام الإغلاق النظيف)[cite: 1]
// ==========================================
let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ signal }, "Graceful shutdown initiated");

  try {
    // إغلاق اتصالات الـ WebSocket أولاً[cite: 1]
    await closeWebSocket();
  } catch (err) {
    logger.error({ err }, "Error during WebSocket closure");
  }

  // تنظيف rate limit store
  try {
    const { clearRateLimitStore } = await import("./middlewares/rate-limit.js");
    clearRateLimitStore();
  } catch {}

  // Stop PMS bridge servers
  try {
    const { stopAllPmsServers } = await import("./lib/pms-server.js");
    stopAllPmsServers();
  } catch {}

  // Stop BullMQ Queue workers and Redis connection
  try {
    await shutdownQueue();
  } catch (err) {
    logger.error({ err }, "Error shutting down queue workers");
  }

  // تنظيف memory monitor interval
  clearInterval(memoryMonitorInterval);

  // Close HTTP server
  server.close(async () => {
    try {
      if (pool) {
        // إغلاق اتصال قاعدة البيانات[cite: 1]
        await pool.end();
        logger.info("Database pool connection closed");
      }
    } catch (err) {
      logger.error({ err }, "Error closing database pool");
    }

    logger.info("Server shut down cleanly. Goodbye!");
    process.exit(0);
  });

  // إجبار السيرفر على القفل لو تأخر الإغلاق النظيف عن 10 ثوانٍ[cite: 1]
  setTimeout(() => {
    logger.error("Forced shutdown due to timeout");
    process.exit(1);
  }, 10000);
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

// Process-level error handlers prevent the server from crashing on unhandled rejections
// Without these, Node 15+ crashes the process on any unhandled async rejection.
process.on("unhandledRejection", (reason) => {
  logger.error(
    { err: reason },
    "Unhandled Rejection — keeping server alive but investigate",
  );
});
process.on("uncaughtException", (error) => {
  logger.fatal(
    { err: error },
    "Uncaught Exception — attempting graceful shutdown",
  );
  shutdown("UNCAUGHT_EXCEPTION").catch(() => process.exit(1));
});

// ==========================================
// 🚀 OPTIMIZATION: Server Performance Monitoring
// ==========================================
let requestCount = 0;
const MAX_REQUESTS_PER_CHILD = Number(
  process.env.MAX_REQUESTS_PER_CHILD ?? 5000,
);

app.use((req, res, next) => {
  requestCount++;
  // Graceful reload after reaching max requests
  if (requestCount > MAX_REQUESTS_PER_CHILD) {
    logger.warn(
      `Max requests reached (${MAX_REQUESTS_PER_CHILD}), gracefully shutting down...`,
    );
    res.set("Connection", "close");
    shutdown("MAX_REQUESTS_REACHED").catch(logger.error);
  }
  next();
});

// Monitor memory usage every 30 seconds
const { getPoolStats } = await import("@workspace/db");
const memoryMonitorInterval = setInterval(() => {
  const mem = process.memoryUsage();
  const heapStats = v8.getHeapStatistics();
  const heapUsedMB = (mem.heapUsed / 1024 / 1024).toFixed(2);
  const heapTotalMB = (mem.heapTotal / 1024 / 1024).toFixed(2);
  const heapLimitMB = (heapStats.heap_size_limit / 1024 / 1024).toFixed(0);
  const poolStats = getPoolStats();

  // True warning only if memory usage exceeds 80% of the actual V8 heap limit AND used > 400MB
  const isHighMemory =
    mem.heapUsed > 400 * 1024 * 1024 &&
    mem.heapUsed / heapStats.heap_size_limit > 0.8;

  if (isHighMemory) {
    logger.warn(
      {
        memory: {
          heapUsedMB: `${heapUsedMB} MB`,
          heapTotalMB: `${heapTotalMB} MB`,
          heapLimitMB: `${heapLimitMB} MB`,
          usagePct: `${((mem.heapUsed / heapStats.heap_size_limit) * 100).toFixed(1)}%`,
        },
        pool: poolStats,
        requests: requestCount,
      },
      "🔴 High memory usage detected",
    );
  }

  // Debug logging in development
  if (process.env.LOG_LEVEL === "debug") {
    logger.debug(
      {
        memory: {
          heapUsedMB,
          heapTotalMB,
          externalMB: (mem.external / 1024 / 1024).toFixed(2),
          rss: (mem.rss / 1024 / 1024).toFixed(2),
        },
        pool: poolStats,
        requests: requestCount,
        uptime: Math.floor(process.uptime()),
      },
      "Server stats",
    );
  }
}, 30000); // Every 30 seconds

// ==========================================
// ✅ START SERVER LOGIC
// ==========================================
async function start(): Promise<void> {
  logger.info("Checking database connection health...");

  // فحص حالة الداتابيز قبل البدء (Increased timeout to 30s to allow remote DBs to wake up)
  // One attempt was not enough. A cold container can lose the first database
  // connection while Railway's private DNS and the Postgres service settle,
  // and a failed check used to skip the schema bootstrap, the migrations, the
  // seeder and the licence backfill in silence: the app served traffic, and a
  // fresh install stayed empty and read-only. Retry with backoff, and if the
  // database really is down say exactly what was skipped and why.
  let dbCheck: { ok: boolean; latencyMs: number; error?: string } = {
    ok: false,
    latencyMs: 0,
    error: "not attempted",
  };
  let dbAttempts = 0;
  const DB_ATTEMPTS = 6;
  for (let attempt = 1; attempt <= DB_ATTEMPTS; attempt++) {
    dbAttempts = attempt;
    try {
      dbCheck = await Promise.race([
        healthCheck() as Promise<{
          ok: boolean;
          latencyMs: number;
          error?: string;
        }>,
        new Promise<{ ok: boolean; latencyMs: number; error?: string }>(
          (resolve) =>
            setTimeout(
              () =>
                resolve({
                  ok: false,
                  latencyMs: 30000,
                  error: "Database connection timeout after 30s",
                }),
              30000,
            ),
        ),
      ]);
    } catch (err: any) {
      dbCheck = { ok: false, latencyMs: 0, error: err.message };
    }
    if (dbCheck.ok) break;
    if (attempt < DB_ATTEMPTS) {
      const waitMs = Math.min(2000 * 2 ** (attempt - 1), 15000);
      logger.warn(
        { attempt, attempts: DB_ATTEMPTS, waitMs, error: dbCheck.error },
        "Database not reachable yet; retrying before startup work",
      );
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  if (!dbCheck.ok) {
    logger.error(
      { error: dbCheck.error },
      "Critical: Database connection failed during startup, BUT continuing boot for debugging",
    );
  } else {
    logger.info(
      { latency: `${dbCheck.latencyMs}ms` },
      "Database connection established",
    );
    try {
      // Warm the pool at its new size: two connections is enough to answer the
      // first requests, and opening ten on boot is memory spent before anyone
      // has asked for anything.
      await warmupPool(2);
      await prewarmSchemaCache();
    } catch {}
  }
  // Ping route moved to app.ts

  try {
    if (!dbCheck.ok) {
      logger.error(
        {
          attempts: dbAttempts,
          error: dbCheck.error,
        },
        "SKIPPED the schema bootstrap, startup migrations, the auto-seeder and the licence backfill: the database was still unreachable after retries. A fresh database will stay empty and the app read-only until this runs.",
      );
    }
    if (dbCheck.ok) {
      // Schema migrations MUST finish before serving traffic so every route
      // finds its columns/constraints. They are idempotent and safe on
      // existing data; the generous ceiling lets a busy DB with many
      // properties complete rather than being cut off mid-way.
      // A virgin database has no base tables, and every migration below
      // assumes they exist. Create the complete schema first when the database
      // is empty; on a live install this is one cheap catalog lookup.
      await Promise.race([
        bootstrapSchemaIfEmpty(),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("Schema bootstrap timeout")),
            300000,
          ),
        ),
      ]);
      await Promise.race([
        runSchemaMigrations(),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("Schema migrations timeout")),
            300000,
          ),
        ),
      ]);
      // Seeder only acts on an empty DB (guarded) — a no-op on live installs.
      await Promise.race([
        runAutoSeeder(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Seeder timeout")), 60000),
        ),
      ]);
      // Hotels whose own tables are missing all fall through to `public` and
      // share one set of books. Give each its own before anything is served.
      // It never throws, and it is not raced against a timer: giving up half
      // way would let requests in while the rows are being moved.
      await separateHotels();
      // Licensing: properties that predate licensing, and any property the
      // seeder just created, get a legacy license (valid to 2099) so an
      // install is never locked out by its own migration.
      try {
        const { ensureLegacyLicenses, verifyLicensingSchema } =
          await import("./lib/licensing.js");
        const backfilled = await ensureLegacyLicenses();
        if (backfilled.created > 0) {
          logger.info(
            { count: backfilled.created },
            "[licensing] legacy licenses issued for existing properties",
          );
        }
        await verifyLicensingSchema();
      } catch (err) {
        logger.error({ err }, "[licensing] legacy license backfill failed");
      }
    }
  } catch (err) {
    logger.error(
      { err },
      "Startup schema migration failed/timed out, continuing boot...",
    );
  }

  // Slow, best-effort per-property backfills (room inventory, orphan heal,
  // bilingual). They loop over every tenant, so on installs with many
  // properties they run in the BACKGROUND: boot never waits on them and they
  // cannot threaten the schema migrations above. Each swallows its own errors
  // and simply re-runs on the next boot.
  if (dbCheck.ok) {
    void runPostMigrationTasks().catch((err) =>
      logger.error({ err }, "Post-migration backfill tasks failed (ignored)"),
    );
  }

  const httpPort = Number(process.env.PORT || 4000);

  server.listen(httpPort, "0.0.0.0", async () => {
    logger.info(`🚀 Main API HTTP listening on ${httpPort}`);

    // Start Queue workers
    try {
      startAllWorkers({ auditHandler: writeQueuedLog });
    } catch (err) {
      logger.error({ err }, "Failed to start queue workers");
    }

    // Start Housekeeping Cron Job
    try {
      const { initHousekeepingCron } =
        await import("./lib/housekeeping-cron.js");
      initHousekeepingCron();
    } catch (err) {
      logger.error({ err }, "Failed to start housekeeping cron job");
    }

    // Nightly maintenance / housekeeping report email (22:00 Cairo)
    try {
      const { initMaintenanceReportCron } =
        await import("./lib/maintenance-daily-report.js");
      initMaintenanceReportCron();
    } catch (err) {
      logger.error({ err }, "Failed to schedule maintenance daily report");
    }

    // Nightly housing operations report email (21:30 Cairo)
    try {
      const { initHousingReportCron } =
        await import("./lib/housing-daily-report.js");
      initHousingReportCron();
    } catch (err) {
      logger.error({ err }, "Failed to schedule housing daily report");
    }

    // Auto-escalation of overdue maintenance tickets (every 15 min, opt-in)
    try {
      const { initMaintenanceEscalationCron } =
        await import("./lib/maintenance-escalation.js");
      initMaintenanceEscalationCron();
    } catch (err) {
      logger.error({ err }, "Failed to schedule maintenance escalation");
    }

    // Nightly database backup with a restore check (03:00 Cairo)
    try {
      const { initBackupCron } = await import("./lib/backup-scheduler.js");
      initBackupCron();
    } catch (err) {
      logger.error({ err }, "Failed to schedule the nightly database backup");
    }

    // Auto-return employees whose vacation end date has passed (hourly)
    try {
      const { initVacationAutoReturnCron } =
        await import("./lib/vacation-auto-return.js");
      initVacationAutoReturnCron();
    } catch (err) {
      logger.error({ err }, "Failed to schedule vacation auto-return");
    }

    // Scheduled report emails (checked every 10 minutes)
    try {
      const { initReportScheduleCron } =
        await import("./lib/report-schedules.js");
      initReportScheduleCron();
    } catch (err) {
      logger.error({ err }, "Failed to start scheduled reports");
    }

    // 2. Start PMS V2.1 Servers (they bind to 10006 locally)
    startAllPmsServers(app).catch((err) => {
      logger.error({ err }, "Failed to start PMS Servers (async caught)");
    });

    // 3. Auto-restore WhatsApp linked sessions
    try {
      const { autoRestoreAllWhatsAppSessions } =
        await import("./lib/whatsapp-engine.js");
      autoRestoreAllWhatsAppSessions().catch((err) => {
        logger.error(
          { err },
          "Failed to auto-restore WhatsApp sessions (async)",
        );
      });
    } catch (err) {
      logger.error(
        { err },
        "Failed to import WhatsApp engine for boot restore",
      );
    }
  });
}

// بدء التشغيل ومعالجة أي خطأ كارثي
start().catch((err) => {
  logger.error({ err }, "Fatal startup error");
  process.exit(1);
});
