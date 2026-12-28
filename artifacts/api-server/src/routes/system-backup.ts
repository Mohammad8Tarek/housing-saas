import { Router } from "express";
import type { Request, RequestHandler, Response } from "express";
import { createReadStream, statSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { requirePermission } from "../middlewares/permissions.js";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";
import {
  backupDir,
  backupScheduleFacts,
  dumpFiles,
  readRecord,
  takeBackup,
  type BackupRecord,
} from "../lib/backup-scheduler.js";

/**
 * Database backups from inside the API.
 *
 * The database has no public networking, so nothing outside Railway can reach
 * it. The app can: it already holds the credentials. These routes take a
 * pg_dump of the whole database (and check it by restoring it, see
 * lib/backup-scheduler), keep the last few files on a mounted volume, and hand
 * one back over HTTPS so a copy can also live outside this project.
 *
 * Access: a system administrator through the normal session, or a machine
 * caller presenting BACKUP_PULL_TOKEN in `x-backup-token`. The token only ever
 * reads a dump; it cannot touch anything else in the app.
 */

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

function sendDump(res: Response, path: string, record: BackupRecord | null) {
  const size = statSync(path).size;
  const fileName = path.split("/").pop()!;
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.setHeader("Content-Length", String(size));
  res.setHeader("X-Backup-FileName", fileName);
  res.setHeader("X-Backup-SizeBytes", String(size));
  if (record) {
    res.setHeader("X-Backup-Sha256", record.sha256);
    res.setHeader("X-Backup-CreatedAt", record.createdAt);
    res.setHeader("X-Backup-Verified", String(record.verification.verified));
    res.setHeader("X-Backup-Tables", String(record.verification.tables));
  }
  const stream = createReadStream(path);
  stream.on("error", (err) => {
    logger.error({ err }, "[Backup] Could not stream the dump");
    res.destroy(err);
  });
  stream.pipe(res);
}

const router = Router();

/**
 * POST /system/backups/run
 * Take a fresh dump, check it by restoring it, and report the result.
 */
router.post(
  "/system/backups/run",
  backupAccess(),
  async (req, res): Promise<void> => {
    try {
      const record = await takeBackup();
      if (!(req as any).backupMachineCaller) {
        await logActivity({
          req,
          propertyId: null,
          module: "settings",
          action: "أخذ نسخة احتياطية من قاعدة البيانات",
          actionType: "BACKUP",
          details: {
            fileName: record.fileName,
            sizeBytes: record.sizeBytes,
            sha256: record.sha256,
            verified: record.verification.verified,
          },
        } as any);
      }
      res.json({
        success: true,
        ...record,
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
 * What is on the volume right now, with the restore check for each file.
 */
router.get(
  "/system/backups",
  backupAccess(),
  async (_req, res): Promise<void> => {
    const backups = dumpFiles().map((path) => {
      const stat = statSync(path);
      const record = readRecord(path);
      return {
        fileName: path.split("/").pop(),
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        verified: record?.verification.verified ?? null,
        tables: record?.verification.tables ?? null,
        rowCounts: record?.verification.rowCounts ?? null,
        verificationError: record?.verification.error ?? null,
      };
    });
    res.json({
      success: true,
      directory: backupDir(),
      backups,
      schedule: backupScheduleFacts(),
    });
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
      let resolved = newest;
      if (!resolved) {
        const fresh = await takeBackup();
        resolved = `${backupDir()}/${fresh.fileName}`;
      }
      const record = readRecord(resolved);

      if (!(req as any).backupMachineCaller) {
        await logActivity({
          req,
          propertyId: null,
          module: "settings",
          action: "تنزيل نسخة احتياطية من قاعدة البيانات",
          actionType: "BACKUP_DOWNLOAD",
          details: {
            fileName: resolved.split("/").pop(),
            sizeBytes: statSync(resolved).size,
          },
        } as any);
      }
      sendDump(res, resolved, record);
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
