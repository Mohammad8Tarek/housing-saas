import cron from "node-cron";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pool } from "@workspace/db";
import { logger } from "./logger.js";
import { logActivity } from "./activity-logger.js";

/**
 * Nightly database backup, taken from inside the API.
 *
 * The database has no public networking, so nothing outside Railway can reach
 * it; the app can, because it holds the credentials. Each run:
 *
 *   1. takes a Postgres advisory lock, so a second replica can never run the
 *      same backup twice;
 *   2. writes a custom-format pg_dump into BACKUP_DIR (a mounted volume);
 *   3. proves the dump by restoring it into a scratch database, counting
 *      tables and a few rows, then dropping that database again;
 *   4. writes a small JSON sidecar beside the dump with the result, and keeps
 *      the newest few dumps.
 *
 * A backup nobody restored is not a backup, so a failed verification marks the
 * dump as unverified rather than quietly keeping it.
 */

const KEEP_DUMPS = 7;
const FILE_PREFIX = "staff-housing-";
const LOCK_KEY = 918_273_645; // arbitrary but stable: "the backup lock"
const CRON_EXPRESSION = process.env.BACKUP_CRON || "0 3 * * *";

// A start is a cold start: the schema prewarm and the pool warm-up are still
// settling, so the catch-up waits for them instead of stacking on top. It is
// deliberately minutes, not the one minute it used to be.
const STARTUP_DELAY_MS = (() => {
  const configured = Number(process.env.BACKUP_STARTUP_DELAY_MS);
  return Number.isFinite(configured) && configured >= 0
    ? configured
    : 5 * 60_000;
})();

// Restoring a dump into a scratch database is the heaviest thing this process
// does. It is never skipped - an unverified dump is what we are avoiding - but
// it waits for room instead of running into a container that is still growing.
const MIN_FREE_MB = (() => {
  const configured = Number(process.env.BACKUP_MIN_FREE_MB);
  return Number.isFinite(configured) && configured >= 0 ? configured : 200;
})();
const MEMORY_RETRY_MS = 10 * 60_000;
const MAX_MEMORY_DEFERRALS = 3;

export type BackupVerification = {
  verified: boolean;
  tables: number;
  schemas: number;
  rowCounts: Record<string, number>;
  error?: string;
};

export type BackupRecord = {
  fileName: string;
  sizeBytes: number;
  sha256: string;
  createdAt: string;
  durationMs: number;
  verification: BackupVerification;
};

/**
 * What the screen needs to say about the schedule: the time it aims for, the
 * age it tolerates, and the interval the catch-up checks on.
 */
export function backupScheduleFacts(): {
  cron: string;
  timezone: string;
  maxAgeHours: number;
} {
  return {
    cron: CRON_EXPRESSION,
    timezone: process.env.BACKUP_TZ || "Africa/Cairo",
    maxAgeHours: maxAgeMs() / 3_600_000,
  };
}

export function backupDir(): string {
  const configured = process.env.BACKUP_DIR || "/data/backups";
  try {
    mkdirSync(configured, { recursive: true });
    return configured;
  } catch {
    const fallback = join(tmpdir(), "bedops-backups");
    mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

export function dumpFiles(): string[] {
  const dir = backupDir();
  return readdirSync(dir)
    .filter((name) => name.startsWith(FILE_PREFIX) && name.endsWith(".dump"))
    .map((name) => join(dir, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
}

/** The sidecar written beside a dump, or null when there is none. */
export function readRecord(dumpPath: string): BackupRecord | null {
  try {
    return JSON.parse(
      readFileSync(`${dumpPath}.json`, "utf-8"),
    ) as BackupRecord;
  } catch {
    return null;
  }
}

function pruneDumps(): void {
  for (const file of dumpFiles().slice(KEEP_DUMPS)) {
    for (const path of [file, `${file}.json`]) {
      try {
        unlinkSync(path);
      } catch {
        /* already gone */
      }
    }
  }
}

function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

function run(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: {
        ...process.env,
        PGSSLMODE: process.env.PGSSLMODE || "require",
        ...env,
      },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `${command} exited with ${code}: ${stderr.trim().slice(0, 500) || "no output"}`,
        ),
      );
    });
  });
}

/** Run a command and return its trimmed stdout. */
function runCapture(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, PGSSLMODE: process.env.PGSSLMODE || "require" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout.trim());
      else
        reject(
          new Error(
            `${command} exited with ${code}: ${stderr.trim().slice(0, 300)}`,
          ),
        );
    });
  });
}

function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return url;
}

/**
 * Restore the dump into a scratch database on the same server and count what
 * came back. The scratch database is dropped afterwards, whatever happens.
 */
async function verifyDump(dumpPath: string): Promise<BackupVerification> {
  const name = `backup_verify_${Date.now()}`;
  const empty: BackupVerification = {
    verified: false,
    tables: 0,
    schemas: 0,
    rowCounts: {},
  };
  let created = false;

  try {
    await pool.query(`CREATE DATABASE "${name}"`);
    created = true;
  } catch (err: any) {
    return {
      ...empty,
      error: `could not create a scratch database: ${err?.message ?? err}`,
    };
  }

  try {
    // Connect to the scratch database through the same server: swap the
    // database name in the connection string.
    const url = new URL(databaseUrl());
    url.pathname = `/${name}`;
    await run("pg_restore", [
      "--dbname",
      url.toString(),
      "--no-owner",
      "--no-privileges",
      "--exit-on-error",
      dumpPath,
    ]);

    const count = async (sql: string): Promise<number> => {
      const out = await runCapture("psql", [url.toString(), "-Atc", sql]).catch(
        () => "",
      );
      const n = Number(out.split("\n")[0]);
      return Number.isFinite(n) ? n : 0;
    };

    const schemas = await count(
      "SELECT count(*) FROM pg_namespace WHERE nspname NOT IN ('public','information_schema','pg_catalog','pg_toast') AND nspname NOT LIKE 'pg_%'",
    );
    const tables = await count(
      "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND n.nspname NOT IN ('information_schema','pg_catalog','pg_toast') AND n.nspname NOT LIKE 'pg_%'",
    );
    const rowCounts: Record<string, number> = {
      "public.properties": await count(
        "SELECT count(*) FROM public.properties",
      ),
      "public.users": await count("SELECT count(*) FROM public.users"),
    };

    return { verified: true, schemas, tables, rowCounts };
  } catch (err: any) {
    return { ...empty, error: String(err?.message ?? err) };
  } finally {
    if (created) {
      await pool.query(`DROP DATABASE IF EXISTS "${name}"`).catch((err) => {
        logger.error(
          { err, name },
          "[Backup] Could not drop the scratch database",
        );
      });
    }
  }
}

/** Take one dump, verify it, and record the result beside it. */
export async function takeBackup(): Promise<BackupRecord> {
  const started = Date.now();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `${FILE_PREFIX}${stamp}.dump`;
  const path = join(backupDir(), fileName);

  await run("pg_dump", [
    "--format=custom",
    "--no-owner",
    "--no-privileges",
    "--file",
    path,
    databaseUrl(),
  ]);

  const sizeBytes = statSync(path).size;
  if (sizeBytes === 0) throw new Error("pg_dump wrote an empty file");

  const verification = await verifyDump(path);
  const record: BackupRecord = {
    fileName,
    sizeBytes,
    sha256: await sha256File(path),
    createdAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    verification,
  };

  writeFileSync(`${path}.json`, JSON.stringify(record, null, 2), "utf-8");
  pruneDumps();

  logger.info(
    {
      fileName,
      sizeBytes,
      verified: verification.verified,
      tables: verification.tables,
    },
    "[Backup] Dump written and checked",
  );
  return record;
}

/** One nightly run, guarded by an advisory lock so replicas cannot double up. */
async function runNightlyBackup(reason = "cron"): Promise<void> {
  const client = await pool.connect().catch((err) => {
    logger.error({ err }, "[Backup] Could not reach the database for the lock");
    return null;
  });
  if (!client) return;

  try {
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1) AS locked",
      [LOCK_KEY],
    );
    if (!lock.rows[0]?.locked) {
      logger.info("[Backup] Another instance holds the backup lock; skipping");
      return;
    }
    try {
      const record = await takeBackup();
      // The scheduled run and the catch-up are the same act as "back up now",
      // so they leave the same audit row: without it the only evidence a night
      // produced anything was a log line nobody reads.
      await logActivity({
        propertyId: null,
        username: "system",
        module: "settings",
        action:
          reason === "cron"
            ? "أخذ نسخة احتياطية مجدولة من قاعدة البيانات"
            : `أخذ نسخة احتياطية تلقائية (${reason})`,
        actionType: "BACKUP",
        entityType: "backup",
        details: {
          reason,
          fileName: record.fileName,
          sizeBytes: record.sizeBytes,
          verified: record.verification.verified,
        },
      } as any);
    } catch (err) {
      logger.error({ err }, "[Backup] Nightly backup failed");
      await logActivity({
        propertyId: null,
        username: "system",
        module: "settings",
        action: `فشل أخذ نسخة احتياطية (${reason})`,
        actionType: "BACKUP",
        severity: "error",
        entityType: "backup",
        details: { reason, error: String((err as any)?.message ?? err) },
      } as any);
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

/**
 * How stale the newest backup may get before any wake takes one.
 *
 * The nightly timer assumes the process is alive at 03:00. On Railway's Free
 * plan a service sleeps after a few idle minutes and is started again by the
 * next request, so that timer can go a whole night without firing while the
 * screen keeps showing yesterday's verified copy. Reading the age of the newest
 * dump on every start and on a slow tick makes the clock time irrelevant.
 */
function maxAgeMs(): number {
  const configured = Number(process.env.BACKUP_MAX_AGE_HOURS);
  const hours =
    Number.isFinite(configured) && configured >= 0 ? configured : 24;
  return hours * 60 * 60 * 1000;
}

/** Age of the newest dump, or null when the volume holds none. */
function newestBackupAgeMs(): number | null {
  const [newest] = dumpFiles();
  if (!newest) return null;
  const record = readRecord(newest);
  const stamp = record?.createdAt ?? statSync(newest).mtime.toISOString();
  const at = Date.parse(stamp);
  return Number.isFinite(at) ? Date.now() - at : null;
}

/**
 * Megabytes the container could still allocate, or null when it cannot be read.
 *
 * cgroup v2 is what a Railway container gets: the limit is memory.max and what
 * the process is actually holding is `anon` in memory.stat. Page cache is
 * reclaimable, so counting it would report a shortage that does not exist.
 */
function freeMemoryMb(): number | null {
  try {
    const limitRaw = readFileSync("/sys/fs/cgroup/memory.max", "utf-8").trim();
    if (limitRaw === "max") return null;
    const limit = Number(limitRaw);
    const stat = readFileSync("/sys/fs/cgroup/memory.stat", "utf-8");
    const anon = Number(/^anon\s+(\d+)$/m.exec(stat)?.[1]);
    if (!Number.isFinite(limit) || !Number.isFinite(anon)) return null;
    return Math.round((limit - anon) / 1_048_576);
  } catch {
    return null;
  }
}

/** Take a backup when the newest one is older than the allowed age. */
async function catchUpIfStale(reason: string, deferrals = 0): Promise<void> {
  try {
    const age = newestBackupAgeMs();
    if (age !== null && age < maxAgeMs()) {
      logger.info(
        { ageHours: Math.round((age / 3_600_000) * 10) / 10, reason },
        "[Backup] Newest backup is fresh enough; no catch-up needed",
      );
      return;
    }
    const freeMb = freeMemoryMb();
    if (
      freeMb !== null &&
      freeMb < MIN_FREE_MB &&
      deferrals < MAX_MEMORY_DEFERRALS
    ) {
      // The dump and its restore both run in this process. Waiting keeps the
      // verification - dropping it is the thing that would leave us with a
      // backup nobody proved.
      logger.warn(
        { freeMb, minFreeMb: MIN_FREE_MB, reason, deferrals },
        "[Backup] Not enough free memory for a verified backup yet; retrying later",
      );
      setTimeout(
        () => void catchUpIfStale(`${reason}-deferred`, deferrals + 1),
        MEMORY_RETRY_MS,
      );
      return;
    }
    logger.info(
      { ageMs: age, freeMb, reason, deferrals },
      "[Backup] Newest backup is stale; taking one now",
    );
    await runNightlyBackup(reason);
  } catch (err) {
    logger.error({ err, reason }, "[Backup] Catch-up check failed");
  }
}

export function initBackupCron(): void {
  logger.info(
    `[Backup] Nightly backup scheduled (${CRON_EXPRESSION}); catch-up when the newest copy is older than ${maxAgeMs() / 3_600_000}h, first checked ${Math.round(STARTUP_DELAY_MS / 60_000)} min after boot`,
  );
  // The expression is a wall-clock time where the hotel is, not where the
  // container runs: the container is on UTC, so without this the "3 am" backup
  // fired at 5 am Cairo and the screen said 3.
  cron.schedule(
    CRON_EXPRESSION,
    () => {
      void runNightlyBackup("cron");
    },
    { timezone: backupScheduleFacts().timezone },
  );
  // A wake from sleep is a fresh start, so this is the moment that matters on a
  // plan whose containers sleep. The delay keeps it clear of the cold start:
  // the boot work settles first, and the restore that proves the dump then runs
  // against a process that has stopped growing.
  setTimeout(() => void catchUpIfStale("startup"), STARTUP_DELAY_MS);
  setInterval(() => void catchUpIfStale("tick"), 30 * 60_000);
}
