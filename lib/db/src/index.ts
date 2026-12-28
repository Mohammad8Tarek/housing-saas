/**
 * lib/db/src/index.ts — Safe Drizzle DB Initialization
 *
 * Fixes:
 * 1. Singleton pattern — only one pool instance ever created
 * 2. Connection pool tuning (max, idle timeout, connect timeout)
 * 3. healthCheck() — used in index.ts before server starts
 * 4. Graceful shutdown hooks
 * 5. DATABASE_URL fallback instead of hard throw
 *    (the hard error is in index.ts where it can give a better message)
 */

import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import pg from "pg";
import * as schema from "./schema/index.js";

const { Pool } = pg;

// ─── Singleton guard ───────────────────────────────────────────────────────
// In ESM, modules are cached, but during hot-reload dev tools may re-import.
// We store the pool on globalThis to guarantee exactly one Pool instance.
const POOL_KEY = Symbol.for("__sunrise_pg_pool__");
const DB_KEY = Symbol.for("__sunrise_drizzle__");

declare global {
  var __sunrise_pg_pool__: pg.Pool | undefined;
  var __sunrise_drizzle__: ReturnType<typeof drizzle> | undefined;
}

function getDatabaseUrl(): string {
  const url = process.env["DATABASE_URL"];
  if (url) return url;
  console.warn(
    "⚠️ DATABASE_URL is missing! Using dummy url to prevent instant crash.",
  );
  return "postgresql://postgres:postgres@localhost:5432/dummy";
}

const DATABASE_URL = getDatabaseUrl();

// ─── Create pool (singleton) ───────────────────────────────────────────────
if (!globalThis.__sunrise_pg_pool__) {
  const isLocalhost =
    DATABASE_URL.includes("localhost") || DATABASE_URL.includes("127.0.0.1");

  globalThis.__sunrise_pg_pool__ = new Pool({
    connectionString: DATABASE_URL,
    ssl: isLocalhost ? false : { rejectUnauthorized: false },
    // A ceiling the container can actually afford: the API runs in 1 GB with
    // Node's heap capped at 320 MB, and every connection in the pool holds
    // buffers this process pays for. 50 was sized for a bigger box; 10 is
    // more than the traffic has ever needed and leaves room for the restore
    // that proves a backup.
    max: 10,
    min: 2, // Maintain minimum connections ready
    idleTimeoutMillis: 30_000, // release idle connections after 30s
    connectionTimeoutMillis: 10_000, // fail after 10s if DB unreachable
    allowExitOnIdle: false,
    statement_timeout: 30_000, // Kill long-running queries after 30s
    query_timeout: 30_000,
  });

  globalThis.__sunrise_pg_pool__.on("error", (err) => {
    console.error("[DB Pool] Unexpected idle client error:", err.message);
    // Don't crash — the pool will create a new connection on next query
  });

  globalThis.__sunrise_pg_pool__.on("connect", (client) => {
    // Pin every new pooled connection to a known baseline search_path.
    // Multi-tenant queries switch schema per request via withTenant(); this
    // just guarantees connections start at `public` (global tables) instead
    // of whatever the server/pooler leaves it as.
    client.query("SET search_path TO public").catch((err) => {
      console.error("[DB Pool] Failed to set search_path on connect:", err);
    });
  });
}

export const pool = globalThis.__sunrise_pg_pool__;

// ─── Create Drizzle instance (singleton) ──────────────────────────────────
if (!globalThis.__sunrise_drizzle__) {
  globalThis.__sunrise_drizzle__ = drizzle(pool, { schema });
}

export const db = globalThis.__sunrise_drizzle__ as ReturnType<
  typeof drizzle<typeof schema>
>;

// ─── Health Check ──────────────────────────────────────────────────────────
/** * Get connection pool statistics for monitoring
 * 🚀 OPTIMIZATION: Use this to monitor pool health
 */
function poolOptions(): { max?: number; min?: number } {
  return (
    (pool as unknown as { options?: { max?: number; min?: number } }).options ??
    {}
  );
}

export function getPoolStats() {
  return {
    totalConnections: pool.totalCount,
    availableConnections: pool.idleCount,
    waitingRequests: pool.waitingCount,
    // Read from the pool itself: the numbers used to be typed here and drifted
    // from the pool's own settings, so the monitor reported a pool nobody ran.
    max: poolOptions().max ?? null,
    min: poolOptions().min ?? null,
  };
}

/** * healthCheck — verifies DB is reachable.
 * Called in index.ts BEFORE server.listen().
 */
export async function healthCheck(): Promise<{
  ok: boolean;
  latencyMs: number;
  error?: string;
}> {
  const start = Date.now();
  let client: pg.PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query("SELECT 1");
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, latencyMs: Date.now() - start, error: message };
  } finally {
    client?.release();
  }
}

/**
 * Warm up connection pool by establishing and releasing ready connections.
 * Prevents cold-start handshake latency on initial user requests.
 */
export async function warmupPool(count = 5): Promise<void> {
  const actualCount = Math.min(count, (pool as any).options?.max ?? 50);
  try {
    const clients = await Promise.all(
      Array.from({ length: actualCount }, () => pool.connect()),
    );
    clients.forEach((c) => c.release());
    console.info(
      `[DB Pool] Warmup complete: ${actualCount} idle connections ready.`,
    );
  } catch (err: any) {
    console.warn("[DB Pool] Warmup warning:", err?.message || err);
  }
}

// ─── Graceful Shutdown ─────────────────────────────────────────────────────
async function shutdownPool(signal: string): Promise<void> {
  console.info(`[DB Pool] ${signal} — draining pool...`);
  try {
    await pool.end();
    console.info("[DB Pool] Pool drained.");
  } catch (err) {
    console.error("[DB Pool] Error draining pool:", err);
  }
}

// Only register once
if (!(globalThis as any).__sunrise_pool_shutdown_registered__) {
  (globalThis as any).__sunrise_pool_shutdown_registered__ = true;
  process.once("SIGTERM", () => shutdownPool("SIGTERM"));
  process.once("SIGINT", () => shutdownPool("SIGINT"));
}

// ─── Multi-Tenant Manager ──────────────────────────────────────────────────
const schemaCache = new Map<number, string>();
const checkedSchemas = new Set<string>();

/** Invalidate schema cache for a specific property or all properties */
export function invalidateSchemaCache(propertyId?: number): void {
  checkedSchemas.clear();
  if (propertyId !== undefined) {
    schemaCache.delete(propertyId);
  } else {
    schemaCache.clear();
  }
}

/**
 * Postgres skips a search_path schema that does not exist without an error, so
 * a hotel whose schema is missing quietly shares `public` with every other one.
 * Requests keep working, but it is said once, loudly.
 */
async function warnIfSchemaMissing(
  propertyId: number,
  schemaName: string,
): Promise<void> {
  if (checkedSchemas.has(schemaName)) return;
  checkedSchemas.add(schemaName);
  try {
    const { rowCount } = await pool.query(
      "SELECT 1 FROM pg_namespace WHERE nspname = $1",
      [schemaName],
    );
    if (rowCount === 0) {
      console.error(
        `[DB Schema] Property ${propertyId} has no schema "${schemaName}": its data goes to the shared public tables.`,
      );
    }
  } catch {
    checkedSchemas.delete(schemaName);
  }
}

/** Pre-warms the schema name cache for all properties to avoid runtime roundtrips */
export async function prewarmSchemaCache(): Promise<void> {
  try {
    const res = await pool.query(
      "SELECT id, schema_name FROM public.properties;",
    );
    for (const row of res.rows) {
      if (row.id && row.schema_name) {
        schemaCache.set(Number(row.id), String(row.schema_name));
      }
    }
    console.info(
      `[DB Schema] Pre-warmed schema cache for ${res.rows.length} properties.`,
    );
  } catch (err: any) {
    console.warn(
      "[DB Schema] Schema cache pre-warm warning:",
      err?.message || err,
    );
  }
}

/**
 * getTenantSchemaName — اسم الـ schema الذي تعيش فيه بيانات الـ property.
 * يستخدم نفس الكاش الخاص بـ withTenant.
 */
export async function getTenantSchemaName(
  propertyId: number | string,
): Promise<string> {
  const pId = Number(propertyId);
  if (!Number.isInteger(pId) || pId <= 0) {
    throw new Error("Invalid tenant property id");
  }
  const cached = schemaCache.get(pId);
  if (cached) return cached;
  const res = await pool.query(
    "SELECT schema_name FROM public.properties WHERE id = $1",
    [pId],
  );
  const name = res.rows[0]?.schema_name
    ? String(res.rows[0].schema_name)
    : `prop_${pId}`;
  schemaCache.set(pId, name);
  return name;
}

/**
 * withTenant — ينفذ أي استعلامات داخل الـ Schema الخاص بـ property محددة.
 * يستخدم transaction (مع SET LOCAL) لضمان أن الاتصال داخل الـ Pool
 * لا يتسرب إليه الـ search_path الخاص بـ request آخر.
 */
export async function withTenant<T>(
  propertyId: number | string,
  callback: (tenantDb: typeof db) => Promise<T>,
): Promise<T> {
  const pId = Number(propertyId);
  if (!Number.isInteger(pId) || pId <= 0) {
    throw new Error("Invalid tenant property id");
  }
  let schemaName = schemaCache.get(pId);

  // إذا لم يكن اسم السكيما في الكاش، نجلبه من قاعدة البيانات ونحفظه
  if (!schemaName) {
    const res = await pool.query(
      "SELECT schema_name FROM public.properties WHERE id = $1",
      [pId],
    );
    if (res.rows[0]?.schema_name) {
      schemaName = String(res.rows[0].schema_name);
      schemaCache.set(pId, schemaName);
    } else {
      schemaName = `prop_${pId}`; // Fallback in case schema_name is null
      schemaCache.set(pId, schemaName);
    }
  }

  void warnIfSchemaMissing(pId, schemaName);

  // باستخدام transaction، نضمن أن التعديل على search_path مؤقت وينتهي بانتهاء المعاملة
  return await db.transaction(async (tx) => {
    // إعداد مسار البحث (Search Path) ليقرأ ويكتب في سكيما الـ Property أولاً، ثم الـ public
    await tx.execute(
      sql`SET LOCAL search_path TO ${sql.identifier(schemaName as string)}, public`,
    );

    // تنفيذ الـ Callback وتمرير الـ Transaction وكأنه الـ db الأساسي
    // الـ Type assertion ضروري هنا لأن tx تتصرف كنسخة من الـ db لكن ضمن context
    return await callback(tx as unknown as typeof db);
  });
}

// ─── Re-export schema ──────────────────────────────────────────────────────
export * from "./schema/index.js";
export { portalDocumentsTable as documentsTable } from "./schema/documents.js";
