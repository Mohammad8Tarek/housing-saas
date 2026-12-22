import { logger } from "./logger.js";
import {
  db,
  withTenant,
  getTenantSchemaName,
  activityLogsTable,
} from "@workspace/db";
import { auditQueue } from "@workspace/queue";
import type { Request } from "express";

export function getClientIp(req: Request): string {
  return req.ip ?? req.socket?.remoteAddress ?? "unknown";
}

/**
 * Best-effort record id for the row this request acted on.
 * Route handlers that do not pass entityId explicitly still get a usable id,
 * so the audit log can be filtered by record.
 */
function deriveEntityIdFromRequest(req?: Request): number | undefined {
  if (!req) return undefined;
  const params = (req.params ?? {}) as Record<string, unknown>;
  const ordered = [
    "id",
    "profileId",
    "reservationId",
    "assignmentId",
    "roomId",
    "userId",
    "buildingId",
    "floorId",
    "keyId",
    "documentId",
  ];
  for (const key of ordered) {
    const value = Number(params[key]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  const path = (req.originalUrl || req.path || "").split("?")[0];
  const segments = path.split("/").filter(Boolean).reverse();
  for (const segment of segments) {
    if (!/^\d{1,10}$/.test(segment)) continue;
    const value = Number(segment);
    if (value > 0) return value;
  }
  return undefined;
}

export interface ActivityLogOptions {
  req?: Request;
  propertyId?: number | null;
  username: string | any;
  userId?: number | null;
  userRole?: string | null;
  action: string;
  actionType?: string;
  module: string;
  severity?: string;
  entityType?: string;
  entityId?: number;
  details?: any;
  ipAddress?: string;
  sync?: boolean; // When true, await database write (e.g. critical security audit)
}

interface PreparedLogRecord {
  propertyId?: number;
  username: string;
  userId?: number;
  userRole?: string;
  action: string;
  actionType: string;
  module: string;
  severity: string;
  entityType?: string;
  entityId?: number;
  ipAddress: string;
  userAgent?: string;
  details?: string;
}

/**
 * Low-level worker that writes the prepared log record to both public.activity_logs
 * and the specific property tenant schema.
 */
async function writeLogToDb(
  logRecord: PreparedLogRecord,
  targetPropertyId: number | null,
): Promise<void> {
  // 1. Always record in master central audit trail (public.activity_logs)
  try {
    await db.insert(activityLogsTable).values(logRecord);
  } catch (pubErr) {
    logger.error(
      { err: pubErr },
      "[ActivityLogger] Failed to write to public master log",
    );
  }

  // 2. If propertyId is a valid tenant property, also record in property tenant schema
  if (targetPropertyId && targetPropertyId > 0) {
    try {
      // A property whose data lives in the public schema already got this row
      // in step 1; inserting again there would duplicate every entry.
      const schema = await getTenantSchemaName(targetPropertyId);
      if (schema === "public") return;
      await withTenant(targetPropertyId, async (tenantDb) => {
        await tenantDb.insert(activityLogsTable).values(logRecord);
      });
    } catch (tenantErr) {
      logger.error(
        { err: tenantErr },
        `[ActivityLogger] Failed to write to tenant ${targetPropertyId} log`,
      );
    }
  }
}

/**
 * What the queue worker does with an audit job. Without it the worker takes the
 * job, writes nothing and reports success, and the activity log stays empty.
 */
export async function writeQueuedLog(job: {
  logRecord: PreparedLogRecord;
  targetPropertyId: number | null;
}): Promise<void> {
  await writeLogToDb(job.logRecord, job.targetPropertyId);
}

/**
 * Extracts and prepares raw log record synchronously from express request context
 * so that request termination doesn't discard IP, headers, or body.
 */
function resolveEntityId(
  explicit: number | null | undefined,
  req?: Request,
): number | undefined {
  const candidate = explicit != null ? Number(explicit) : undefined;
  const resolved =
    candidate != null && Number.isFinite(candidate) && candidate > 0
      ? candidate
      : deriveEntityIdFromRequest(req);
  if (resolved == null) return undefined;
  if (resolved > 2147483647 || resolved < -2147483648) return undefined;
  return resolved;
}

function prepareLogRecord(opts: ActivityLogOptions): {
  logRecord: PreparedLogRecord;
  targetPropertyId: number | null;
} {
  const ip = opts.ipAddress ?? (opts.req ? getClientIp(opts.req) : "system");
  const ua = opts.req ? (opts.req.headers["user-agent"] ?? null) : null;

  // Normalize username in case an object was passed
  const username =
    typeof opts.username === "string"
      ? opts.username
      : (opts.username?.username ?? "system");

  // Convert details to string safely
  let detailsValue: string | null = null;
  if (opts.details) {
    if (typeof opts.details === "object") {
      try {
        detailsValue = JSON.stringify(opts.details);
      } catch {
        detailsValue = String(opts.details);
      }
    } else {
      detailsValue = String(opts.details);
    }
  }

  const targetPropertyId =
    typeof opts.propertyId === "number" && opts.propertyId > 0
      ? opts.propertyId
      : null;

  const logRecord: PreparedLogRecord = {
    propertyId: targetPropertyId ?? undefined,
    username,
    userId: opts.userId != null ? Number(opts.userId) : undefined,
    userRole: opts.userRole ?? undefined,
    action: opts.action,
    actionType: opts.actionType ?? "INFO",
    module: opts.module ?? "system",
    severity: opts.severity ?? "info",
    entityType: opts.entityType ?? undefined,
    entityId: resolveEntityId(opts.entityId, opts.req),
    ipAddress: ip,
    userAgent: ua ?? undefined,
    details: detailsValue ?? undefined,
  };

  return { logRecord, targetPropertyId };
}

/**
 * Dispatches log record to BullMQ (if Redis available) or In-Memory async microtask.
 * Never blocks the HTTP event loop.
 */
function dispatchLogAsync(
  logRecord: PreparedLogRecord,
  targetPropertyId: number | null,
): void {
  if (auditQueue) {
    auditQueue
      .add(
        "log",
        { logRecord, targetPropertyId },
        {
          removeOnComplete: 100,
          removeOnFail: 50,
          attempts: 2,
        },
      )
      .catch((err) => {
        // Fallback to in-memory write if BullMQ enqueue fails
        setImmediate(() => {
          writeLogToDb(logRecord, targetPropertyId).catch((e) =>
            logger.error({ err: e }, "[ActivityLogger] In-memory write error"),
          );
        });
      });
  } else {
    // In-memory non-blocking execution via setImmediate
    setImmediate(() => {
      writeLogToDb(logRecord, targetPropertyId).catch((err) =>
        logger.error({ err }, "[ActivityLogger] In-memory write error"),
      );
    });
  }
}

/**
 * queueActivity: Pure fire-and-forget void function.
 * Use when you want to explicitly declare non-blocking activity logging.
 */
export function queueActivity(opts: ActivityLogOptions): void {
  try {
    if (opts.req) (opts.req as any).__activityLogged = true;
    const { logRecord, targetPropertyId } = prepareLogRecord(opts);
    dispatchLogAsync(logRecord, targetPropertyId);
  } catch (err) {
    logger.error({ err }, "[ActivityLogger] queueActivity error");
  }
}

/**
 * logActivity: Main logging function.
 * By default, dispatches asynchronously to background worker so that
 * HTTP routes awaiting logActivity(...) complete immediately (0ms latency penalty).
 * Set `sync: true` in opts if synchronous persistence is strictly required.
 */
/**
 * One fixed prefix for every ledger refusal, so the accounting screen can list
 * them all - every module, one list - by reading the activity log. A refusal is
 * not a failed request: the record saved and the books declined it, and that
 * reason must exist somewhere an accountant can find it, not only in a response
 * nobody was watching.
 */
export const POSTING_REFUSAL_PREFIX = "not posted: ";

/**
 * The severity and detail a module's activity row carries after it posted.
 * Spread it into logActivity: a refusal becomes a warning with its reason, a
 * posting names its entry, and a module with nothing to post says nothing.
 */
export function postingRefusalFields(
  ledger?: { posted: boolean; entryNo?: string; reason?: string } | null,
): { severity: "warning" | "info"; details?: string; sync?: boolean } {
  if (!ledger) return { severity: "info" };
  if (ledger.posted) {
    return {
      severity: "info",
      details: `entry ${ledger.entryNo ?? ""}`.trim(),
    };
  }
  // This row is the only trace of money the books do not have, so it is written
  // before the request answers and never left to the background queue.
  return {
    sync: true,
    severity: "warning",
    details: `${POSTING_REFUSAL_PREFIX}${ledger.reason ?? "refused"}`,
  };
}

export async function logActivity(opts: ActivityLogOptions): Promise<void> {
  try {
    // Mark the request synchronously: the generic audit middleware checks this
    // flag so one action is never written twice (once generic, once specific).
    if (opts.req) (opts.req as any).__activityLogged = true;
    const { logRecord, targetPropertyId } = prepareLogRecord(opts);

    if (opts.sync) {
      await writeLogToDb(logRecord, targetPropertyId);
      return;
    }

    // Default: Dispatch asynchronously
    dispatchLogAsync(logRecord, targetPropertyId);
  } catch (err) {
    /* never crash system if logging fails */
    logger.error({ err }, "[ActivityLogger] Activity log failed");
  }
}
