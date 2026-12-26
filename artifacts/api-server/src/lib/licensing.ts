/**
 * Property licensing & activation (offline, database-backed).
 *
 * A license is one row per property in the public schema. There is no external
 * license server: everything is validated against this database, so the app
 * keeps working with no internet access.
 *
 * States are DERIVED from the row, never stored:
 *   suspended   → suspended_at IS NOT NULL  (manual, full lock, by the owner)
 *   not_started → starts_at > now()
 *   expired     → ends_at <= now()          (automatic, read-only)
 *   missing     → no row at all             (unlicensed, read-only)
 *   active      → otherwise
 *
 * Fail-closed rules:
 *   • No license row, an expired license, or a license that has not started yet
 *     blocks every write on that property (read-only).
 *   • A suspended property blocks reads too, and sign-in for its users.
 *   • A database error while reading the license is treated as "unlicensed".
 *   • Super admins (the platform owner) bypass every check, so an owner can
 *     never lock himself out of a property.
 *   • LICENSE_ENFORCEMENT=off is the documented emergency kill-switch.
 */
import type { RequestHandler } from "express";
import { pool } from "@workspace/db";
import { safeSchemaName } from "./pg-ident.js";
import { getTenantId } from "./request-utils.js";
import { logger } from "./logger.js";

export const LICENSE_WARNING_DAYS = 30;
export const LICENSE_URGENT_DAYS = 7;
/** Demo / pre-existing properties are grandfathered far into the future. */
export const LEGACY_ENDS_AT = "2099-12-31T23:59:59.000Z";
export const LEGACY_HEADROOM_RATIO = 0.25;
export const LICENSE_PLANS = ["monthly", "annual", "custom", "legacy"] as const;
export type LicensePlan = (typeof LICENSE_PLANS)[number];

export type LicenseStatus =
  | "active"
  | "expired"
  | "suspended"
  | "missing"
  | "not_started";

export type LicenseWarning =
  | "none"
  | "notice"
  | "urgent"
  | "expired"
  | "suspended";

export interface LicenseRow {
  id: number;
  propertyId: number;
  plan: string;
  startsAt: Date;
  endsAt: Date;
  bedCap: number;
  issuedByUserId: number | null;
  issuedByUsername: string | null;
  suspendedAt: Date | null;
  suspendedByUsername: string | null;
  suspendReason: string | null;
  note: string | null;
  updatedAt: Date;
}

export interface LicenseState {
  propertyId: number;
  status: LicenseStatus;
  plan: string | null;
  startsAt: string | null;
  endsAt: string | null;
  /** Whole days left (0 when it expires today); null when there is no license. */
  daysLeft: number | null;
  bedCap: number | null;
  bedCount: number | null;
  /** bedCap - bedCount. Negative means the property is already over its cap. */
  bedsRemaining: number | null;
  canWrite: boolean;
  canSignIn: boolean;
  canAddBeds: boolean;
  warning: LicenseWarning;
  messageAr: string;
  messageEn: string;
  suspendedAt: string | null;
  suspendReason: string | null;
}

export interface BedDecision {
  allowed: boolean;
  code?: string;
  messageAr?: string;
  messageEn?: string;
}

const DAY_MS = 86_400_000;

export function enforcementEnabled(): boolean {
  return String(process.env.LICENSE_ENFORCEMENT ?? "").toLowerCase() !== "off";
}

function isSuperAdminSession(req: any): boolean {
  if (!req?.session) return false;
  if (req.session.isSystemAdmin) return true;
  const role = String(req.session.userRole ?? "").toLowerCase();
  return role === "super_admin" || role === "system_admin";
}

// ─── Pure decision logic (unit-tested without a database) ──────────────────

/**
 * Turn a license row (or its absence) into the property's licensing state.
 * `bedCount` is optional so the cheap per-request gate never has to count beds.
 */
export function evaluateLicenseState(
  row: LicenseRow | null,
  bedCount: number | null = null,
  now: Date = new Date(),
): LicenseState {
  const base: LicenseState = {
    propertyId: row?.propertyId ?? 0,
    status: "missing",
    plan: null,
    startsAt: null,
    endsAt: null,
    daysLeft: null,
    bedCap: null,
    bedCount,
    bedsRemaining: null,
    canWrite: false,
    canSignIn: true,
    canAddBeds: false,
    warning: "expired",
    messageAr: "لا يوجد ترخيص للنظام لهذا الفندق. النظام في وضع القراءة فقط.",
    messageEn:
      "This property has no license. The system is read-only until a license is issued.",
    suspendedAt: null,
    suspendReason: null,
  };

  if (!row) return base;

  const endsAt = new Date(row.endsAt);
  const startsAt = new Date(row.startsAt);
  const daysLeft = Math.max(
    0,
    Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS),
  );
  const bedsRemaining =
    bedCount === null ? null : Number(row.bedCap) - Number(bedCount);

  const state: LicenseState = {
    ...base,
    propertyId: row.propertyId,
    plan: row.plan,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    daysLeft,
    bedCap: Number(row.bedCap),
    bedsRemaining,
    suspendedAt: row.suspendedAt
      ? new Date(row.suspendedAt).toISOString()
      : null,
    suspendReason: row.suspendReason ?? null,
  };

  // 1. Manual suspension: full lock, including sign-in.
  if (row.suspendedAt) {
    return {
      ...state,
      status: "suspended",
      canWrite: false,
      canSignIn: false,
      canAddBeds: false,
      warning: "suspended",
      messageAr:
        "تم إيقاف النظام لهذا الفندق. تواصل مع مالك النظام لإعادة التفعيل.",
      messageEn:
        "This property's operation has been suspended. Contact the system owner to reactivate it.",
    };
  }

  // 2. Not started yet: read-only until the start date.
  if (startsAt.getTime() > now.getTime()) {
    return {
      ...state,
      status: "not_started",
      canWrite: false,
      canSignIn: true,
      canAddBeds: false,
      warning: "notice",
      messageAr: `الرخصة تبدأ في ${startsAt.toISOString().slice(0, 10)}. الوصول للقراءة فقط حتى ذلك التاريخ.`,
      messageEn: `The license starts on ${startsAt.toISOString().slice(0, 10)}. Access is read-only until then.`,
    };
  }

  // 3. Expired: read-only, automatic.
  if (endsAt.getTime() <= now.getTime()) {
    return {
      ...state,
      status: "expired",
      canWrite: false,
      canSignIn: true,
      canAddBeds: false,
      warning: "expired",
      messageAr:
        "انتهى ترخيص النظام لهذا الفندق. النظام في وضع القراءة فقط: يمكنك العرض والتقارير، لكن لا يمكن الإضافة أو التعديل. تواصل مع مالك النظام للتجديد.",
      messageEn:
        "The property license has expired. The system is read-only: you can view and report, but nothing can be added or changed. Contact the system owner to renew.",
    };
  }

  // 4. Active: writes allowed, bed growth bounded by the cap.
  const underCap = bedsRemaining === null ? true : bedsRemaining > 0;
  const urgent = daysLeft <= LICENSE_URGENT_DAYS;
  const notice = daysLeft <= LICENSE_WARNING_DAYS;
  return {
    ...state,
    status: "active",
    canWrite: true,
    canSignIn: true,
    canAddBeds: underCap,
    warning: urgent ? "urgent" : notice ? "notice" : "none",
    messageAr: notice
      ? `ترخيص النظام ينتهي بعد ${daysLeft} يوم. جدّده قبل ${endsAt.toISOString().slice(0, 10)} لتفادي تحويل النظام إلى القراءة فقط.`
      : "",
    messageEn: notice
      ? `The property license ends in ${daysLeft} day(s), on ${endsAt.toISOString().slice(0, 10)}. Renew before then to avoid read-only mode.`
      : "",
  };
}

/**
 * Can this property add `requestedBeds` more beds?
 * Expiry/suspension wins over the cap: an expired license can never grow.
 */
export function evaluateBedGrowth(
  state: LicenseState,
  requestedBeds: number,
): BedDecision {
  const beds = Math.max(0, Math.floor(Number(requestedBeds) || 0));

  if (state.status === "suspended") {
    return {
      allowed: false,
      code: "LICENSE_SUSPENDED",
      messageAr:
        "تم إيقاف النظام لهذا الفندق. لا يمكن إضافة أسرّة. تواصل مع مالك النظام.",
      messageEn:
        "This property's operation is suspended. No beds can be added. Contact the system owner.",
    };
  }

  if (state.status === "missing") {
    return {
      allowed: false,
      code: "LICENSE_MISSING",
      messageAr:
        "لا يوجد ترخيص للنظام لهذا الفندق. لا يمكن إضافة أسرّة قبل إصدار ترخيص من مالك النظام.",
      messageEn:
        "This property has no license. Beds cannot be added until the system owner issues one.",
    };
  }

  if (state.status === "expired" || state.status === "not_started") {
    return {
      allowed: false,
      code: "LICENSE_EXPIRED",
      messageAr:
        "ترخيص النظام غير ساري لهذا الفندق. لا يمكن إضافة أسرّة قبل التجديد.",
      messageEn:
        "The property license is not valid. Beds cannot be added until it is renewed.",
    };
  }

  if (beds === 0) return { allowed: true };

  const cap = Number(state.bedCap ?? 0);
  const current = Number(state.bedCount ?? 0);
  if (current + beds > cap) {
    const extra = current + beds - cap;
    return {
      allowed: false,
      code: "LICENSE_BED_CAP_EXCEEDED",
      messageAr: `سقف الأسرّة المرخّص لهذا الفندق ${cap} سرير، والمشغول حالياً ${current}. هذه العملية تحتاج ${beds} سرير إضافي (${extra} فوق السقف). رخّص أسرّة أكثر أولاً.`,
      messageEn: `This property is licensed for ${cap} beds and currently holds ${current}. This operation needs ${beds} more (${extra} over the cap). License more beds first.`,
    };
  }

  return { allowed: true };
}

/**
 * Add calendar months in UTC, clamping the day (31 Jan + 1 month = 28/29 Feb,
 * never 3 March).
 */
export function addMonthsUtc(base: Date, months: number): Date {
  const d = new Date(base.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + Math.trunc(months));
  const lastDay = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/**
 * The end date a new issue/extension should get.
 *
 * An extension starts from the CURRENT end date while it is still in the
 * future, so a customer never loses the days they already paid for. An exact
 * `endsAt` always wins. `months` defaults by plan (monthly 1, annual 12).
 */
export function resolveLicenseEnd(input: {
  existing: LicenseRow | null;
  plan: string;
  months?: number | null;
  endsAt?: Date | null;
  now?: Date;
}): Date {
  const now = input.now ?? new Date();
  if (input.endsAt) return new Date(input.endsAt.getTime());
  const months =
    Number(input.months) ||
    (input.plan === "annual" ? 12 : input.plan === "monthly" ? 1 : 12);
  const base =
    input.existing && new Date(input.existing.endsAt) > now
      ? new Date(input.existing.endsAt)
      : now;
  return addMonthsUtc(base, months);
}

// ─── Database access ───────────────────────────────────────────────────────

interface Queryable {
  query: (text: string, params?: any[]) => Promise<{ rows: any[] }>;
}

function mapRow(r: any): LicenseRow {
  return {
    id: Number(r.id),
    propertyId: Number(r.property_id),
    plan: String(r.plan ?? "custom"),
    startsAt: new Date(r.starts_at),
    endsAt: new Date(r.ends_at),
    bedCap: Number(r.bed_cap ?? 0),
    issuedByUserId: r.issued_by_user_id ? Number(r.issued_by_user_id) : null,
    issuedByUsername: r.issued_by_username ?? null,
    suspendedAt: r.suspended_at ? new Date(r.suspended_at) : null,
    suspendedByUsername: r.suspended_by_username ?? null,
    suspendReason: r.suspend_reason ?? null,
    note: r.note ?? null,
    updatedAt: r.updated_at ? new Date(r.updated_at) : new Date(),
  };
}

export async function getLicenseRow(
  propertyId: number,
  db: Queryable = pool as unknown as Queryable,
): Promise<LicenseRow | null> {
  if (!Number.isInteger(Number(propertyId)) || Number(propertyId) <= 0)
    return null;
  const res = await db.query(
    `SELECT id, property_id, plan, starts_at, ends_at, bed_cap,
            issued_by_user_id, issued_by_username,
            suspended_at, suspended_by_username, suspend_reason,
            note, updated_at
       FROM public.property_licenses
      WHERE property_id = $1
      LIMIT 1`,
    [Number(propertyId)],
  );
  const row = res.rows?.[0];
  return row ? mapRow(row) : null;
}

export async function getPropertySchemaName(
  propertyId: number,
  db: Queryable = pool as unknown as Queryable,
): Promise<string | null> {
  const res = await db.query(
    `SELECT schema_name FROM public.properties WHERE id = $1 LIMIT 1`,
    [Number(propertyId)],
  );
  const name = res.rows?.[0]?.schema_name;
  return name ? String(name) : null;
}

/** Beds held by a property = sum of active rooms' capacity. */
export async function countBeds(
  propertyId: number,
  db: Queryable = pool as unknown as Queryable,
): Promise<number> {
  const schema = await getPropertySchemaName(propertyId, db);
  if (!schema) return 0;
  try {
    const res = await db.query(
      `SELECT COALESCE(SUM(capacity), 0)::int AS beds
         FROM "${safeSchemaName(schema)}".rooms
        WHERE is_active = true`,
    );
    return Number(res.rows?.[0]?.beds ?? 0);
  } catch (err: any) {
    // A property whose schema is not provisioned yet holds no beds.
    if (String(err?.message ?? "").includes("does not exist")) return 0;
    throw err;
  }
}

const stateCache = new Map<number, { at: number; state: LicenseState }>();
const STATE_CACHE_TTL_MS = 15_000;

export function invalidateLicenseCache(propertyId?: number): void {
  if (propertyId === undefined) stateCache.clear();
  else stateCache.delete(Number(propertyId));
}

/**
 * Full state for a property, including its bed count.
 * `cache` is for the per-page-load banner endpoint; mutations and gates read
 * the row fresh so a suspension takes effect immediately.
 */
export async function getLicenseState(
  propertyId: number,
  opts: { cache?: boolean; now?: Date } = {},
  db: Queryable = pool as unknown as Queryable,
): Promise<LicenseState> {
  const id = Number(propertyId);
  if (opts.cache) {
    const hit = stateCache.get(id);
    if (hit && Date.now() - hit.at < STATE_CACHE_TTL_MS) return hit.state;
  }

  let row: LicenseRow | null = null;
  let beds: number | null = null;
  try {
    row = await getLicenseRow(id, db);
    beds = await countBeds(id, db);
  } catch (err: any) {
    logger.error({ err }, "[licensing] state lookup failed — failing closed");
    row = null;
  }

  const state = evaluateLicenseState(row, beds, opts.now ?? new Date());
  if (opts.cache) stateCache.set(id, { at: Date.now(), state });
  return state;
}

export type BedGrowthCheck =
  | { ok: true; state: LicenseState }
  | { ok: false; state: LicenseState; decision: BedDecision };

/** Gate for any operation that would add beds to a property. */
export async function checkBedGrowth(
  propertyId: number,
  requestedBeds: number,
  db: Queryable = pool as unknown as Queryable,
): Promise<BedGrowthCheck> {
  const state = await getLicenseState(propertyId, {}, db);
  const decision = evaluateBedGrowth(state, requestedBeds);
  return decision.allowed
    ? { ok: true, state }
    : { ok: false, state, decision };
}

/** The JSON body every licensing block returns (bilingual, with the numbers). */
export function licensingErrorBody(state: LicenseState, decision: BedDecision) {
  return {
    error: decision.messageAr,
    errorEn: decision.messageEn,
    code: decision.code ?? "LICENSE_BLOCKED",
    license: {
      status: state.status,
      bedCap: state.bedCap,
      bedCount: state.bedCount,
      bedsRemaining: state.bedsRemaining,
      endsAt: state.endsAt,
      daysLeft: state.daysLeft,
    },
  };
}

// ─── Mutations (super admin only, enforced by the router) ──────────────────

export interface LicenseActor {
  userId?: number | null;
  username?: string | null;
}

export interface IssueLicenseInput {
  propertyId: number;
  plan: string;
  startsAt: Date;
  endsAt: Date;
  bedCap: number;
  note?: string | null;
  actor?: LicenseActor;
}

/** Issue a first license or extend/replace the current one. */
export async function issueLicense(
  input: IssueLicenseInput,
  db: Queryable = pool as unknown as Queryable,
): Promise<LicenseRow> {
  const previous = await getLicenseRow(input.propertyId, db);

  const res = await db.query(
    `INSERT INTO public.property_licenses
       (property_id, plan, starts_at, ends_at, bed_cap, issued_by_user_id,
        issued_by_username, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (property_id) DO UPDATE SET
       plan = EXCLUDED.plan,
       starts_at = EXCLUDED.starts_at,
       ends_at = EXCLUDED.ends_at,
       bed_cap = EXCLUDED.bed_cap,
       issued_by_user_id = EXCLUDED.issued_by_user_id,
       issued_by_username = EXCLUDED.issued_by_username,
       note = COALESCE(EXCLUDED.note, public.property_licenses.note),
       updated_at = now()
     RETURNING id`,
    [
      input.propertyId,
      input.plan,
      input.startsAt.toISOString(),
      input.endsAt.toISOString(),
      input.bedCap,
      input.actor?.userId ?? null,
      input.actor?.username ?? null,
      input.note ?? null,
    ],
  );
  const licenseId = Number(res.rows?.[0]?.id ?? 0);

  await db.query(
    `INSERT INTO public.property_license_events
       (property_id, license_id, action, plan, starts_at, ends_at, bed_cap,
        previous_ends_at, previous_bed_cap, actor_user_id, actor_username, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      input.propertyId,
      licenseId,
      previous ? "extended" : "issued",
      input.plan,
      input.startsAt.toISOString(),
      input.endsAt.toISOString(),
      input.bedCap,
      previous ? previous.endsAt.toISOString() : null,
      previous ? previous.bedCap : null,
      input.actor?.userId ?? null,
      input.actor?.username ?? null,
      input.note ?? null,
    ],
  );

  invalidateLicenseCache(input.propertyId);
  const row = await getLicenseRow(input.propertyId, db);
  if (!row) throw new Error("License could not be saved");
  return row;
}

/** Manual full lock: stops the property's operation immediately. */
export async function suspendLicense(
  propertyId: number,
  reason: string | null,
  actor: LicenseActor = {},
  db: Queryable = pool as unknown as Queryable,
): Promise<LicenseRow> {
  const existing = await getLicenseRow(propertyId, db);
  if (!existing) {
    const beds = await countBeds(propertyId, db);
    await db.query(
      `INSERT INTO public.property_licenses
         (property_id, plan, starts_at, ends_at, bed_cap, suspended_at,
          suspended_by_user_id, suspended_by_username, suspend_reason)
       VALUES ($1, 'custom', now(), now(), $2, now(), $3, $4, $5)
       ON CONFLICT (property_id) DO NOTHING`,
      [propertyId, beds, actor.userId ?? null, actor.username ?? null, reason],
    );
  } else {
    await db.query(
      `UPDATE public.property_licenses
          SET suspended_at = now(),
              suspended_by_user_id = $2,
              suspended_by_username = $3,
              suspend_reason = $4,
              updated_at = now()
        WHERE property_id = $1`,
      [propertyId, actor.userId ?? null, actor.username ?? null, reason],
    );
  }

  await db.query(
    `INSERT INTO public.property_license_events
       (property_id, license_id, action, plan, starts_at, ends_at, bed_cap,
        actor_user_id, actor_username, note)
     SELECT $1, l.id, 'suspended', l.plan, l.starts_at, l.ends_at, l.bed_cap,
            $2, $3, $4
       FROM public.property_licenses l WHERE l.property_id = $1`,
    [propertyId, actor.userId ?? null, actor.username ?? null, reason],
  );

  invalidateLicenseCache(propertyId);
  const row = await getLicenseRow(propertyId, db);
  if (!row) throw new Error("License could not be suspended");
  return row;
}

export async function resumeLicense(
  propertyId: number,
  actor: LicenseActor = {},
  db: Queryable = pool as unknown as Queryable,
): Promise<LicenseRow | null> {
  await db.query(
    `UPDATE public.property_licenses
        SET suspended_at = NULL,
            suspended_by_user_id = NULL,
            suspended_by_username = NULL,
            suspend_reason = NULL,
            updated_at = now()
      WHERE property_id = $1`,
    [propertyId],
  );
  await db.query(
    `INSERT INTO public.property_license_events
       (property_id, license_id, action, plan, starts_at, ends_at, bed_cap,
        actor_user_id, actor_username)
     SELECT $1, l.id, 'resumed', l.plan, l.starts_at, l.ends_at, l.bed_cap,
            $2, $3
       FROM public.property_licenses l WHERE l.property_id = $1`,
    [propertyId, actor.userId ?? null, actor.username ?? null],
  );
  invalidateLicenseCache(propertyId);
  return await getLicenseRow(propertyId, db);
}

/**
 * Grandfather every property that has no license yet: valid until 2099 with a
 * cap of its current beds + 25% headroom. Runs after the seeder, so demo data
 * keeps working on a fresh install and existing installs are covered on boot.
 */
export async function ensureLegacyLicenses(
  db: Queryable = pool as unknown as Queryable,
): Promise<{ created: number }> {
  const props = await db.query(
    `SELECT p.id
       FROM public.properties p
       LEFT JOIN public.property_licenses l ON l.property_id = p.id
      WHERE l.id IS NULL
      ORDER BY p.id`,
  );
  let created = 0;
  for (const row of props.rows ?? []) {
    const propertyId = Number(row.id);
    try {
      const beds = await countBeds(propertyId, db);
      const cap = Math.max(1, Math.ceil(beds * (1 + LEGACY_HEADROOM_RATIO)));
      await db.query(
        `INSERT INTO public.property_licenses
           (property_id, plan, starts_at, ends_at, bed_cap, issued_by_username, note)
         VALUES ($1, 'legacy', now(), $2, $3, 'system', 'Auto-issued for a property that predates licensing')
         ON CONFLICT (property_id) DO NOTHING`,
        [propertyId, LEGACY_ENDS_AT, cap],
      );
      await db.query(
        `INSERT INTO public.property_license_events
           (property_id, license_id, action, plan, starts_at, ends_at, bed_cap,
            actor_username, note)
         SELECT $1, l.id, 'backfilled', 'legacy', l.starts_at, l.ends_at, l.bed_cap,
                'system', 'Auto-issued for a property that predates licensing'
           FROM public.property_licenses l WHERE l.property_id = $1`,
        [propertyId],
      );
      created++;
    } catch (err: any) {
      logger.warn(
        { err, propertyId },
        "[licensing] legacy license backfill skipped for a property",
      );
    }
  }
  if (created > 0) invalidateLicenseCache();
  return { created };
}

/**
 * Boot-time self-check, run right after the migrations and the legacy backfill.
 * It makes a licensing failure loud and specific in the deploy logs instead of
 * surfacing later as silent 403s: the app still boots (migrations never block
 * boot), but the operator immediately sees what is wrong and what it costs.
 */
export async function verifyLicensingSchema(
  db: Queryable = pool as unknown as Queryable,
): Promise<{ ok: boolean; licensed: number; properties: number }> {
  try {
    const res = await db.query(
      `SELECT (SELECT count(*)::int FROM public.properties) AS properties,
              (SELECT count(*)::int FROM public.property_licenses) AS licensed`,
    );
    const properties = Number(res.rows?.[0]?.properties ?? 0);
    const licensed = Number(res.rows?.[0]?.licensed ?? 0);
    if (licensed < properties) {
      logger.error(
        { properties, licensed },
        "[licensing] SOME PROPERTIES HAVE NO LICENSE — writes on them will be refused until a license is issued",
      );
    } else {
      logger.info(
        { properties, licensed },
        "[licensing] schema ready — every property has a license",
      );
    }
    return { ok: true, licensed, properties };
  } catch (err: any) {
    logger.error(
      { err },
      "[licensing] SCHEMA MISSING — the licensing tables did not migrate. The app boots, but every non-super-admin write will be refused with LICENSE_MISSING. Set LICENSE_ENFORCEMENT=off to bypass until fixed.",
    );
    return { ok: false, licensed: 0, properties: 0 };
  }
}

// ─── Express gates ─────────────────────────────────────────────────────────

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Property-level license gate for the admin API.
 *
 *  • suspended property → every request refused (reads included)
 *  • expired / missing / not-started license → writes refused, reads allowed
 *  • super admin → always allowed
 *
 * Cheap by design: one indexed lookup of the license row, no bed counting.
 */
export function licenseGuard(): RequestHandler {
  return async (req, res, next) => {
    try {
      if (!enforcementEnabled()) return next();
      if (isSuperAdminSession(req)) return next();

      const path = req.path ?? "";
      if (
        path.startsWith("/licensing") ||
        path.startsWith("/auth") ||
        path.startsWith("/health")
      ) {
        return next();
      }

      const propertyId = Number(getTenantId(req));
      if (!propertyId) return next();

      let row: LicenseRow | null = null;
      try {
        row = await getLicenseRow(propertyId);
      } catch (err) {
        // Fail closed: an unreadable license is treated as no license.
        logger.error({ err, propertyId }, "[licensing] guard lookup failed");
        row = null;
      }

      const state = evaluateLicenseState(row);
      const isWrite = WRITE_METHODS.has(String(req.method).toUpperCase());

      if (state.status === "suspended") {
        res.status(403).json({
          error: state.messageAr,
          errorEn: state.messageEn,
          code: "PROPERTY_SUSPENDED",
        });
        return;
      }

      if (isWrite && !state.canWrite) {
        res.status(403).json({
          error: state.messageAr,
          errorEn: state.messageEn,
          code:
            state.status === "missing" ? "LICENSE_MISSING" : "LICENSE_EXPIRED",
        });
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

/** True when the property's operation is suspended (manual full lock). */
export async function isPropertySuspended(
  propertyId: number,
  db: Queryable = pool as unknown as Queryable,
): Promise<boolean> {
  if (!enforcementEnabled()) return false;
  try {
    const row = await getLicenseRow(propertyId, db);
    return Boolean(row?.suspendedAt);
  } catch (err) {
    logger.error({ err, propertyId }, "[licensing] suspension lookup failed");
    // Fail closed: an unreadable license is no proof the property is live.
    return true;
  }
}

/**
 * Resident-portal gate: portal routes are mounted before the admin auth gate,
 * so a suspended property needs its own middleware there. It reads the portal
 * session's property and refuses every portal request with a clear message.
 */
export function portalLicenseGuard(): RequestHandler {
  return async (req, res, next) => {
    try {
      if (!enforcementEnabled()) return next();
      const propertyId = Number(
        (req.session as any)?.portal?.propertyId ??
          (req.session as any)?.propertyId ??
          0,
      );
      if (!propertyId) return next();
      if (!(await isPropertySuspended(propertyId))) return next();
      res.status(403).json({
        success: false,
        code: "PROPERTY_SUSPENDED",
        message: "تم إيقاف النظام لهذا الفندق. تواصل مع إدارة السكن.",
        messageEn:
          "This property's operation has been suspended. Contact your housing administrator.",
      });
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Sign-in gate: a user whose every property is suspended cannot sign in.
 * A user who also belongs to a live property still can, and is blocked
 * per-property by licenseGuard().
 */
export async function isSignInBlockedByLicense(
  propertyIds: number[],
  isSuperAdmin: boolean,
): Promise<{ blocked: boolean; reason: string | null }> {
  if (!enforcementEnabled() || isSuperAdmin) {
    return { blocked: false, reason: null };
  }
  const ids = propertyIds.map(Number).filter((id) => id > 0);
  if (ids.length === 0) return { blocked: false, reason: null };

  for (const id of ids) {
    try {
      const row = await getLicenseRow(id);
      if (!row?.suspendedAt) return { blocked: false, reason: null };
    } catch {
      return { blocked: false, reason: null };
    }
  }
  const first = await getLicenseRow(ids[0]).catch(() => null);
  return { blocked: true, reason: first?.suspendReason ?? null };
}
