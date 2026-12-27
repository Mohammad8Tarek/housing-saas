import { Router } from "express";
import type { Request, RequestHandler, Response } from "express";
import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  createReadStream,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requirePermission } from "../middlewares/permissions.js";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";

/**
 * Database backups from inside the API.
 *
 * The database has no public networking, so nothing outside Railway can reach
 * it. The app can: it already holds the credentials. This route takes a
 * pg_dump of the whole database, keeps the last few files in BACKUP_DIR (a
 * mounted volume, so a redeploy does not wipe them) and hands one back over
 * HTTPS so a copy can also live somewhere outside this project.
 *
 * Access: a system administrator through the normal session, or a machine
 * caller presenting BACKUP_PULL_TOKEN in `x-backup-token`. The token only ever
 * reads a dump; it cannot touch anything else in the app.
 */

const KEEP_DUMPS = 7;
const FILE_PREFIX = "staff-housing-";

type DumpResult = {
  fileName: string;
  path: string;
  sizeBytes: number;
  sha256: string;
  durationMs: number;
  createdAt: string;
};

function backupDir(): string {
  const configured = process.env.BACKUP_DIR || "/data/backups";
  try {
    mkdirSync(configured, { recursive: true });
    return configured;
  } catch {
    // No volume mounted: the container's temp dir still works for a dump that
    // is downloaded straight away, it just does not survive a redeploy.
    const fallback = join(tmpdir(), "bedops-backups");
    mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

function dumpFiles(): string[] {
  const dir = backupDir();
  return readdirSync(dir)
    .filter((name) => name.startsWith(FILE_PREFIX) && name.endsWith(".dump"))
    .map((name) => join(dir, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
}

function pruneDumps(): void {
  for (const file of dumpFiles().slice(KEEP_DUMPS)) {
    try {
      unlinkSync(file);
    } catch (err) {
      logger.warn({ err, file }, "[Backup] Could not delete an old dump");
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

/**
 * pg_dump writes a custom-format archive of every schema. The client must be
 * the same major version as the server, which is why the image installs
 * postgresql-client-18 rather than the distribution's older client.
 */
function runPgDump(target: string): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) return Promise.reject(new Error("DATABASE_URL is not set"));

  return new Promise((resolve, reject) => {
    const child = spawn(
      "pg_dump",
      [
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--file",
        target,
        url,
      ],
      {
        // Railway's Postgres speaks TLS; the URL in the app environment has no
        // sslmode parameter, so set it for the child instead.
        env: { ...process.env, PGSSLMODE: process.env.PGSSLMODE || "require" },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );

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
          `pg_dump exited with ${code}: ${stderr.trim().slice(0, 500) || "no output"}`,
        ),
      );
    });
  });
}

async function takeDump(): Promise<DumpResult> {
  const started = Date.now();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `${FILE_PREFIX}${stamp}.dump`;
  const path = join(backupDir(), fileName);

  await runPgDump(path);
  const sizeBytes = statSync(path).size;
  if (sizeBytes === 0) throw new Error("pg_dump wrote an empty file");

  pruneDumps();

  return {
    fileName,
    path,
    sizeBytes,
    sha256: await sha256File(path),
    durationMs: Date.now() - started,
    createdAt: new Date().toISOString(),
  };
}

function presentedTokenMatches(req: Request): boolean {
  const expected = process.env.BACKUP_PULL_TOKEN;
  const presented = req.headers["x-backup-token"];
  if (!expected || typeof presented !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(presented);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** System administrators through the session, or the machine token. */
function backupAccess(): RequestHandler {
  return (req, res, next) => {
    if (presentedTokenMatches(req)) {
      (req as any).backupMachineCaller = true;
      next();
      return;
    }
    requirePermission("settings", "edit")(req, res, () => {
      const session = (req.session ?? {}) as unknown as {
        isSystemAdmin?: boolean;
      };
      if (!session.isSystemAdmin) {
        res.status(403).json({
          success: false,
          code: "SYSTEM_ADMIN_REQUIRED",
          message: "النسخ الاحتياطي متاح لمدير النظام فقط",
          messageEn:
            "Database backups are available to the system administrator only",
        });
        return;
      }
      next();
    });
  };
}

function sendDump(res: Response, dump: DumpResult): void {
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${dump.fileName}"`,
  );
  res.setHeader("Content-Length", String(dump.sizeBytes));
  res.setHeader("X-Backup-FileName", dump.fileName);
  res.setHeader("X-Backup-Sha256", dump.sha256);
  res.setHeader("X-Backup-SizeBytes", String(dump.sizeBytes));
  res.setHeader("X-Backup-CreatedAt", dump.createdAt);
  const stream = createReadStream(dump.path);
  stream.on("error", (err) => {
    logger.error({ err }, "[Backup] Could not stream the dump");
    res.destroy(err);
  });
  stream.pipe(res);
}

const router = Router();

/**
 * POST /system/backups/run
 * Take a fresh dump and report what it produced. The file stays on the volume
 * (newest KEEP_DUMPS are kept) and can be downloaded from the latest route.
 */
router.post(
  "/system/backups/run",
  backupAccess(),
  async (req, res): Promise<void> => {
    try {
      const dump = await takeDump();
      if (!(req as any).backupMachineCaller) {
        await logActivity({
          req,
          propertyId: null,
          module: "settings",
          action: "أخذ نسخة احتياطية من قاعدة البيانات",
          actionType: "BACKUP",
          details: {
            fileName: dump.fileName,
            sizeBytes: dump.sizeBytes,
            sha256: dump.sha256,
          },
        } as any);
      }
      logger.info(
        { fileName: dump.fileName, sizeBytes: dump.sizeBytes },
        "[Backup] Dump written",
      );
      res.json({
        success: true,
        fileName: dump.fileName,
        sizeBytes: dump.sizeBytes,
        sha256: dump.sha256,
        durationMs: dump.durationMs,
        createdAt: dump.createdAt,
        directory: backupDir(),
      });
    } catch (err: any) {
      logger.error({ err }, "[Backup] Dump failed");
      res.status(500).json({
        success: false,
        code: "BACKUP_FAILED",
        message: "تعذّر أخذ نسخة احتياطية",
        messageEn: "The backup could not be taken",
        error: String(err?.message ?? err),
      });
    }
  },
);

/**
 * GET /system/backups
 * What is on the volume right now.
 */
router.get(
  "/system/backups",
  backupAccess(),
  async (_req, res): Promise<void> => {
    const files = dumpFiles().map((path) => {
      const stat = statSync(path);
      return {
        fileName: path.split("/").pop(),
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      };
    });
    res.json({ success: true, directory: backupDir(), backups: files });
  },
);

/**
 * GET /system/backups/latest/download
 * Stream the newest dump. When none exists yet it takes one first, so a fresh
 * deployment can produce its first copy without a separate call.
 */
router.get(
  "/system/backups/latest/download",
  backupAccess(),
  async (req, res): Promise<void> => {
    try {
      const [newest] = dumpFiles();
      const dump: DumpResult = newest
        ? {
            fileName: newest.split("/").pop()!,
            path: newest,
            sizeBytes: statSync(newest).size,
            sha256: await sha256File(newest),
            durationMs: 0,
            createdAt: statSync(newest).mtime.toISOString(),
          }
        : await takeDump();

      if (!(req as any).backupMachineCaller) {
        await logActivity({
          req,
          propertyId: null,
          module: "settings",
          action: "تنزيل نسخة احتياطية من قاعدة البيانات",
          actionType: "BACKUP_DOWNLOAD",
          details: { fileName: dump.fileName, sizeBytes: dump.sizeBytes },
        } as any);
      }
      sendDump(res, dump);
    } catch (err: any) {
      logger.error({ err }, "[Backup] Download failed");
      res.status(500).json({
        success: false,
        code: "BACKUP_FAILED",
        message: "تعذّر تنزيل النسخة الاحتياطية",
        messageEn: "The backup could not be downloaded",
        error: String(err?.message ?? err),
      });
    }
  },
);

export default router;
