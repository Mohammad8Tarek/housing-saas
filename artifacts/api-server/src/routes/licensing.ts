/**
 * Licensing & activation API.
 *
 * Reads:  GET /licensing/status            (any signed-in user, own property)
 *         GET /licensing/overview          (super admin)
 *         GET /licensing/properties/:propertyId/history (super admin)
 * Writes: POST /licensing/properties/:propertyId/license  (issue / extend)
 *         POST /licensing/properties/:propertyId/suspend  (full lock, manual)
 *         POST /licensing/properties/:propertyId/resume
 *
 * Every write is super-admin only: issuing a license is the platform owner's
 * decision, never a property admin's.
 */
import { Router } from "express";
import { pool } from "@workspace/db";
import { requireAuth, requireSuperAdmin } from "../middlewares/permissions.js";
import { assertPropertyAccess, getTenantId, su } from "../lib/request-utils.js";
import { validate } from "../middlewares/validate.js";
import {
  LicenseIssueBody,
  LicensePropertyParams,
  LicenseStatusQuery,
  LicenseSuspendBody,
} from "../validation/schemas.js";
import {
  countBeds,
  getLicenseRow,
  getLicenseState,
  issueLicense,
  resolveLicenseEnd,
  resumeLicense,
  suspendLicense,
} from "../lib/licensing.js";
import { logActivity } from "../lib/activity-logger.js";
import { logger } from "../lib/logger.js";
import { toCsv, type CsvColumn } from "../lib/csv.js";

const router: Router = Router();

async function propertyExists(propertyId: number): Promise<boolean> {
  const res = await pool.query(
    `SELECT id FROM public.properties WHERE id = $1 LIMIT 1`,
    [propertyId],
  );
  return Boolean(res.rows?.[0]);
}

// ─── Status for the in-app banner (any signed-in user of that property) ─────
router.get(
  "/licensing/status",
  requireAuth,
  validate({ query: LicenseStatusQuery }),
  async (req, res): Promise<void> => {
    try {
      const propertyId =
        Number((req.query as any)?.propertyId) || Number(getTenantId(req));
      if (!propertyId) {
        res.status(400).json({
          error: "معرّف الفندق مطلوب",
          errorEn: "propertyId is required",
        });
        return;
      }
      if (!assertPropertyAccess(req, res, propertyId)) return;

      const state = await getLicenseState(propertyId, { cache: true });
      res.json(state);
    } catch (err: any) {
      logger.error({ err }, "[licensing/status] error");
      res.status(500).json({
        error: "تعذّرت قراءة حالة الترخيص",
        errorEn: "Failed to read the license state",
      });
    }
  },
);

// ─── Super admin: every property with its license state ────────────────────
/** Every property with its license state, in the order the screen lists them. */
async function collectOverviewRows() {
  const props = await pool.query(
    `SELECT id, name, code, schema_name, status
       FROM public.properties
      ORDER BY id`,
  );
  const rows = [];
  for (const p of props.rows ?? []) {
    const state = await getLicenseState(Number(p.id));
    rows.push({
      ...state,
      propertyId: Number(p.id),
      name: p.name,
      code: p.code,
      schemaName: p.schema_name,
      propertyStatus: p.status,
    });
  }
  return rows;
}

type OverviewRow = Awaited<ReturnType<typeof collectOverviewRows>>[number];

router.get(
  "/licensing/overview",
  requireSuperAdmin(),
  async (_req, res): Promise<void> => {
    try {
      const rows = await collectOverviewRows();
      res.json({ properties: rows, generatedAt: new Date().toISOString() });
    } catch (err: any) {
      logger.error({ err }, "[licensing/overview] error");
      res.status(500).json({
        error: "تعذّر تحميل التراخيص",
        errorEn: "Failed to read licenses",
      });
    }
  },
);

/** The license state in the words the screen uses. */
const LICENSE_STATUS_AR: Record<string, string> = {
  active: "سارية",
  expired: "منتهية",
  suspended: "موقوفة",
  not_started: "لم تبدأ",
  missing: "بدون رخصة",
};

/** A property's own state, in the words the rest of the screens use. */
const PROPERTY_STATUS_AR: Record<string, string> = {
  active: "نشط",
  inactive: "موقوف",
  suspended: "موقوف",
  archived: "مؤرشف",
};

const day = (value: string | null): string =>
  value ? String(value).slice(0, 10) : "";

// ─── Super admin: the license register as a file ───────────────────────────
router.get(
  "/licensing/overview/export.csv",
  requireSuperAdmin(),
  async (_req, res): Promise<void> => {
    try {
      const rows = await collectOverviewRows();
      const columns: CsvColumn<OverviewRow>[] = [
        {
          key: "name",
          headerAr: "الفندق",
          headerEn: "Property",
          value: (r) => r.name,
        },
        {
          key: "code",
          headerAr: "الكود",
          headerEn: "Code",
          value: (r) => r.code,
        },
        {
          key: "status",
          headerAr: "حالة الرخصة",
          headerEn: "License status",
          value: (r) => LICENSE_STATUS_AR[r.status] ?? r.status,
        },
        {
          key: "plan",
          headerAr: "الخطة",
          headerEn: "Plan",
          value: (r) => r.plan ?? "",
        },
        {
          key: "startsAt",
          headerAr: "بداية الرخصة",
          headerEn: "Starts",
          value: (r) => day(r.startsAt),
        },
        {
          key: "endsAt",
          headerAr: "نهاية الرخصة",
          headerEn: "Ends",
          value: (r) => day(r.endsAt),
        },
        {
          key: "daysLeft",
          headerAr: "الأيام المتبقية",
          headerEn: "Days left",
          value: (r) => (r.daysLeft === null ? "" : r.daysLeft),
        },
        {
          key: "bedCap",
          headerAr: "سقف الأسرّة",
          headerEn: "Bed cap",
          value: (r) => (r.bedCap === null ? "" : r.bedCap),
        },
        {
          key: "bedCount",
          headerAr: "الأسرّة الحالية",
          headerEn: "Beds",
          value: (r) => (r.bedCount === null ? "" : r.bedCount),
        },
        {
          key: "bedsRemaining",
          headerAr: "الأسرّة المتبقية",
          headerEn: "Beds remaining",
          value: (r) => (r.bedsRemaining === null ? "" : r.bedsRemaining),
        },
        {
          key: "propertyStatus",
          headerAr: "حالة الفندق",
          headerEn: "Property status",
          value: (r) => {
            const st = String(r.propertyStatus ?? "");
            return st ? (PROPERTY_STATUS_AR[st.toLowerCase()] ?? st) : "";
          },
        },
        {
          key: "suspendReason",
          headerAr: "سبب الإيقاف",
          headerEn: "Suspension reason",
          value: (r) => r.suspendReason ?? "",
        },
      ];
      const body = toCsv(rows, columns);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="licenses-${stamp}.csv"`,
      );
      res.send(body);
    } catch (err: any) {
      logger.error({ err }, "[licensing/overview/export] error");
      res.status(500).json({
        error: "تعذّر تصدير التراخيص",
        errorEn: "Failed to export licenses",
      });
    }
  },
);

router.get(
  "/licensing/properties/:propertyId/history",
  requireSuperAdmin(),
  validate({ params: LicensePropertyParams }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = Number((req.params as any).propertyId);
      const events = await pool.query(
        `SELECT id, action, plan, starts_at, ends_at, bed_cap,
                previous_ends_at, previous_bed_cap, actor_username, note, created_at
           FROM public.property_license_events
          WHERE property_id = $1
          ORDER BY created_at DESC, id DESC
          LIMIT 200`,
        [propertyId],
      );
      res.json({ events: events.rows ?? [] });
    } catch (err: any) {
      logger.error({ err }, "[licensing/history] error");
      res.status(500).json({
        error: "تعذّر تحميل سجل الترخيص",
        errorEn: "Failed to read the license history",
      });
    }
  },
);

// ─── Super admin: issue or extend ─────────────────────────────────────────
router.post(
  "/licensing/properties/:propertyId/license",
  requireSuperAdmin(),
  validate({ params: LicensePropertyParams, body: LicenseIssueBody }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = Number((req.params as any).propertyId);
      if (!(await propertyExists(propertyId))) {
        res
          .status(404)
          .json({ error: "الفندق غير موجود", errorEn: "Property not found" });
        return;
      }

      const body = req.body as {
        plan?: "monthly" | "annual" | "custom";
        months?: number;
        endsAt?: string | null;
        bedCap?: number;
        note?: string | null;
      };

      const plan = body.plan ?? "custom";
      const existing = await getLicenseRow(propertyId);
      const now = new Date();

      // An extension adds time to the current end date, not to today, so a
      // property never loses the days it already paid for.
      if (body.endsAt && Number.isNaN(new Date(body.endsAt).getTime())) {
        res.status(400).json({
          error: "تاريخ الانتهاء غير صالح",
          errorEn: "endsAt is not a valid date",
        });
        return;
      }
      const endsAt = resolveLicenseEnd({
        existing,
        plan,
        months: body.months ?? null,
        endsAt: body.endsAt ? new Date(body.endsAt) : null,
        now,
      });
      if (endsAt.getTime() <= now.getTime()) {
        res.status(400).json({
          error: "تاريخ انتهاء الترخيص يجب أن يكون في المستقبل",
          errorEn: "The license end date must be in the future",
        });
        return;
      }

      const bedCap =
        body.bedCap !== undefined && body.bedCap !== null
          ? Math.max(0, Math.floor(Number(body.bedCap)))
          : (existing?.bedCap ?? (await countBeds(propertyId)));

      const actor = su(req);
      const row = await issueLicense({
        propertyId,
        plan,
        startsAt: now,
        endsAt,
        bedCap,
        note: body.note ?? null,
        actor: { userId: actor.userId ?? null, username: actor.username },
      });

      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: `إصدار/تجديد رخصة الفندق: ${plan} حتى ${endsAt.toISOString().slice(0, 10)} بسقف ${bedCap} سرير`,
        actionType: "UPDATE",
        module: "properties",
        entityType: "property_license",
        entityId: row.id,
        details: {
          plan,
          endsAt: endsAt.toISOString(),
          bedCap,
          previous: existing,
        },
      });

      const state = await getLicenseState(propertyId);
      res.status(200).json({ license: state });
    } catch (err: any) {
      logger.error({ err }, "[licensing/issue] error");
      res
        .status(500)
        .json({ error: err?.message || "Failed to issue the license" });
    }
  },
);

// ─── Super admin: manual suspension (full lock) ───────────────────────────
router.post(
  "/licensing/properties/:propertyId/suspend",
  requireSuperAdmin(),
  validate({ params: LicensePropertyParams, body: LicenseSuspendBody }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = Number((req.params as any).propertyId);
      if (!(await propertyExists(propertyId))) {
        res
          .status(404)
          .json({ error: "الفندق غير موجود", errorEn: "Property not found" });
        return;
      }
      const reason = (req.body as any)?.reason ?? null;
      const actor = su(req);
      await suspendLicense(propertyId, reason, {
        userId: actor.userId ?? null,
        username: actor.username,
      });

      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: `إيقاف تشغيل الفندق${reason ? `: ${reason}` : ""}`,
        actionType: "UPDATE",
        module: "properties",
        entityType: "property_license",
        entityId: propertyId,
        severity: "warning",
      });

      res.json({ license: await getLicenseState(propertyId) });
    } catch (err: any) {
      logger.error({ err }, "[licensing/suspend] error");
      res
        .status(500)
        .json({ error: err?.message || "Failed to suspend the property" });
    }
  },
);

router.post(
  "/licensing/properties/:propertyId/resume",
  requireSuperAdmin(),
  validate({ params: LicensePropertyParams }),
  async (req, res): Promise<void> => {
    try {
      const propertyId = Number((req.params as any).propertyId);
      if (!(await propertyExists(propertyId))) {
        res
          .status(404)
          .json({ error: "الفندق غير موجود", errorEn: "Property not found" });
        return;
      }
      const actor = su(req);
      await resumeLicense(propertyId, {
        userId: actor.userId ?? null,
        username: actor.username,
      });

      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "إعادة تفعيل تشغيل الفندق",
        actionType: "UPDATE",
        module: "properties",
        entityType: "property_license",
        entityId: propertyId,
      });

      res.json({ license: await getLicenseState(propertyId) });
    } catch (err: any) {
      logger.error({ err }, "[licensing/resume] error");
      res
        .status(500)
        .json({ error: err?.message || "Failed to resume the property" });
    }
  },
);

export default router;
