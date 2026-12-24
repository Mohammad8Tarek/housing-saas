/**
 * Front office: rates, folios, business date and the end-of-day close.
 *
 * This is the money layer the rest of the Opera-shaped product hangs off: what a
 * stay costs, what the guest owes, and when the hotel's day rolls over.
 *
 * Every handler resolves the property, checks the caller may act in it
 * (assertPropertyAccess) and runs its queries inside withTenant, so all reads
 * and writes stay in that property's own schema. Writes sit behind
 * requireAnyPermission("front_office", ...) and, because this router is mounted
 * after licenseGuard(), an expired licence makes them read-only and a suspended
 * property is refused - with no new licensing logic here.
 */
import { badInput } from "../utils/error-response.js";
import { Router } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import { withTenant } from "@workspace/db";
import {
  denyPermission,
  mayHere,
  requireAnyPermission,
} from "../middlewares/permissions.js";
import {
  freeBeds,
  loadBookings,
  nightsOverlap,
  type Booking,
} from "../lib/booking-clash.js";
import { assertPropertyAccess, getTenantId, su } from "../lib/request-utils.js";
import { logActivity } from "../lib/activity-logger.js";
import { toCsv, type CsvColumn } from "../lib/csv.js";
import { logger } from "../lib/logger.js";
import {
  BOOKS_CURRENCY,
  closedPeriodRefusal,
  postToLedger,
  reverseSource,
} from "../lib/ledger.js";
import { chargeClient, lockClient, uncharge } from "../lib/client-accounts.js";
import { recordMoney } from "../lib/cash-drawer.js";
import {
  currencyOf,
  inBooksCurrency,
  rateOn,
  requireRate,
} from "../lib/exchange.js";
import { Refusal, sendRefusal } from "../lib/refusal.js";
import { folioPostingEntry } from "../lib/ledger-postings.js";

/**
 * A folio line and its journal entry are two records of one event, so the line
 * is written first and the books are told second. A refusal from the ledger - a
 * closed month, a missing account - must never undo the guest's bill: the front
 * desk cannot stop taking money because an accountant closed November. The
 * refusal travels back with the response instead, and the same line never posts
 * twice, because the entry remembers which posting it came from.
 */
type FolioLineRow = {
  id: number;
  folioId: number;
  businessDate: string;
  kind: string;
  source: string | null;
  amount: string | number;
  method: string | null;
  description: string | null;
  code: string | null;
  currency: string | null;
  costCenter?: string | null;
  department?: string | null;
  tenderedCurrency?: string | null;
  tenderedAmount?: string | null;
};

type LedgerOutcome = {
  posted: boolean;
  reason?: string;
  reasonAr?: string;
  entryNo?: string;
};

const text = (value: unknown): string | null => (value ? String(value) : null);

/** A folio_postings row as the ledger needs it. */
function folioLine(folio: Row, row: Row): FolioLineRow {
  return {
    id: Number(row.id),
    folioId: Number(folio.id),
    businessDate: String(row.business_date),
    kind: String(row.kind),
    source: text(row.source),
    amount: String(row.amount),
    method: text(row.method),
    description: text(row.description),
    code: text(row.code),
    currency: text(folio.currency),
    costCenter: text(row.cost_center),
    department: text(row.department),
    tenderedCurrency: text(row.tendered_currency),
    tenderedAmount: text(row.tendered_amount),
  };
}

/** The same call, fed straight from an INSERT ... RETURNING row. */
async function postInsertedLine(
  tenantDb: any,
  folio: Row,
  inserted: any,
): Promise<LedgerOutcome | null> {
  const row = (inserted?.rows ?? [])[0] as Row | undefined;
  return row ? postFolioLine(tenantDb, folioLine(folio, row)) : null;
}

/** What a bill in another currency, or paid in one, adds to its entry. */
async function foreignSide(tenantDb: any, line: FolioLineRow) {
  if (currencyOf(line.currency) === BOOKS_CURRENCY) return {};
  const lines = await tenantDb.execute(
    sql`SELECT id FROM folio_postings WHERE folio_id = ${line.folioId}`,
  );
  const rate = line.tenderedCurrency
    ? await rateOn(tenantDb, line.tenderedCurrency, line.businessDate)
    : null;
  return {
    billLineIds: (lines.rows ?? []).map((row: Row) => Number(row.id)),
    tenderedWorth: rate && round2(Number(line.tenderedAmount) * rate),
  };
}

async function postFolioLine(
  tenantDb: any,
  line: FolioLineRow,
): Promise<LedgerOutcome | null> {
  if (!folioPostingEntry(line)) return null;
  try {
    const entry = folioPostingEntry({
      ...line,
      ...(await foreignSide(tenantDb, line)),
    })!;
    // Two presses at the same instant must not post twice. The lock is held for
    // the rest of the transaction and keyed to this folio line, so the second
    // press waits, then finds the entry the first one wrote.
    await tenantDb.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`front_office:${entry.sourceId ?? 0}`}))`,
    );
    // The original entry is the one whose description is not a void.
    const posted = await tenantDb.execute(
      sql`SELECT entry_no FROM gl_entries
           WHERE source_type = ${entry.sourceType}
             AND source_id = ${entry.sourceId ?? null}
             AND description_ar NOT LIKE 'إلغاء%'
           ORDER BY id
           LIMIT 1`,
    );
    if ((posted.rows ?? []).length > 0) return null;

    const result = await postToLedger(tenantDb, entry);
    return result.posted
      ? { posted: true, entryNo: result.entryNo }
      : { posted: false, reason: result.reason, reasonAr: result.reasonAr };
  } catch (err) {
    logger.warn({ err }, "folio posting did not reach the ledger");
    return {
      posted: false,
      reason: "the ledger could not be reached",
      reasonAr: "تعذر الوصول إلى الدفاتر",
    };
  }
}
import {
  addDays,
  computeStayRate,
  isValidDate,
  nightsBetween,
  round2,
  toAmount,
  type RatePlanLike,
  type RatePriceLike,
  type RateSeasonLike,
} from "../lib/rates.js";
import {
  canCloseFolio,
  folioBalance,
  runningBalance,
  signedAmount,
  summarizePostings,
  validatePostingInput,
} from "../lib/folio.js";
import {
  collectCloseExceptions,
  dayTotals,
  nextBusinessDate,
  previousBusinessDate,
  todayIn,
} from "../lib/business-date.js";

const router: Router = Router();

const BUSINESS_TIMEZONE = process.env.BUSINESS_TIMEZONE || "Africa/Cairo";

type Row = Record<string, any>;

function resolveProperty(req: any, res: any): number | null {
  const propertyId = getTenantId(req);
  if (!propertyId) {
    res
      .status(400)
      .json({ error: "معرّف الفندق مطلوب", errorEn: "propertyId required" });
    return null;
  }
  if (!assertPropertyAccess(req, res, propertyId)) return null;
  return propertyId;
}

function fail(
  res: any,
  err: any,
  tag: string,
  message: string,
  messageEn: string,
): void {
  if (err instanceof Refusal) {
    sendRefusal(res, err);
    return;
  }
  logger.error({ err }, `[front-office/${tag}] Error`);
  res.status(500).json({ error: message, errorEn: messageEn });
}

/** A refusal in both languages, whichever of them the step worded it in. */
function refusal(out: { message?: string }): Record<string, unknown> {
  const { messageEn, messageAr } = out as {
    messageEn?: string;
    messageAr?: string;
  };
  return { error: out.message, errorEn: messageEn, messageAr };
}

// ─── business date ───────────────────────────────────────────────────────────

async function readBusinessDate(tenantDb: any): Promise<Row | null> {
  const res = await tenantDb.execute(
    sql`SELECT id, business_date, status, opened_at, last_closed_at, last_closed_by
          FROM business_dates ORDER BY id LIMIT 1`,
  );
  return (res.rows?.[0] as Row) ?? null;
}

/** The property's business date, creating today's row the first time. */
async function ensureBusinessDate(tenantDb: any): Promise<Row> {
  const existing = await readBusinessDate(tenantDb);
  if (existing) return existing;
  const today = todayIn(BUSINESS_TIMEZONE);
  const created = await tenantDb.execute(
    sql`INSERT INTO business_dates (business_date, status)
        VALUES (${today}, 'open')
        RETURNING id, business_date, status, opened_at, last_closed_at, last_closed_by`,
  );
  return created.rows[0] as Row;
}

async function folioPostings(tenantDb: any, folioId: number): Promise<Row[]> {
  const res = await tenantDb.execute(
    sql`SELECT id, folio_id, business_date, kind, code, description, quantity,
               unit_amount, amount, method, reference, source,
               tendered_currency, tendered_amount, voided_at,
               voided_by, created_by, created_at
          FROM folio_postings WHERE folio_id = ${folioId} ORDER BY id`,
  );
  return (res.rows ?? []) as Row[];
}

/** With `lock`, the bill is held so it cannot close while a line is added. */
async function readFolio(
  tenantDb: any,
  folioId: number,
  lock = false,
): Promise<Row | null> {
  const res = await tenantDb.execute(
    sql`SELECT id, stay_type, profile_id, reservation_id, room_id, room_type,
               guest_name, rate_plan_id, check_in_date, check_out_date, status,
               currency, opened_at, opened_by, closed_at, closed_by, notes
          FROM folios WHERE id = ${folioId} ${lock ? sql`FOR UPDATE` : sql``}`,
  );
  return (res.rows?.[0] as Row) ?? null;
}

function shapeFolio(folio: Row, postings: Row[]) {
  const ledger = runningBalance(
    postings.map((p) => ({
      ...p,
      kind: p.kind,
      amount: toAmount(p.amount),
      voidedAt: p.voided_at,
    })),
  ) as Array<Row & { runningBalance: number }>;
  return {
    id: Number(folio.id),
    stayType: folio.stay_type,
    profileId: folio.profile_id ? Number(folio.profile_id) : null,
    roomId: folio.room_id ? Number(folio.room_id) : null,
    roomType: folio.room_type ?? "",
    guestName: folio.guest_name,
    ratePlanId: folio.rate_plan_id ? Number(folio.rate_plan_id) : null,
    checkInDate: folio.check_in_date,
    checkOutDate: folio.check_out_date,
    status: folio.status,
    currency: folio.currency,
    openedAt: folio.opened_at,
    closedAt: folio.closed_at,
    summary: summarizePostings(
      postings.map((p) => ({
        kind: p.kind,
        amount: toAmount(p.amount),
        voidedAt: p.voided_at,
      })),
    ),
    postings: ledger.map((p) => ({
      id: Number(p.id),
      businessDate: p.business_date,
      kind: p.kind,
      code: p.code,
      description: p.description,
      quantity: toAmount(p.quantity),
      unitAmount: toAmount(p.unit_amount),
      amount: toAmount(p.amount),
      method: p.method,
      reference: p.reference,
      tenderedCurrency: p.tendered_currency ?? null,
      tenderedAmount:
        p.tendered_amount == null ? null : toAmount(p.tendered_amount),
      source: p.source,
      voided: Boolean(p.voided_at),
      createdBy: p.created_by,
      createdAt: p.created_at,
      runningBalance: p.runningBalance,
    })),
  };
}

async function loadRatePlan(
  tenantDb: any,
  ratePlanId: number,
): Promise<{
  plan: RatePlanLike;
  prices: RatePriceLike[];
  seasons: RateSeasonLike[];
  currency: string;
} | null> {
  const res = await tenantDb.execute(
    sql`SELECT id, code, name_en, name_ar, currency, pricing_mode, base_amount,
               tax_percent, included_adults, extra_adult_amount, valid_from,
               valid_to, is_active
          FROM rate_plans WHERE id = ${ratePlanId}`,
  );
  const row = res.rows?.[0] as Row | undefined;
  if (!row) return null;
  const priceRows = await tenantDb.execute(
    sql`SELECT room_type, amount FROM rate_plan_prices WHERE rate_plan_id = ${ratePlanId}`,
  );
  const seasonRows = await tenantDb.execute(
    sql`SELECT name, start_date, end_date, multiplier FROM rate_seasons
         WHERE rate_plan_id = ${ratePlanId} ORDER BY start_date`,
  );
  return {
    currency: String(row.currency ?? ""),
    plan: {
      code: row.code,
      nameEn: row.name_en,
      pricingMode: row.pricing_mode,
      baseAmount: toAmount(row.base_amount),
      taxPercent: toAmount(row.tax_percent),
    },
    prices: (priceRows.rows ?? []).map((p: Row) => ({
      roomType: p.room_type,
      amount: toAmount(p.amount),
    })),
    seasons: (seasonRows.rows ?? []).map((s: Row) => ({
      name: s.name,
      startDate: s.start_date,
      endDate: s.end_date,
      multiplier: toAmount(s.multiplier),
    })),
  };
}

type PlannedNight = {
  date: string;
  seasonName: string | null;
  amount: number;
  tax: number;
  roomPosted: boolean;
  taxPosted: boolean;
};

/** The room's cost centre and department, so the charge reaches the books. */
async function roomDimensions(
  tenantDb: any,
  roomId: number | null,
): Promise<{ costCenter: string; department: string }> {
  if (!roomId) return { costCenter: "", department: "" };
  const res = await tenantDb.execute(
    sql`SELECT cost_center, department FROM rooms WHERE id = ${roomId}`,
  );
  const row = (res.rows ?? [])[0] as Row | undefined;
  return {
    costCenter: String(row?.cost_center ?? ""),
    department: String(row?.department ?? ""),
  };
}

/**
 * What the night audit would post for this folio, up to and including the
 * business date, without writing anything. `rateMissing` says the folio cannot
 * be priced at all - no rate plan, or a plan that prices nothing for this room
 * type - so the caller refuses the whole run instead of posting a silent zero.
 */
async function planNightsUpTo(
  tenantDb: any,
  folio: Row,
  businessDate: string,
): Promise<{
  nights: PlannedNight[];
  rateMissing: boolean;
  currency?: string | null;
}> {
  if (!folio.rate_plan_id) return { nights: [], rateMissing: true };
  const loaded = await loadRatePlan(tenantDb, Number(folio.rate_plan_id));
  if (!loaded) return { nights: [], rateMissing: true };

  const rate = computeStayRate({
    plan: loaded.plan,
    prices: loaded.prices,
    seasons: loaded.seasons,
    checkIn: folio.check_in_date,
    checkOut: folio.check_out_date,
    roomType: folio.room_type,
  });
  if (!rate.lines.length) return { nights: [], rateMissing: true };

  const existing = await folioPostings(tenantDb, Number(folio.id));
  const posted = new Set(
    existing
      // A night someone voided was waived on purpose, so it still counts as
      // dealt with: posting it again at the next close would undo them.
      .filter((p) => p.source === "rate" || p.source === "tax")
      .map((p) => `${p.business_date}|${p.code}`),
  );

  const nights: PlannedNight[] = [];
  for (const line of rate.lines) {
    if (line.date > businessDate) continue;
    const amount = toAmount(line.amount);
    nights.push({
      date: line.date,
      seasonName: line.seasonName ?? null,
      amount,
      tax: round2((amount * toAmount(loaded.plan.taxPercent)) / 100),
      roomPosted: posted.has(`${line.date}|ROOM`),
      taxPosted: posted.has(`${line.date}|TAX`),
    });
  }
  // A bill opened before folios kept their plan's currency says EGP whatever
  // the plan is priced in, and the books must not take dollars for pounds.
  return {
    nights,
    rateMissing: false,
    currency: loaded.currency || text(folio.currency),
  };
}

/**
 * Post the nightly rate (and its tax) for every night up to and including the
 * business date that is not already posted. Idempotent twice over: a night is
 * identified by (folio, business date, code) here, and the database holds the
 * same rule as a unique index, so a second press posts nothing new.
 */
async function postNightsUpTo(
  tenantDb: any,
  folio: Row,
  businessDate: string,
  actor: string,
): Promise<number> {
  const plan = await planNightsUpTo(tenantDb, folio, businessDate);
  if (!plan.nights.length) return 0;
  const billed = { ...folio, currency: plan.currency };
  const dims = await roomDimensions(
    tenantDb,
    folio.room_id ? Number(folio.room_id) : null,
  );

  let postedNow = 0;
  for (const night of plan.nights) {
    if (!night.roomPosted) {
      const roomRow = await tenantDb.execute(
        sql`INSERT INTO folio_postings
              (folio_id, business_date, kind, code, description, quantity,
               unit_amount, amount, source, cost_center, department, created_by)
            VALUES (${folio.id}, ${night.date}, 'charge', 'ROOM',
                    ${`Nightly rate ${night.date}${night.seasonName ? ` (${night.seasonName})` : ""}`},
                    1, ${night.amount}, ${night.amount}, 'rate',
                    ${dims.costCenter}, ${dims.department}, ${actor})
            ON CONFLICT DO NOTHING
            RETURNING id, business_date, kind, source, amount, method, description,
                      cost_center, department`,
      );
      await postInsertedLine(tenantDb, billed, roomRow);
      if ((roomRow.rows ?? []).length) postedNow += 1;
    }
    if (night.tax > 0 && !night.taxPosted) {
      const taxRow = await tenantDb.execute(
        sql`INSERT INTO folio_postings
              (folio_id, business_date, kind, code, description, quantity,
               unit_amount, amount, source, cost_center, department, created_by)
            VALUES (${folio.id}, ${night.date}, 'charge', 'TAX',
                    ${`Tax ${night.date}`}, 1, ${night.tax}, ${night.tax}, 'tax',
                    ${dims.costCenter}, ${dims.department}, ${actor})
            ON CONFLICT DO NOTHING
            RETURNING id, business_date, kind, source, amount, method, description,
                      cost_center, department`,
      );
      await postInsertedLine(tenantDb, billed, taxRow);
      if ((taxRow.rows ?? []).length) postedNow += 1;
    }
  }
  return postedNow;
}

/** Everything the night audit needs to know, without writing anything. */
async function gatherCloseState(tenantDb: any, businessDate: string) {
  const openFoliosRes = await tenantDb.execute(
    sql`SELECT f.id, f.guest_name, f.rate_plan_id, f.check_in_date, f.check_out_date,
               COALESCE(SUM(p.amount) FILTER (WHERE p.voided_at IS NULL), 0) AS balance
          FROM folios f
          LEFT JOIN folio_postings p ON p.folio_id = f.id
         WHERE f.status = 'open'
         GROUP BY f.id, f.guest_name, f.rate_plan_id, f.check_in_date, f.check_out_date
         ORDER BY f.id`,
  );
  type OpenFolio = {
    id: number;
    guestName: string;
    ratePlanId: number | null;
    checkInDate: string;
    checkOutDate: string;
    balance: number;
  };
  const openFolios: OpenFolio[] = (openFoliosRes.rows ?? []).map((r: Row) => ({
    id: Number(r.id),
    guestName: r.guest_name,
    ratePlanId: r.rate_plan_id ? Number(r.rate_plan_id) : null,
    checkInDate: r.check_in_date,
    checkOutDate: r.check_out_date,
    balance: toAmount(r.balance),
  }));

  const staysWithoutRate = openFolios
    .filter((f) => !f.ratePlanId)
    .map((f) => ({ id: f.id, guestName: f.guestName }));

  // Nights that should already be posted (check-in up to the business date) but
  // have no live ROOM posting for that date.
  const unpostedNights: Array<{
    id: number;
    guestName: string;
    nights: number;
  }> = [];
  for (const f of openFolios) {
    if (!f.ratePlanId) continue;
    let nights: string[] = [];
    try {
      nights = nightsBetween(
        f.checkInDate,
        f.checkOutDate > businessDate
          ? addDays(businessDate, 1)
          : f.checkOutDate,
      );
    } catch {
      nights = [];
    }
    if (!nights.length) continue;
    const postedRes = await tenantDb.execute(
      sql`SELECT DISTINCT business_date FROM folio_postings
           WHERE folio_id = ${f.id} AND code = 'ROOM' AND source = 'rate'`,
    );
    const posted = new Set(
      (postedRes.rows ?? []).map((r: Row) => String(r.business_date)),
    );
    const missing = nights.filter((d) => !posted.has(d)).length;
    if (missing > 0) {
      unpostedNights.push({
        id: f.id,
        guestName: f.guestName,
        nights: missing,
      });
    }
  }

  const zeroRes = await tenantDb.execute(
    sql`SELECT id, folio_id FROM folio_postings
         WHERE business_date = ${businessDate} AND voided_at IS NULL AND amount = 0`,
  );
  const zeroPostings = (zeroRes.rows ?? []).map((r: Row) => ({
    id: Number(r.id),
    folioId: Number(r.folio_id),
  }));

  const totalsRes = await tenantDb.execute(
    sql`SELECT p.kind, p.code, p.method, p.source,
               ${inBooksCurrency(sql`p.amount`, sql`f.currency`, businessDate)} AS amount
          FROM folio_postings p
          JOIN folios f ON f.id = p.folio_id
         WHERE p.business_date = ${businessDate} AND p.voided_at IS NULL`,
  );
  const totals = dayTotals(
    (totalsRes.rows ?? []).map((r: Row) => ({
      kind: r.kind,
      code: r.code,
      method: r.method,
      source: r.source,
      amount: toAmount(r.amount),
      voidedAt: null,
    })),
  );

  const exceptions = collectCloseExceptions({
    businessDate,
    openFolios: openFolios.map((f) => ({
      id: f.id,
      guestName: f.guestName,
      balance: f.balance,
    })),
    staysWithoutRate,
    unpostedNights,
    zeroPostings,
  });

  return {
    openFolios,
    staysWithoutRate,
    unpostedNights,
    zeroPostings,
    totals,
    exceptions,
  };
}

// ─── rate plans ──────────────────────────────────────────────────────────────

function shapePlan(row: Row, prices: Row[], seasons: Row[]) {
  return {
    id: Number(row.id),
    code: row.code,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    currency: row.currency,
    pricingMode: row.pricing_mode,
    baseAmount: toAmount(row.base_amount),
    taxPercent: toAmount(row.tax_percent),
    includedAdults: Number(row.included_adults ?? 1),
    extraAdultAmount: toAmount(row.extra_adult_amount),
    validFrom: row.valid_from,
    validTo: row.valid_to,
    isActive: Boolean(row.is_active),
    prices: prices.map((p) => ({
      roomType: p.room_type,
      amount: toAmount(p.amount),
    })),
    seasons: seasons.map((s) => ({
      name: s.name,
      startDate: s.start_date,
      endDate: s.end_date,
      multiplier: toAmount(s.multiplier),
    })),
  };
}

async function listPlans(tenantDb: any) {
  const plans = await tenantDb.execute(
    sql`SELECT id, code, name_en, name_ar, currency, pricing_mode, base_amount,
               tax_percent, included_adults, extra_adult_amount, valid_from,
               valid_to, is_active
          FROM rate_plans ORDER BY is_active DESC, code`,
  );
  const prices = await tenantDb.execute(
    sql`SELECT rate_plan_id, room_type, amount FROM rate_plan_prices ORDER BY room_type`,
  );
  const seasons = await tenantDb.execute(
    sql`SELECT rate_plan_id, name, start_date, end_date, multiplier FROM rate_seasons ORDER BY start_date`,
  );
  return (plans.rows ?? []).map((row: Row) =>
    shapePlan(
      row,
      (prices.rows ?? []).filter(
        (p: Row) => Number(p.rate_plan_id) === Number(row.id),
      ),
      (seasons.rows ?? []).filter(
        (s: Row) => Number(s.rate_plan_id) === Number(row.id),
      ),
    ),
  );
}

const RatePlanBody = z.object({
  code: z.string().trim().min(1).max(30),
  nameEn: z.string().trim().min(1).max(120),
  nameAr: z.string().trim().max(120).optional(),
  currency: z.string().trim().min(3).max(3).optional(),
  pricingMode: z.enum(["nightly", "weekly", "monthly"]).optional(),
  baseAmount: z.coerce.number().min(0),
  taxPercent: z.coerce.number().min(0).max(100).optional(),
  includedAdults: z.coerce.number().int().min(0).max(20).optional(),
  extraAdultAmount: z.coerce.number().min(0).optional(),
  isActive: z.boolean().optional(),
  prices: z
    .array(
      z.object({
        roomType: z.string().trim().min(1),
        amount: z.coerce.number().min(0),
      }),
    )
    .optional(),
  seasons: z
    .array(
      z
        .object({
          name: z.string().trim().min(1),
          startDate: z
            .string()
            .refine(isValidDate, "startDate must be YYYY-MM-DD"),
          endDate: z.string().refine(isValidDate, "endDate must be YYYY-MM-DD"),
          multiplier: z.coerce.number().min(0),
        })
        .refine((season) => season.startDate <= season.endDate, {
          message: "A season cannot end before it starts",
          params: { ar: "نهاية الموسم قبل بدايته" },
        }),
    )
    .optional(),
});

const RatePlanPricesBody = z.object({
  prices: z
    .array(
      z.object({
        roomType: z.string().trim().min(1),
        amount: z.coerce.number().min(0),
      }),
    )
    .min(1),
});

router.get(
  "/front-office/rate-plans",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const plans = await withTenant(propertyId, (tenantDb) =>
        listPlans(tenantDb),
      );
      res.json({ ratePlans: plans });
    } catch (err) {
      fail(
        res,
        err,
        "rate-plans/list",
        "تعذر تحميل خطط الأسعار",
        "Failed to load rate plans",
      );
    }
  },
);

router.post(
  "/front-office/rate-plans",
  requireAnyPermission(["front_office", "manage_rates"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const parsed = RatePlanBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }
    const body = parsed.data;
    try {
      const created = await withTenant(propertyId, async (tenantDb) => {
        await requireRate(tenantDb, body.currency);
        const inserted = await tenantDb.execute(
          sql`INSERT INTO rate_plans
                (code, name_en, name_ar, currency, pricing_mode, base_amount,
                 tax_percent, included_adults, extra_adult_amount, is_active)
              VALUES (${body.code}, ${body.nameEn}, ${body.nameAr ?? ""},
                      ${currencyOf(body.currency)}, ${body.pricingMode ?? "nightly"},
                      ${body.baseAmount}, ${body.taxPercent ?? 0},
                      ${body.includedAdults ?? 1}, ${body.extraAdultAmount ?? 0},
                      ${body.isActive ?? true})
              RETURNING id`,
        );
        const id = Number((inserted.rows?.[0] as Row).id);
        for (const p of body.prices ?? []) {
          await tenantDb.execute(
            sql`INSERT INTO rate_plan_prices (rate_plan_id, room_type, amount)
                VALUES (${id}, ${p.roomType}, ${p.amount})`,
          );
        }
        for (const s of body.seasons ?? []) {
          await tenantDb.execute(
            sql`INSERT INTO rate_seasons (rate_plan_id, name, start_date, end_date, multiplier)
                VALUES (${id}, ${s.name}, ${s.startDate}, ${s.endDate}, ${s.multiplier})`,
          );
        }
        return id;
      });
      const actor = su(req);
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "إنشاء خطة سعر",
        actionType: "CREATE",
        module: "front_office",
        entityType: "rate_plan",
        entityId: created,
      });
      res.status(201).json({ id: created });
    } catch (err) {
      fail(
        res,
        err,
        "rate-plans/create",
        "تعذر إنشاء خطة السعر",
        "Failed to create the rate plan",
      );
    }
  },
);

/** What can be corrected later. The currency and the way a plan charges stay,
 * because bills are already open on them. */
const RatePlanPatch = RatePlanBody.pick({
  nameEn: true,
  nameAr: true,
  baseAmount: true,
  taxPercent: true,
  isActive: true,
  seasons: true,
}).partial();

/**
 * Correct a plan. Nights already on a bill keep the price they were posted at;
 * every night after takes the new one. Seasons, when sent, replace the list.
 */
router.patch(
  "/front-office/rate-plans/:id",
  requireAnyPermission(["front_office", "manage_rates"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const parsed = RatePlanPatch.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }
    const body = parsed.data;
    const id = Number(req.params.id);
    try {
      const { before, after } = await withTenant(
        propertyId,
        async (tenantDb) => {
          const plan = async () =>
            (await listPlans(tenantDb)).find(
              (row: { id: number }) => row.id === id,
            );
          const old = await plan();
          if (!old)
            throw new Refusal(
              404,
              "rate plan not found",
              "خطة السعر غير موجودة",
            );
          await tenantDb.execute(
            sql`UPDATE rate_plans
                   SET name_en = ${body.nameEn ?? old.nameEn},
                       name_ar = ${body.nameAr ?? old.nameAr},
                       base_amount = ${body.baseAmount ?? old.baseAmount},
                       tax_percent = ${body.taxPercent ?? old.taxPercent},
                       is_active = ${body.isActive ?? old.isActive}
                 WHERE id = ${id}`,
          );
          if (body.seasons) {
            await tenantDb.execute(
              sql`DELETE FROM rate_seasons WHERE rate_plan_id = ${id}`,
            );
            for (const s of body.seasons)
              await tenantDb.execute(
                sql`INSERT INTO rate_seasons (rate_plan_id, name, start_date, end_date, multiplier)
                    VALUES (${id}, ${s.name}, ${s.startDate}, ${s.endDate}, ${s.multiplier})`,
              );
          }
          return { before: old, after: (await plan())! };
        },
      );
      const actor = su(req);
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: `تعديل خطة السعر ${after.code}`,
        actionType: "UPDATE",
        module: "front_office",
        entityType: "rate_plan",
        entityId: id,
        details: { before, after },
      });
      res.json(after);
    } catch (err) {
      fail(
        res,
        err,
        "rate-plans/update",
        "تعذر تعديل خطة السعر",
        "Failed to change the rate plan",
      );
    }
  },
);

/**
 * A rate plan's prices are per room type, and a hotel changes them all the
 * time - a season, a negotiated rate, a typo. Until now they could only be set
 * once, when the plan was created, so changing a rate meant inventing a plan.
 *
 * This merges: a room type sent is added or updated, a room type left out keeps
 * its price. Removing one is the DELETE below, so a screen that sends a single
 * row cannot silently wipe the rest of the price list.
 */
router.put(
  "/front-office/rate-plans/:id/prices",
  requireAnyPermission(["front_office", "manage_rates"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const planId = Number(req.params.id);
    if (!Number.isInteger(planId) || planId <= 0) {
      res.status(400).json({
        error: "معرّف خطة السعر غير صالح",
        errorEn: "Invalid rate plan id",
      });
      return;
    }
    const parsed = RatePlanPricesBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "قائمة الأسعار غير صالحة",
        errorEn: "Invalid price list",
        details: parsed.error.issues,
      });
      return;
    }
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const plan = await tenantDb.execute(
          sql`SELECT id FROM rate_plans WHERE id = ${planId}`,
        );
        if (!(plan.rows ?? []).length) {
          return {
            error: 404 as const,
            message: "خطة السعر غير موجودة",
            messageEn: "Rate plan not found",
          };
        }
        for (const price of parsed.data.prices) {
          await tenantDb.execute(
            sql`INSERT INTO rate_plan_prices (rate_plan_id, room_type, amount)
                VALUES (${planId}, ${price.roomType}, ${price.amount})
                ON CONFLICT (rate_plan_id, room_type)
                DO UPDATE SET amount = EXCLUDED.amount`,
          );
        }
        const rows = await tenantDb.execute(
          sql`SELECT room_type, amount FROM rate_plan_prices
               WHERE rate_plan_id = ${planId} ORDER BY room_type`,
        );
        return {
          ok: true as const,
          ratePlanId: planId,
          prices: (rows.rows ?? []).map((r: Row) => ({
            roomType: String(r.room_type),
            amount: toAmount(r.amount),
          })),
        };
      });
      if ("error" in out) {
        res.status(Number(out.error)).json({
          error: out.message,
          errorEn: (out as any).messageEn,
        });
        return;
      }
      const actor = su(req);
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "تعديل أسعار خطة السعر",
        actionType: "UPDATE",
        module: "front_office",
        entityType: "rate_plan",
        entityId: planId,
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "rate-plans/prices",
        "تعذر تعديل أسعار خطة السعر",
        "Failed to update the rate plan prices",
      );
    }
  },
);

router.delete(
  "/front-office/rate-plans/:id/prices/:roomType",
  requireAnyPermission(["front_office", "manage_rates"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const planId = Number(req.params.id);
    const roomType = String(req.params.roomType ?? "").trim();
    if (!Number.isInteger(planId) || planId <= 0 || !roomType) {
      res.status(400).json({
        error: "معرّف خطة السعر أو نوع الغرفة غير صالح",
        errorEn: "Invalid rate plan id or room type",
      });
      return;
    }
    try {
      const removed = await withTenant(propertyId, async (tenantDb) => {
        const res2 = await tenantDb.execute(
          sql`DELETE FROM rate_plan_prices
               WHERE rate_plan_id = ${planId} AND room_type = ${roomType}
               RETURNING id`,
        );
        return (res2.rows ?? []).length;
      });
      if (!removed) {
        res.status(404).json({
          error: "لا يوجد سعر لهذا النوع من الغرف في خطة السعر",
          errorEn: "That room type has no price on this rate plan",
        });
        return;
      }
      const actor = su(req);
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: `حذف سعر ${roomType} من خطة السعر`,
        actionType: "DELETE",
        module: "front_office",
        entityType: "rate_plan",
        entityId: planId,
      });
      res.json({ ok: true, ratePlanId: planId, roomType });
    } catch (err) {
      fail(
        res,
        err,
        "rate-plans/prices/delete",
        "تعذر حذف سعر نوع الغرفة",
        "Failed to remove the room type price",
      );
    }
  },
);

router.get(
  "/front-office/rate-plans/:id/preview",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const checkIn = String(req.query.checkIn ?? "");
    const checkOut = String(req.query.checkOut ?? "");
    const roomType = String(req.query.roomType ?? "");
    if (!isValidDate(checkIn) || !isValidDate(checkOut)) {
      res.status(400).json({
        error: "تاريخا الدخول والخروج يجب أن يكونا بصيغة YYYY-MM-DD",
        errorEn: "checkIn and checkOut must be YYYY-MM-DD",
      });
      return;
    }
    try {
      const ratePlanId = Number(req.params.id);
      const loaded = await withTenant(propertyId, (tenantDb) =>
        loadRatePlan(tenantDb, ratePlanId),
      );
      if (!loaded) {
        res.status(404).json({
          error: "خطة السعر غير موجودة",
          errorEn: "Rate plan not found",
        });
        return;
      }
      const rate = computeStayRate({
        plan: loaded.plan,
        prices: loaded.prices,
        seasons: loaded.seasons,
        checkIn,
        checkOut,
        roomType,
      });
      res.json(rate);
    } catch (err) {
      fail(
        res,
        err,
        "rate-plans/preview",
        "تعذر حساب سعر الإقامة",
        "Failed to price the stay",
      );
    }
  },
);

// ─── folios ──────────────────────────────────────────────────────────────────

router.get(
  "/front-office/folios",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const status = String(req.query.status ?? "open");
    try {
      const rows = await withTenant(propertyId, async (tenantDb) => {
        const folios = await tenantDb.execute(
          sql`SELECT f.id, f.guest_name, f.room_id, f.room_type, f.check_in_date,
                     f.check_out_date, f.status, f.currency,
                     COALESCE(SUM(p.amount) FILTER (WHERE p.voided_at IS NULL), 0) AS balance
                FROM folios f
                LEFT JOIN folio_postings p ON p.folio_id = f.id
               WHERE f.status = ${status}
               GROUP BY f.id, f.guest_name, f.room_id, f.room_type,
                        f.check_in_date, f.check_out_date, f.status, f.currency
               ORDER BY f.id DESC`,
        );
        return folios.rows ?? [];
      });
      res.json({
        folios: rows.map((r: Row) => ({
          id: Number(r.id),
          guestName: r.guest_name,
          roomId: r.room_id ? Number(r.room_id) : null,
          roomType: r.room_type ?? "",
          checkInDate: r.check_in_date,
          checkOutDate: r.check_out_date,
          status: r.status,
          currency: r.currency,
          balance: toAmount(r.balance),
        })),
      });
    } catch (err) {
      fail(
        res,
        err,
        "folios/list",
        "تعذر تحميل الحسابات",
        "Failed to load folios",
      );
    }
  },
);

// ─── Folio export ─────────────────────────────────────────────────────────

const FOLIO_STATUS_AR: Record<string, string> = {
  open: "مفتوح",
  closed: "مغلق",
};

const FOLIO_COLUMNS: CsvColumn<{
  id: string;
  guestName: string;
  room: string;
  roomType: string;
  checkIn: string;
  checkOut: string;
  status: string;
  currency: string;
  charges: string;
  payments: string;
  balance: string;
}>[] = [
  { key: "id", headerAr: "رقم الحساب", headerEn: "Folio", value: (r) => r.id },
  {
    key: "guestName",
    headerAr: "النزيل",
    headerEn: "Guest",
    value: (r) => r.guestName,
  },
  { key: "room", headerAr: "الغرفة", headerEn: "Room", value: (r) => r.room },
  {
    key: "roomType",
    headerAr: "نوع الغرفة",
    headerEn: "Room type",
    value: (r) => r.roomType,
  },
  {
    key: "checkIn",
    headerAr: "تاريخ الوصول",
    headerEn: "Arrival",
    value: (r) => r.checkIn,
  },
  {
    key: "checkOut",
    headerAr: "تاريخ المغادرة",
    headerEn: "Departure",
    value: (r) => r.checkOut,
  },
  {
    key: "status",
    headerAr: "الحالة",
    headerEn: "Status",
    value: (r) => r.status,
  },
  {
    key: "currency",
    headerAr: "العملة",
    headerEn: "Currency",
    value: (r) => r.currency,
  },
  {
    key: "charges",
    headerAr: "المدين",
    headerEn: "Charges",
    value: (r) => r.charges,
  },
  {
    key: "payments",
    headerAr: "الدائن",
    headerEn: "Payments",
    value: (r) => r.payments,
  },
  {
    key: "balance",
    headerAr: "الرصيد",
    headerEn: "Balance",
    value: (r) => r.balance,
  },
];

/**
 * The guest ledger as a sheet: every folio with what it was charged, what was
 * paid and what is still owed. Read only - a folio is written by the desk, line
 * by line, and this is the same data the accounting screens see, because each
 * of those lines posts an entry of its own.
 */
router.get(
  "/front-office/folios/export.csv",
  requireAnyPermission(["front_office", "export"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const status = String(req.query.status ?? "all");
    try {
      const rows = await withTenant(propertyId, async (tenantDb) => {
        const folios = await tenantDb.execute(
          sql`SELECT f.id, f.guest_name, f.room_id, f.room_type, f.check_in_date,
                     f.check_out_date, f.status, f.currency,
                     COALESCE(SUM(p.amount) FILTER (WHERE p.voided_at IS NULL AND p.amount > 0), 0) AS charges,
                     COALESCE(SUM(-p.amount) FILTER (WHERE p.voided_at IS NULL AND p.amount < 0), 0) AS payments,
                     COALESCE(SUM(p.amount) FILTER (WHERE p.voided_at IS NULL), 0) AS balance
                FROM folios f
                LEFT JOIN folio_postings p ON p.folio_id = f.id
               WHERE (${status} = 'all' OR f.status = ${status})
               GROUP BY f.id, f.guest_name, f.room_id, f.room_type,
                        f.check_in_date, f.check_out_date, f.status, f.currency
               ORDER BY f.id DESC`,
        );
        return folios.rows ?? [];
      });

      const body = toCsv(
        rows.map((r: Row) => ({
          id: String(r.id),
          guestName: String(r.guest_name ?? ""),
          room: r.room_id ? String(r.room_id) : "",
          roomType: String(r.room_type ?? ""),
          checkIn: String(r.check_in_date ?? ""),
          checkOut: String(r.check_out_date ?? ""),
          status: FOLIO_STATUS_AR[String(r.status)] ?? String(r.status),
          currency: String(r.currency ?? ""),
          charges: toAmount(r.charges).toFixed(2),
          payments: toAmount(r.payments).toFixed(2),
          balance: toAmount(r.balance).toFixed(2),
        })),
        FOLIO_COLUMNS,
      );

      res
        .type("text/csv; charset=utf-8")
        .attachment(
          `folios-${status}-${new Date().toISOString().slice(0, 10)}.csv`,
        )
        .send(body);
    } catch (err) {
      fail(
        res,
        err,
        "folios/export",
        "تعذر تصدير الحسابات",
        "Failed to export the folios",
      );
    }
  },
);

const CreateFolioBody = z.object({
  guestName: z.string().trim().min(1).max(160),
  roomId: z.coerce.number().int().positive().optional(),
  roomType: z.string().trim().max(60).optional(),
  profileId: z.coerce.number().int().positive().optional(),
  ratePlanId: z.coerce.number().int().positive().optional(),
  checkInDate: z.string().refine(isValidDate, "checkInDate must be YYYY-MM-DD"),
  checkOutDate: z
    .string()
    .refine(isValidDate, "checkOutDate must be YYYY-MM-DD"),
  notes: z.string().trim().max(500).optional(),
});

router.post(
  "/front-office/folios",
  requireAnyPermission(["front_office", "edit"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const parsed = CreateFolioBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json(badInput(parsed.error));
      return;
    }
    const body = parsed.data;
    if (body.checkOutDate <= body.checkInDate) {
      res.status(400).json({
        error: "تاريخ الخروج يجب أن يكون بعد تاريخ الدخول",
        errorEn: "checkOutDate must be after checkInDate",
      });
      return;
    }
    try {
      const actor = su(req);
      const result = await withTenant(propertyId, async (tenantDb) => {
        const businessDate = String(
          (await ensureBusinessDate(tenantDb)).business_date,
        );
        const plan = body.ratePlanId
          ? await loadRatePlan(tenantDb, body.ratePlanId)
          : null;
        const inserted = await tenantDb.execute(
          sql`INSERT INTO folios
                (stay_type, profile_id, room_id, room_type, guest_name, rate_plan_id,
                 check_in_date, check_out_date, status, opened_by, notes, currency)
              VALUES ('in_house', ${body.profileId ?? null}, ${body.roomId ?? null},
                      ${body.roomType ?? ""}, ${body.guestName}, ${body.ratePlanId ?? null},
                      ${body.checkInDate}, ${body.checkOutDate}, 'open',
                      ${actor.username}, ${body.notes ?? ""},
                      ${plan?.currency || BOOKS_CURRENCY})
              RETURNING id, stay_type, profile_id, reservation_id, room_id, room_type,
                        guest_name, rate_plan_id, check_in_date, check_out_date, status,
                        currency, opened_at, opened_by, closed_at, closed_by, notes`,
        );
        const folio = inserted.rows[0] as Row;
        const posted = await postNightsUpTo(
          tenantDb,
          folio,
          businessDate,
          actor.username,
        );
        const postings = await folioPostings(tenantDb, Number(folio.id));
        return {
          folio: shapeFolio(folio, postings),
          postedNights: posted,
          businessDate,
        };
      });
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "فتح حساب مقيم",
        actionType: "CREATE",
        module: "front_office",
        entityType: "folio",
        entityId: result.folio.id,
      });
      res.status(201).json(result);
    } catch (err) {
      fail(
        res,
        err,
        "folios/create",
        "تعذر فتح الحساب",
        "Failed to open the folio",
      );
    }
  },
);

const FolioRatePlanBody = z.object({
  // null clears the plan, which leaves the folio unpriced on purpose.
  ratePlanId: z.coerce.number().int().positive().nullable(),
  roomType: z.string().trim().min(1).optional(),
});

/**
 * A folio's rate plan can be wrong: the desk checks a guest in on the walk-in
 * plan when the company rate applies, or opens the folio before the price for
 * that room type exists. Until now the plan could only be set at check-in, so
 * the only repair was a new folio.
 *
 * This changes the plan and nothing else. The nights are posted by the night
 * audit, not here, so a corrected folio is priced by the same run that would
 * have priced it the first time.
 */
router.put(
  "/front-office/folios/:id/rate-plan",
  requireAnyPermission(["front_office", "edit"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const folioId = Number(req.params.id);
    if (!Number.isInteger(folioId) || folioId <= 0) {
      res
        .status(400)
        .json({ error: "معرّف الحساب غير صالح", errorEn: "Invalid folio id" });
      return;
    }
    const parsed = FolioRatePlanBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "خطة السعر غير صالحة",
        errorEn: "Invalid rate plan",
        details: parsed.error.issues,
      });
      return;
    }
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const folio = await readFolio(tenantDb, folioId);
        if (!folio) {
          return {
            error: 404 as const,
            message: "الحساب غير موجود",
            messageEn: "Folio not found",
          };
        }
        if (folio.status !== "open") {
          return {
            error: 409 as const,
            message: "لا يمكن تغيير خطة سعر حساب مغلق",
            messageEn: "A closed folio cannot change its rate plan",
          };
        }
        if (parsed.data.ratePlanId !== null) {
          const plan = await tenantDb.execute(
            sql`SELECT id FROM rate_plans WHERE id = ${parsed.data.ratePlanId}`,
          );
          if (!(plan.rows ?? []).length) {
            return {
              error: 404 as const,
              message: "خطة السعر غير موجودة",
              messageEn: "Rate plan not found",
            };
          }
        }
        await tenantDb.execute(
          sql`UPDATE folios
                 SET rate_plan_id = ${parsed.data.ratePlanId},
                     room_type = COALESCE(${parsed.data.roomType ?? null}, room_type)
               WHERE id = ${folioId}`,
        );
        const updated = await readFolio(tenantDb, folioId);
        const postings = await folioPostings(tenantDb, folioId);
        return { folio: shapeFolio(updated as Row, postings) };
      });
      if ("error" in out) {
        res.status(Number(out.error)).json({
          error: out.message,
          errorEn: (out as any).messageEn,
        });
        return;
      }
      const actor = su(req);
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "تغيير خطة سعر حساب نزيل",
        actionType: "UPDATE",
        module: "front_office",
        entityType: "folio",
        entityId: folioId,
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "folios/rate-plan",
        "تعذر تغيير خطة سعر الحساب",
        "Failed to change the folio's rate plan",
      );
    }
  },
);

router.get(
  "/front-office/folios/:id",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const folioId = Number(req.params.id);
      const out = await withTenant(propertyId, async (tenantDb) => {
        const folio = await readFolio(tenantDb, folioId);
        if (!folio) return null;
        const postings = await folioPostings(tenantDb, folioId);
        const businessDate = String(
          (await ensureBusinessDate(tenantDb)).business_date,
        );
        return { ...shapeFolio(folio, postings), businessDate };
      });
      if (!out) {
        res
          .status(404)
          .json({ error: "الحساب غير موجود", errorEn: "Folio not found" });
        return;
      }
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "folios/get",
        "تعذر تحميل الحساب",
        "Failed to load the folio",
      );
    }
  },
);

const PostingBody = z.object({
  kind: z.enum(["charge", "adjustment", "payment"]),
  code: z.string().trim().max(20).optional(),
  description: z.string().trim().max(200).optional(),
  quantity: z.coerce.number().min(0).optional(),
  unitAmount: z.coerce.number().min(0).optional(),
  // below zero is a discount (adjustment) or money handed back (payment)
  amount: z.coerce.number().optional(),
  method: z.enum(["cash", "card", "transfer", "ota", "company"]).optional(),
  /** who pays later, when the method is "company" */
  clientAccountId: z.coerce.number().int().positive().optional(),
  reference: z.string().trim().max(120).optional(),
  /** a payment handed over in another currency than the bill's; the amount is
   * then in this one, and comes off the bill at the day's rate */
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .optional(),
});

async function addPosting(req: any, res: any, forcedKind?: string) {
  const propertyId = resolveProperty(req, res);
  if (!propertyId) return;
  const parsed = PostingBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json(badInput(parsed.error));
    return;
  }
  const body = {
    ...parsed.data,
    kind: (forcedKind ?? parsed.data.kind) as any,
  };
  if (body.method === "company" && body.kind !== "payment") {
    res.status(400).json({
      error: "حساب الشركة طريقة دفع فقط",
      errorEn: "A company account is a way to pay, not a charge",
    });
    return;
  }
  const valid = validatePostingInput(body);
  if (!valid.ok) {
    res.status(400).json({ error: valid.error });
    return;
  }
  // One window posts them all, and each is a different trust: adding a charge,
  // taking money, giving some of it back, and forgiving it.
  const button =
    body.kind === "charge"
      ? "post_charge"
      : body.kind === "adjustment"
        ? "discount"
        : valid.amount < 0
          ? "refund"
          : "collect";
  if (!mayHere(req, "front_office", button)) {
    denyPermission(res, "front_office", button);
    return;
  }
  try {
    const actor = su(req);
    const folioId = Number(req.params.id);
    const out = await withTenant(propertyId, async (tenantDb) => {
      const folio = await readFolio(tenantDb, folioId, true);
      if (!folio)
        return {
          error: 404 as const,
          message: "الحساب غير موجود",
          messageEn: "Folio not found",
        };
      if (folio.status !== "open") {
        return {
          error: 409 as const,
          message: "هذا الحساب مغلق",
          messageEn: "This folio is closed",
        };
      }
      const businessDateRow = await ensureBusinessDate(tenantDb);
      if (businessDateRow.status !== "open") {
        return {
          error: 409 as const,
          message: "يوم العمل مغلق",
          messageEn: "The business date is closed",
        };
      }
      const businessDate = String(businessDateRow.business_date);
      // Money in another currency comes off the bill at what it is worth today.
      const billed = currencyOf(String(folio.currency));
      const tendered =
        body.currency && body.currency !== billed ? body.currency : null;
      if (tendered && (body.kind !== "payment" || body.method === "company")) {
        return {
          error: 400 as const,
          message: "العملة التانية للدفع أو رد المبلغ بس",
          messageEn:
            "Only money taken or handed back can be in another currency",
        };
      }
      const exchange = tendered
        ? (await requireRate(tenantDb, tendered, businessDate)) /
          (await requireRate(tenantDb, billed, businessDate))
        : 1;
      const onBill = round2(valid.amount * exchange);
      if (onBill === 0) {
        return {
          error: 400 as const,
          message: "المبلغ ده أقل من أصغر وحدة في عملة الحساب",
          messageEn: "This is worth less than the smallest amount on the bill",
        };
      }
      const amount = signedAmount(body.kind, onBill);
      const handedOver = tendered ? valid.amount : null;
      const code =
        body.code?.trim() ||
        (body.kind === "payment"
          ? "PAY"
          : body.kind === "adjustment"
            ? "ADJ"
            : "MISC");
      const payer =
        body.method === "company"
          ? await lockClient(tenantDb, body.clientAccountId ?? 0)
          : null;
      const inserted = await tenantDb.execute(
        sql`INSERT INTO folio_postings
              (folio_id, business_date, kind, code, description, quantity,
               unit_amount, amount, method, reference, tendered_currency,
               tendered_amount, source, created_by)
            VALUES (${folioId}, ${businessDate}, ${body.kind}, ${code},
                    ${body.description || payer?.nameAr || payer?.nameEn || ""}, ${valid.quantity}, ${valid.unitAmount},
                    ${amount}, ${body.method ?? null}, ${body.reference ?? null},
                    ${tendered}, ${handedOver},
                    ${body.kind}, ${actor.username})
            RETURNING id, business_date, kind, code, source, amount, method,
                      description, tendered_currency, tendered_amount`,
      );
      if (payer)
        await chargeClient(tenantDb, {
          client: payer,
          amount: -amount,
          currency: String(folio.currency),
          date: businessDate,
          folioId,
          folioPostingId: Number((inserted.rows ?? [])[0]?.id),
          reference: body.reference ?? "",
          guest: String(folio.guest_name ?? ""),
          by: actor.username,
        });
      if (body.kind === "payment")
        await recordMoney(
          tenantDb,
          { userId: actor.userId ?? null, name: actor.username },
          {
            method: body.method,
            // a payment lowers what the guest owes and fills the drawer
            amount: handedOver ?? -amount,
            currency: tendered ?? folio.currency,
            source: "front_office",
            sourceId: folioId,
            note: String(folio.guest_name ?? ""),
          },
        );
      const ledger = await postInsertedLine(tenantDb, folio, inserted);
      const postings = await folioPostings(tenantDb, folioId);
      return { folio: shapeFolio(folio, postings), businessDate, ledger };
    });
    if ("error" in out) {
      res.status(out.error).json(refusal(out));
      return;
    }
    await logActivity({
      req,
      propertyId,
      username: actor.username,
      userId: actor.userId,
      userRole: actor.userRole,
      action: body.kind === "payment" ? "تسجيل دفعة" : "تسجيل حركة على الحساب",
      actionType: "CREATE",
      module: "front_office",
      entityType: "folio_posting",
      entityId: folioId,
      // A refusal is recorded as a warning so the backlog is visible in the
      // activity log even when nobody was watching the response.
      severity: out.ledger && !out.ledger.posted ? "warning" : "info",
      details: out.ledger?.posted
        ? `entry ${out.ledger.entryNo}`
        : out.ledger
          ? `not posted: ${out.ledger.reason}`
          : undefined,
    });
    res.status(201).json(out);
  } catch (err) {
    fail(
      res,
      err,
      "folios/posting",
      "تعذر الترحيل على الحساب",
      "Failed to post to the folio",
    );
  }
}

router.post(
  "/front-office/folios/:id/postings",
  requireAnyPermission(
    ["front_office", "post_charge"],
    ["front_office", "collect"],
    ["front_office", "discount"],
    ["front_office", "refund"],
  ),
  (req, res) => addPosting(req, res),
);

router.post(
  "/front-office/folios/:id/payments",
  requireAnyPermission(["front_office", "collect"], ["front_office", "refund"]),
  (req, res) => addPosting(req, res, "payment"),
);

router.post(
  "/front-office/folios/:id/postings/:postingId/void",
  requireAnyPermission(["front_office", "void_charge"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const actor = su(req);
      const folioId = Number(req.params.id);
      const postingId = Number(req.params.postingId);
      const out = await withTenant(propertyId, async (tenantDb) => {
        const folio = await readFolio(tenantDb, folioId, true);
        if (!folio)
          return {
            error: 404 as const,
            message: "الحساب غير موجود",
            messageEn: "Folio not found",
          };
        if (folio.status !== "open") {
          return {
            error: 409 as const,
            message: "هذا الحساب مغلق",
            messageEn: "This folio is closed",
          };
        }
        const found = await tenantDb.execute(
          sql`SELECT id, business_date, kind, code, source, amount, method,
                     tendered_currency, tendered_amount
                FROM folio_postings
               WHERE id = ${postingId} AND folio_id = ${folioId}
                 AND voided_at IS NULL
               FOR UPDATE`,
        );
        const line = (found.rows ?? [])[0] as Row | undefined;
        if (!line) {
          return {
            error: 404 as const,
            message: "القيد غير موجود أو تم إلغاؤه",
            messageEn: "Posting not found or already voided",
          };
        }
        if (line.source === "restaurant") {
          return {
            error: 409 as const,
            message:
              "This line is a restaurant check; void the check in the restaurant",
          };
        }
        // Waiving a room night waives the tax that was charged on it.
        const together = [Number(line.id)];
        if (line.source === "rate") {
          const tax = await tenantDb.execute(
            sql`SELECT id FROM folio_postings
                 WHERE folio_id = ${folioId} AND source = 'tax'
                   AND business_date = ${line.business_date}
                   AND voided_at IS NULL
                 FOR UPDATE`,
          );
          for (const row of tax.rows ?? []) together.push(Number(row.id));
        }
        // The books get the entry backwards, dated the hotel's current day, so
        // the day the line belonged to stays as it was closed.
        const businessDate = String(
          (await ensureBusinessDate(tenantDb)).business_date,
        );
        const entryNos: string[] = [];
        for (const id of together) {
          const reversal = await reverseSource(
            tenantDb,
            { type: "front_office", id },
            { by: actor.username, date: businessDate },
          );
          if ("closed" in reversal) {
            return {
              error: 409 as const,
              ...closedPeriodRefusal(reversal.closed),
            };
          }
          entryNos.push(...reversal.entryNos);
          await tenantDb.execute(
            sql`UPDATE folio_postings
                   SET voided_at = NOW(), voided_by = ${actor.username}
                 WHERE id = ${id}`,
          );
        }
        if (line.method === "company")
          await uncharge(tenantDb, postingId, actor.username);
        if (line.kind === "payment")
          await recordMoney(
            tenantDb,
            { userId: actor.userId ?? null, name: actor.username },
            {
              method: line.method,
              amount: line.tendered_currency
                ? -Number(line.tendered_amount)
                : Number(line.amount),
              currency: line.tendered_currency ?? folio.currency,
              source: "front_office",
              sourceId: folioId,
              note: String(folio.guest_name ?? ""),
            },
          );
        const ledger: LedgerOutcome = entryNos.length
          ? { posted: true, entryNo: entryNos.join(", ") }
          : {
              posted: false,
              reason:
                "this line never reached the books, so there is nothing to reverse",
            };
        const postings = await folioPostings(tenantDb, folioId);
        return { folio: shapeFolio(folio, postings), ledger };
      });
      if ("error" in out) {
        res.status(Number(out.error) || 500).json(refusal(out));
        return;
      }
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "إلغاء حركة على حساب نزيل",
        actionType: "UPDATE",
        module: "front_office",
        entityType: "folio_posting",
        entityId: folioId,
        severity: "warning",
        details: `line ${postingId}`,
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "folios/void",
        "تعذر إلغاء القيد",
        "Failed to void the posting",
      );
    }
  },
);

/**
 * A line that never reached the books is a fact an operator has to be able to
 * find, not a line in a log. The path deliberately avoids /folios/:id, which
 * would swallow it as a folio id. This lists them: every folio line with no journal
 * entry behind it, with the folio, the guest and the money, so the desk or an
 * accountant can clear the backlog once the month is reopened or the account is
 * added. Nothing is posted here.
 */
router.get(
  "/front-office/unposted-lines",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const rows = await withTenant(propertyId, async (tenantDb) => {
        const out = await tenantDb.execute(
          sql`SELECT p.id, p.folio_id, p.business_date, p.kind, p.code,
                     p.description, p.amount, p.method, f.guest_name
                FROM folio_postings p
                JOIN folios f ON f.id = p.folio_id
               WHERE p.voided_at IS NULL
                 AND p.source <> 'restaurant'
                 AND p.amount <> 0
                 AND NOT EXISTS (
                   SELECT 1 FROM gl_entries e
                    WHERE e.source_type = 'front_office'
                      AND e.source_id = p.id
                      AND e.description_ar NOT LIKE 'إلغاء%'
                 )
               ORDER BY p.business_date DESC, p.id DESC
               LIMIT 500`,
        );
        return out.rows ?? [];
      });
      res.json({
        count: rows.length,
        lines: rows.map((r: Row) => ({
          postingId: Number(r.id),
          folioId: Number(r.folio_id),
          guestName: r.guest_name ?? "",
          businessDate: String(r.business_date),
          kind: String(r.kind),
          code: r.code ?? "",
          description: r.description ?? "",
          amount: toAmount(r.amount),
          method: r.method ?? null,
        })),
      });
    } catch (err) {
      fail(
        res,
        err,
        "folios/unposted",
        "تعذر تحميل السطور غير المرحّلة",
        "Failed to load the unposted lines",
      );
    }
  },
);

/**
 * Post one outstanding line, once. Safe to press twice: the second press finds
 * the entry already there and says so instead of posting again.
 */
router.post(
  "/front-office/folios/:id/postings/:postingId/post",
  requireAnyPermission(["front_office", "edit"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const actor = su(req);
    const folioId = Number(req.params.id);
    const postingId = Number(req.params.postingId);
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const folio = await readFolio(tenantDb, folioId);
        const row = await tenantDb.execute(
          sql`SELECT id, business_date, kind, code, source, amount, method,
                     description, voided_at, cost_center, department,
                     tendered_currency, tendered_amount
                FROM folio_postings
               WHERE id = ${postingId} AND folio_id = ${folioId}`,
        );
        const line = (row.rows ?? [])[0] as Row | undefined;
        if (!line || !folio)
          return {
            error: 404 as const,
            message: "القيد غير موجود",
            messageEn: "Posting not found",
          };
        if (line.voided_at) {
          return {
            error: 409 as const,
            message: "هذا البند ملغى، لا يوجد ما يُرحّل",
            messageEn: "This line is void; there is nothing to post",
          };
        }
        const already = await tenantDb.execute(
          sql`SELECT entry_no FROM gl_entries
               WHERE source_type = 'front_office'
                 AND source_id = ${postingId}
                 AND description_ar NOT LIKE 'إلغاء%'
               LIMIT 1`,
        );
        const existing = (already.rows ?? [])[0];
        if (existing) {
          return {
            ledger: { posted: true, entryNo: String(existing.entry_no) },
          };
        }
        const ledger = await postFolioLine(tenantDb, folioLine(folio, line));
        return { ledger };
      });
      if ("error" in out) {
        res.status(Number(out.error) || 500).json(refusal(out));
        return;
      }
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "ترحيل سطر حساب إلى اليومية",
        actionType: "UPDATE",
        module: "front_office",
        entityType: "folio_posting",
        entityId: folioId,
        severity: out.ledger && !out.ledger.posted ? "warning" : "info",
        details: out.ledger?.posted
          ? `entry ${out.ledger.entryNo}`
          : (out.ledger?.reason ?? ""),
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "folios/repost",
        "تعذر ترحيل السطر",
        "Failed to post the line",
      );
    }
  },
);

router.post(
  "/front-office/folios/:id/close",
  requireAnyPermission(["front_office", "close_folio"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const actor = su(req);
      const folioId = Number(req.params.id);
      const out = await withTenant(propertyId, async (tenantDb) => {
        const folio = await readFolio(tenantDb, folioId, true);
        if (!folio)
          return {
            error: 404 as const,
            message: "الحساب غير موجود",
            messageEn: "Folio not found",
          };
        if (folio.status !== "open") {
          return {
            error: 409 as const,
            message: "هذا الحساب مغلق بالفعل",
            messageEn: "This folio is already closed",
          };
        }
        const postings = await folioPostings(tenantDb, folioId);
        const shaped = postings.map((p) => ({
          kind: p.kind,
          amount: toAmount(p.amount),
          voidedAt: p.voided_at,
        }));
        if (!canCloseFolio(shaped)) {
          return {
            error: 409 as const,
            message: `لا يمكن إغلاق الحساب إلا برصيد صفر، الرصيد الحالي ${folioBalance(shaped).toFixed(2)}`,
            messageEn: `Folio balance must be zero before closing (balance ${folioBalance(shaped).toFixed(2)})`,
          };
        }
        await tenantDb.execute(
          sql`UPDATE folios SET status = 'closed', closed_at = NOW(), closed_by = ${actor.username}
               WHERE id = ${folioId}`,
        );
        return { ok: true as const, folioId };
      });
      if ("error" in out) {
        res.status(Number(out.error) || 500).json(refusal(out));
        return;
      }
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "folios/close",
        "تعذر إغلاق الحساب",
        "Failed to close the folio",
      );
    }
  },
);

// ─── business date & end of day ──────────────────────────────────────────────

router.get(
  "/front-office/business-date",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const row = await ensureBusinessDate(tenantDb);
        const state = await gatherCloseState(
          tenantDb,
          String(row.business_date),
        );
        return {
          businessDate: row.business_date,
          status: row.status,
          lastClosedAt: row.last_closed_at,
          lastClosedBy: row.last_closed_by,
          totals: state.totals,
          exceptions: state.exceptions,
          openFolios: state.openFolios.map((f) => ({
            id: f.id,
            guestName: f.guestName,
            balance: f.balance,
          })),
        };
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "business-date/get",
        "تعذر تحميل يوم العمل",
        "Failed to load the business date",
      );
    }
  },
);

router.get(
  "/front-office/end-of-day/runs",
  requireAnyPermission(["front_office", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const rows = await withTenant(propertyId, async (tenantDb) => {
        const runs = await tenantDb.execute(
          sql`SELECT id, business_date, closed_at, closed_by, revenue, tax, payments,
                     adjustments, exceptions, status, reopened_at, reopened_by,
                     reopen_reason
                FROM end_of_day_runs ORDER BY closed_at DESC LIMIT 30`,
        );
        return runs.rows ?? [];
      });
      res.json({
        runs: rows.map((r: Row) => ({
          id: Number(r.id),
          businessDate: r.business_date,
          closedAt: r.closed_at,
          closedBy: r.closed_by,
          revenue: toAmount(r.revenue),
          tax: toAmount(r.tax),
          payments: toAmount(r.payments),
          adjustments: toAmount(r.adjustments),
          exceptionCount: Array.isArray(r.exceptions) ? r.exceptions.length : 0,
          status: r.reopened_at ? "reopened" : r.status,
          reopenedAt: r.reopened_at ?? null,
          reopenedBy: r.reopened_by ?? null,
          reopenReason: r.reopen_reason ?? "",
        })),
      });
    } catch (err) {
      fail(
        res,
        err,
        "end-of-day/runs",
        "تعذر تحميل سجل إغلاقات اليوم",
        "Failed to load the end-of-day history",
      );
    }
  },
);

/**
 * The night audit's view of the house: every in-house folio, what the room
 * charge for the business date would be, and whether it is already posted.
 * Reads only - the posting run is a separate call, so the same numbers can be
 * shown before anything is charged.
 */
async function auditGuests(tenantDb: any, businessDate: string) {
  const res = await tenantDb.execute(
    sql`SELECT f.id, f.guest_name, f.room_id, f.room_type, f.rate_plan_id,
               f.check_in_date, f.check_out_date, f.currency, r.room_number
          FROM folios f
          LEFT JOIN rooms r ON r.id = f.room_id
         WHERE f.status = 'open' AND f.stay_type = 'in_house'
         ORDER BY r.room_number NULLS LAST, f.id`,
  );

  type AuditGuest = {
    folioId: number;
    guestName: string;
    roomId: number | null;
    roomNumber: string | null;
    roomType: string;
    ratePlanId: number | null;
    currency: string;
    costCenter: string;
    department: string;
    nights: { date: string; amount: number; tax: number; posted: boolean }[];
    amountDue: number;
    taxDue: number;
    alreadyPosted: boolean;
    blocker: { code: string; messageAr: string; messageEn: string } | null;
  };

  const guests: AuditGuest[] = [];
  for (const row of (res.rows ?? []) as Row[]) {
    const folio = {
      id: row.id,
      rate_plan_id: row.rate_plan_id,
      check_in_date: row.check_in_date,
      check_out_date: row.check_out_date,
      room_type: row.room_type,
      room_id: row.room_id,
    } as Row;
    const plan = await planNightsUpTo(tenantDb, folio, businessDate);
    const dims = await roomDimensions(
      tenantDb,
      row.room_id ? Number(row.room_id) : null,
    );
    const pending = plan.nights.filter((n) => !n.roomPosted);
    guests.push({
      folioId: Number(row.id),
      guestName: String(row.guest_name ?? ""),
      roomId: row.room_id ? Number(row.room_id) : null,
      roomNumber: row.room_number ? String(row.room_number) : null,
      roomType: String(row.room_type ?? ""),
      ratePlanId: row.rate_plan_id ? Number(row.rate_plan_id) : null,
      currency: String(plan.currency ?? row.currency ?? "EGP"),
      costCenter: dims.costCenter,
      department: dims.department,
      nights: plan.nights.map((n) => ({
        date: n.date,
        amount: n.amount,
        tax: n.tax,
        posted: n.roomPosted,
      })),
      amountDue: round2(pending.reduce((sum, n) => sum + n.amount, 0)),
      taxDue: round2(
        pending.filter((n) => !n.taxPosted).reduce((sum, n) => sum + n.tax, 0),
      ),
      alreadyPosted: plan.nights.length > 0 && pending.length === 0,
      blocker: plan.rateMissing
        ? {
            code: "no_rate_plan",
            messageAr:
              "لا توجد خطة أسعار لهذا الحساب أو لا سعر لها لنوع الغرفة، فلا يمكن تسعير الليلة",
            messageEn:
              "This folio has no rate plan, or its plan prices nothing for this room type, so the night cannot be priced",
          }
        : null,
    });
  }

  const blockers = guests
    .filter((g) => g.blocker)
    .map((g) => ({
      folioId: g.folioId,
      guestName: g.guestName,
      roomNumber: g.roomNumber,
      ...(g.blocker as NonNullable<typeof g.blocker>),
    }));

  return {
    guests,
    blockers,
    totals: {
      guests: guests.length,
      amount: round2(guests.reduce((sum, g) => sum + g.amountDue, 0)),
      tax: round2(guests.reduce((sum, g) => sum + g.taxDue, 0)),
      pendingGuests: guests.filter((g) => g.amountDue > 0 || g.taxDue > 0)
        .length,
    },
  };
}

/**
 * What is free, and at what price, for a range of nights.
 *
 * A hotel cannot sell a future night without this: everything else in the
 * module describes today. The price is computed by the same function the night
 * audit uses - the plan, its room-type price and its season multiplier - so a
 * quote given at the desk and the folio the audit posts a month later cannot
 * disagree.
 *
 * Occupancy is what a new booking would be measured against (loadBookings), so
 * a room this calls free is a room the desk can sell. A night is taken when a
 * stay covers it, so a guest checking out on the 20th frees the 20th.
 */
router.get(
  "/front-office/availability",
  requireAnyPermission(["front_office", "view"], ["reservations", "view"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const from = String(req.query.from ?? "").slice(0, 10);
    const to = String(req.query.to ?? "").slice(0, 10);
    if (!isValidDate(from) || !isValidDate(to)) {
      res.status(400).json({
        error: "تاريخ البداية والنهاية مطلوبان بصيغة صحيحة",
        errorEn: "A valid from and to date are required",
      });
      return;
    }
    const nights = nightsBetween(from, to);
    if (!nights.length) {
      res.status(400).json({
        error: "تاريخ النهاية يجب أن يكون بعد تاريخ البداية",
        errorEn: "The end date must be after the start date",
      });
      return;
    }
    if (nights.length > 366) {
      res.status(400).json({
        error: "المدة أطول من سنة واحدة، اختر مدى أقصر",
        errorEn: "The range is longer than a year; choose a shorter one",
      });
      return;
    }
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const roomRows = await tenantDb.execute(
          sql`SELECT id, room_number, room_type, capacity, status FROM rooms
               WHERE is_active = true ORDER BY room_number`,
        );
        const byRoom = new Map<number, Booking[]>();
        for (const booking of await loadBookings(tenantDb)) {
          if (!nightsOverlap({ from, to }, booking)) continue;
          const held = byRoom.get(booking.roomId);
          if (held) held.push(booking);
          else byRoom.set(booking.roomId, [booking]);
        }

        const rooms = (roomRows.rows ?? []).map((row: Row) => {
          const capacity = Number(row.capacity ?? 1);
          const taken = byRoom.get(Number(row.id)) ?? [];
          const perNight = nights.map((night) =>
            taken.filter((booking) =>
              nightsOverlap(
                { from: night, to: nextBusinessDate(night) },
                booking,
              ),
            ),
          );
          const outOfOrder = [
            "out_of_order",
            "out_of_service",
            "maintenance",
          ].includes(String(row.status));
          return {
            roomId: Number(row.id),
            roomNumber: String(row.room_number ?? ""),
            roomType: String(row.room_type ?? ""),
            capacity,
            outOfOrder,
            // The whole room, for every night asked about.
            free: !outOfOrder && taken.length === 0,
            // Beds one more guest could keep for the whole stay.
            freeBeds: outOfOrder
              ? 0
              : Math.min(...perNight.map((held) => freeBeds(capacity, held))),
            freeNights: outOfOrder
              ? 0
              : perNight.filter((held) => held.length === 0).length,
            taken: taken.map((booking) => ({
              from: booking.from,
              to: booking.to,
              guest: booking.name,
              kind: booking.source,
            })),
          };
        });

        const planRows = await tenantDb.execute(
          sql`SELECT id, code, name_en, name_ar, currency, pricing_mode, base_amount,
                     tax_percent, included_adults, extra_adult_amount, is_active
                FROM rate_plans WHERE is_active = true ORDER BY id`,
        );
        const plans: Array<{
          id: number;
          loaded: NonNullable<Awaited<ReturnType<typeof loadRatePlan>>>;
        }> = [];
        for (const row of (planRows.rows ?? []) as Row[]) {
          const loaded = await loadRatePlan(tenantDb, Number(row.id));
          if (loaded) plans.push({ id: Number(row.id), loaded });
        }
        const asked = plans.find(
          (candidate) => candidate.id === Number(req.query.ratePlanId),
        );

        const roomTypes: string[] = Array.from(
          new Set(rooms.map((r: any) => String(r.roomType))),
        ).sort() as string[];
        const priced = [];
        for (const roomType of roomTypes) {
          const ofType = rooms.filter((r) => r.roomType === roomType);
          const free = ofType.filter((r) => r.free).length;
          // The plan the desk picked, or the one that prices this room type;
          // otherwise the first active plan, so a room type with no price still
          // shows the house rate rather than nothing at all.
          const chosen =
            asked ??
            plans.find((candidate) =>
              candidate.loaded.prices.some(
                (p) =>
                  String(p.roomType).trim().toLowerCase() ===
                  roomType.toLowerCase(),
              ),
            ) ??
            plans[0];
          const plan = chosen?.loaded ?? null;

          const rate = plan
            ? computeStayRate({
                plan: plan.plan,
                prices: plan.prices,
                seasons: plan.seasons,
                checkIn: from,
                checkOut: to,
                roomType,
              })
            : null;
          const perNight = rate
            ? rate.lines.map((line) => ({
                date: line.date,
                seasonName: line.seasonName ?? null,
                amount: toAmount(line.amount),
                tax: round2(
                  (toAmount(line.amount) * toAmount(plan!.plan.taxPercent)) /
                    100,
                ),
              }))
            : [];
          priced.push({
            roomType,
            rooms: ofType.length,
            freeRooms: free,
            takenRooms: ofType.length - free,
            freeBeds: ofType.reduce((sum, r) => sum + r.freeBeds, 0),
            available: free > 0,
            ratePlanId: chosen?.id ?? null,
            ratePlanCode: plan ? String(plan.plan.code ?? "") : "",
            currency: plan?.currency || "EGP",
            perNight,
            totalRoom: round2(perNight.reduce((sum, n) => sum + n.amount, 0)),
            totalTax: round2(perNight.reduce((sum, n) => sum + n.tax, 0)),
          });
        }

        return { from, to, nights, rooms, roomTypes: priced };
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "front-office/availability",
        "تعذر حساب المتاح والأسعار",
        "Failed to load availability and rates",
      );
    }
  },
);

router.get(
  "/front-office/night-audit/preview",
  requireAnyPermission(["front_office", "close_day"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const out = await withTenant(propertyId, async (tenantDb) => {
        const businessDate = String(
          (await ensureBusinessDate(tenantDb)).business_date,
        );
        const audit = await auditGuests(tenantDb, businessDate);
        const run = await tenantDb.execute(
          sql`SELECT id, posted_at, posted_by, folios, room_charges, taxes, exceptions
                FROM night_audit_runs WHERE business_date = ${businessDate}`,
        );
        const runRow = (run.rows ?? [])[0] as Row | undefined;
        const priceable = audit.guests.filter((g) => !g.blocker);
        return {
          businessDate,
          posted: Boolean(runRow),
          postedAt: runRow?.posted_at ?? null,
          postedBy: runRow?.posted_by ?? null,
          totals: audit.totals,
          guests: audit.guests,
          // What would post, and what cannot be priced. The run posts the first
          // and records the second, so one badly opened folio cannot stop the
          // whole house's room revenue.
          priceableGuests: priceable.length,
          exceptions: audit.blockers,
          exceptionCount: audit.blockers.length,
          canPost: priceable.length > 0 || audit.guests.length === 0,
        };
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "night-audit/preview",
        "تعذر تجهيز معاينة ترحيل إيراد الغرف",
        "Failed to prepare the room charge preview",
      );
    }
  },
);

router.post(
  "/front-office/night-audit/post",
  requireAnyPermission(["front_office", "close_day"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const actor = su(req);
      const out = await withTenant(propertyId, async (tenantDb) => {
        const businessDate = String(
          (await ensureBusinessDate(tenantDb)).business_date,
        );
        // One run at a time per night: a second press waits, then finds the run.
        await tenantDb.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`night_audit:${businessDate}`}))`,
        );

        const audit = await auditGuests(tenantDb, businessDate);
        const priceable = audit.guests.filter((g) => !g.blocker);
        // An empty house has nothing to charge, but its day still has to close:
        // the run is recorded with nothing in it.
        if (audit.guests.length && !priceable.length) {
          return {
            error: 409 as const,
            message: `لم يتم ترحيل أي شيء: كل الحسابات المقيمة (${audit.guests.length}) بلا خطة أسعار أو بلا سعر لنوع الغرفة`,
            messageEn: `Nothing was posted: every in-house folio (${audit.guests.length}) has no rate plan or no price for its room type`,
            exceptions: audit.blockers,
          };
        }

        let linesPosted = 0;
        let foliosCharged = 0;
        let roomTotal = 0;
        let taxTotal = 0;
        for (const guest of priceable) {
          const folio = await readFolio(tenantDb, guest.folioId);
          if (!folio || folio.status !== "open") continue;
          const posted = await postNightsUpTo(
            tenantDb,
            folio,
            businessDate,
            actor.username,
          );
          if (posted > 0) {
            foliosCharged += 1;
            linesPosted += posted;
            roomTotal = round2(roomTotal + guest.amountDue);
            taxTotal = round2(taxTotal + guest.taxDue);
          }
        }

        // The folios that could not be priced are the run's exceptions, and the
        // close stays refused until they are cleared - the date never advances
        // with a guest uncharged, but the rest of the house is posted.
        const exceptions = audit.blockers;
        const existing = await tenantDb.execute(
          sql`SELECT id FROM night_audit_runs WHERE business_date = ${businessDate}`,
        );
        const existingRow = (existing.rows ?? [])[0] as Row | undefined;

        let runId: number;
        if (existingRow) {
          runId = Number(existingRow.id);
          await tenantDb.execute(
            sql`UPDATE night_audit_runs
                   SET folios = folios + ${foliosCharged},
                       room_charges = room_charges + ${roomTotal},
                       taxes = taxes + ${taxTotal},
                       exceptions = ${JSON.stringify(exceptions)}::jsonb,
                       posted_by = ${actor.username},
                       updated_at = NOW()
                 WHERE id = ${runId}`,
          );
        } else {
          const run = await tenantDb.execute(
            sql`INSERT INTO night_audit_runs
                  (business_date, posted_by, folios, room_charges, taxes, exceptions)
                VALUES (${businessDate}, ${actor.username}, ${foliosCharged},
                        ${roomTotal}, ${taxTotal},
                        ${JSON.stringify(exceptions)}::jsonb)
                ON CONFLICT (business_date) DO NOTHING
                RETURNING id`,
          );
          if (!(run.rows ?? []).length) {
            return {
              error: 409 as const,
              message: `تم ترحيل إيراد الغرف ليوم ${businessDate} بالفعل`,
              messageEn: `Room charges for ${businessDate} are already posted`,
            };
          }
          runId = Number((run.rows[0] as Row).id);
        }

        return {
          ok: true as const,
          runId,
          businessDate,
          foliosCharged,
          linesPosted,
          roomCharges: roomTotal,
          taxes: taxTotal,
          exceptions,
          exceptionCount: exceptions.length,
          canClose: exceptions.length === 0,
          rerun: Boolean(existingRow),
        };
      });
      if ("error" in out) {
        const errBody: Record<string, unknown> = { error: out.message };
        if ((out as any).messageEn) errBody.errorEn = (out as any).messageEn;
        if ((out as any).exceptions)
          errBody.exceptions = (out as any).exceptions;
        res.status(Number(out.error) || 500).json(errBody);
        return;
      }
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "ترحيل إيراد الغرف",
        actionType: "CREATE",
        module: "front_office",
        entityType: "night_audit_run",
        entityId: out.runId,
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "night-audit/post",
        "تعذر ترحيل إيراد الغرف",
        "Failed to post the room charges",
      );
    }
  },
);

router.post(
  "/front-office/end-of-day/close",
  requireAnyPermission(["front_office", "close_day"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    try {
      const actor = su(req);
      const out = await withTenant(propertyId, async (tenantDb) => {
        const current = await ensureBusinessDate(tenantDb);
        // Lock the row so two cashiers cannot close the same day at once.
        await tenantDb.execute(
          sql`SELECT id FROM business_dates WHERE id = ${current.id} FOR UPDATE`,
        );
        const businessDate = String(current.business_date);
        // A day does not close on an empty revenue line: the night audit posts
        // the room charges first. The close refuses until that run exists, and
        // until every folio the run could not price has been fixed.
        const auditDone = await tenantDb.execute(
          sql`SELECT id, exceptions FROM night_audit_runs WHERE business_date = ${businessDate}`,
        );
        const auditRun = (auditDone.rows ?? [])[0] as Row | undefined;
        if (!auditRun) {
          return {
            error: 409 as const,
            message: `لا يمكن إغلاق ${businessDate} قبل ترحيل إيراد الغرف لهذا اليوم`,
            messageEn: `Cannot close ${businessDate} before the day's room charges are posted`,
          };
        }
        const runExceptions = Array.isArray(auditRun.exceptions)
          ? (auditRun.exceptions as Record<string, unknown>[])
          : [];
        if (runExceptions.length) {
          const names = runExceptions
            .map((e) => String(e.guestName ?? ""))
            .filter(Boolean)
            .join("، ");
          return {
            error: 409 as const,
            message: `لا يمكن إغلاق ${businessDate}: ${runExceptions.length} حساب لم يتم تسعيره (${names})، افتح الحساب من الاستقبال وأسند له خطة أسعار ثم أعد الترحيل`,
            messageEn: `Cannot close ${businessDate}: ${runExceptions.length} folio(s) could not be priced (${runExceptions
              .map((e) => String(e.guestName ?? ""))
              .filter(Boolean)
              .join(
                ", ",
              )}). Open the folio at the front desk, assign a rate plan, and run the audit again`,
            exceptions: runExceptions,
          };
        }
        const state = await gatherCloseState(tenantDb, businessDate);

        // A day that was reopened can be closed again: the row is the record of
        // the date, not a lock on it. Only a day that is closed and was not
        // reopened since is "already closed".
        const existingRun = await tenantDb.execute(
          sql`SELECT id, reopened_at FROM end_of_day_runs WHERE business_date = ${businessDate}`,
        );
        const existingRunRow = (existingRun.rows ?? [])[0] as Row | undefined;
        if (existingRunRow && !existingRunRow.reopened_at) {
          return {
            error: 409 as const,
            message: `${businessDate} is already closed`,
          };
        }

        const run = existingRunRow
          ? await tenantDb.execute(
              sql`UPDATE end_of_day_runs
                     SET closed_at = NOW(), closed_by = ${actor.username},
                         revenue = ${state.totals.revenue},
                         tax = ${state.totals.tax},
                         payments = ${state.totals.payments},
                         adjustments = ${state.totals.adjustments},
                         totals = ${JSON.stringify(state.totals)}::jsonb,
                         exceptions = ${JSON.stringify(state.exceptions)}::jsonb,
                         status = ${state.exceptions.length ? "closed_with_exceptions" : "closed"},
                         reopened_at = NULL, reopened_by = NULL, reopen_reason = ''
                   WHERE id = ${existingRunRow.id}
                   RETURNING id`,
            )
          : await tenantDb.execute(
              sql`INSERT INTO end_of_day_runs
                    (business_date, closed_by, revenue, tax, payments, adjustments,
                     totals, exceptions, status)
                  VALUES (${businessDate}, ${actor.username}, ${state.totals.revenue},
                          ${state.totals.tax}, ${state.totals.payments},
                          ${state.totals.adjustments},
                          ${JSON.stringify(state.totals)}::jsonb,
                          ${JSON.stringify(state.exceptions)}::jsonb,
                          ${state.exceptions.length ? "closed_with_exceptions" : "closed"})
                  ON CONFLICT (business_date) DO NOTHING
                  RETURNING id`,
            );
        if (!(run.rows ?? []).length) {
          return {
            error: 409 as const,
            message: `${businessDate} is already closed`,
          };
        }
        const runId = Number((run.rows[0] as Row).id);

        // The close leaves two snapshot reports behind, as Opera's End of Day
        // does. They describe the day as it closed, so only closing it again
        // after a reopen writes them again.
        await tenantDb.execute(
          sql`INSERT INTO end_of_day_reports
                (business_date, kind, name, data, generated_by)
              VALUES
                (${businessDate}, 'trial_balance', 'Trial Balance',
                 ${JSON.stringify({ totals: state.totals })}::jsonb, ${actor.username}),
                (${businessDate}, 'guest_balance_snapshot', 'Guest Balance Snapshot',
                 ${JSON.stringify({
                   folios: state.openFolios.map((f) => ({
                     id: f.id,
                     guestName: f.guestName,
                     balance: f.balance,
                   })),
                 })}::jsonb, ${actor.username})
              ON CONFLICT (business_date, kind) DO UPDATE
                SET data = EXCLUDED.data, generated_at = NOW(),
                    generated_by = EXCLUDED.generated_by`,
        );

        const next = nextBusinessDate(businessDate);
        await tenantDb.execute(
          sql`UPDATE business_dates
                 SET business_date = ${next}, last_closed_at = NOW(),
                     last_closed_by = ${actor.username}, updated_at = NOW()
               WHERE id = ${current.id}`,
        );

        // The new night's room charges are posted by the night audit for the
        // new business date, not silently here: a close that also charged the
        // guests could half-post and leave the date moved.
        const nightsPosted = 0;

        return {
          ok: true as const,
          runId,
          closedDate: businessDate,
          businessDate: next,
          totals: state.totals,
          exceptions: state.exceptions,
          nightsPosted,
        };
      });
      if ("error" in out) {
        res.status(Number(out.error) || 500).json(refusal(out));
        return;
      }
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "إغلاق يوم العمل",
        actionType: "UPDATE",
        module: "front_office",
        entityType: "end_of_day_run",
        entityId: out.runId,
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "end-of-day/close",
        "تعذر إغلاق يوم العمل",
        "Failed to close the business day",
      );
    }
  },
);

const ReopenDayBody = z.object({
  // A reopen is a judgement call, so it carries the reason it was made.
  reason: z.string().trim().min(5).max(500),
});

/**
 * Undo tonight's close.
 *
 * A hotel closes the day at 23:00 while the bar is still posting, and until now
 * the only way back was a database edit. This marks the close reopened (the row
 * stays, with who and why), moves the business date back one day, and refuses
 * outright if anything has already been posted on the later date - reopening
 * across real postings is how books get corrupted.
 */
router.post(
  "/front-office/end-of-day/reopen",
  requireAnyPermission(["front_office", "close_day"]),
  async (req, res): Promise<void> => {
    const propertyId = resolveProperty(req, res);
    if (!propertyId) return;
    const parsed = ReopenDayBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "سبب إعادة فتح اليوم مطلوب",
        errorEn: "A reason is required to reopen the day",
        details: parsed.error.issues,
      });
      return;
    }
    try {
      const actor = su(req);
      const out = await withTenant(propertyId, async (tenantDb) => {
        const current = await ensureBusinessDate(tenantDb);
        await tenantDb.execute(
          sql`SELECT id FROM business_dates WHERE id = ${current.id} FOR UPDATE`,
        );
        const currentDate = String(current.business_date);
        const target = previousBusinessDate(currentDate);

        const runRes = await tenantDb.execute(
          sql`SELECT id, reopened_at FROM end_of_day_runs WHERE business_date = ${target}`,
        );
        const run = (runRes.rows ?? [])[0] as Row | undefined;
        if (!run) {
          return {
            error: 409 as const,
            message: `لا يوجد إغلاق ليوم ${target} لإعادة فتحه`,
            messageEn: `There is no close for ${target} to reopen`,
          };
        }
        if (run.reopened_at) {
          return {
            error: 409 as const,
            message: `تم إعادة فتح ${target} بالفعل`,
            messageEn: `${target} has already been reopened`,
          };
        }

        // Anything already posted on the later date makes the reopen unsafe.
        const checks: Array<{ labelAr: string; labelEn: string; q: any }> = [
          {
            labelAr: "قيود حسابات النزلاء",
            labelEn: "guest folio postings",
            q: sql`SELECT count(*)::int AS n FROM folio_postings
                    WHERE business_date = ${currentDate} AND voided_at IS NULL`,
          },
          {
            labelAr: "قيود اليومية",
            labelEn: "ledger entries",
            q: sql`SELECT count(*)::int AS n FROM gl_entries
                    WHERE entry_date = ${currentDate}`,
          },
          {
            labelAr: "ترحيل إيراد الغرف",
            labelEn: "night audit runs",
            q: sql`SELECT count(*)::int AS n FROM night_audit_runs
                    WHERE business_date = ${currentDate}`,
          },
        ];
        const blocking: Array<{
          labelAr: string;
          labelEn: string;
          count: number;
        }> = [];
        for (const check of checks) {
          const found = await tenantDb.execute(check.q);
          const count = Number(((found.rows ?? [])[0] as Row)?.n ?? 0);
          if (count > 0) {
            blocking.push({
              labelAr: check.labelAr,
              labelEn: check.labelEn,
              count,
            });
          }
        }
        if (blocking.length) {
          return {
            error: 409 as const,
            message: `لا يمكن إعادة فتح ${target}: تم الترحيل على ${currentDate} بالفعل (${blocking
              .map((b) => `${b.labelAr}: ${b.count}`)
              .join("، ")})`,
            messageEn: `Cannot reopen ${target}: things are already posted on ${currentDate} (${blocking
              .map((b) => `${b.labelEn}: ${b.count}`)
              .join(", ")})`,
            blocking,
          };
        }

        await tenantDb.execute(
          sql`UPDATE end_of_day_runs
                 SET reopened_at = NOW(), reopened_by = ${actor.username},
                     reopen_reason = ${parsed.data.reason}
               WHERE id = ${run.id}`,
        );
        await tenantDb.execute(
          sql`UPDATE business_dates
                 SET business_date = ${target}, updated_at = NOW()
               WHERE id = ${current.id}`,
        );

        return {
          ok: true as const,
          businessDate: target,
          reopenedDate: target,
          closedDate: currentDate,
          runId: Number(run.id),
          reason: parsed.data.reason,
        };
      });
      if ("error" in out) {
        const errBody: Record<string, unknown> = { error: out.message };
        if ((out as any).messageEn) errBody.errorEn = (out as any).messageEn;
        if ((out as any).blocking) errBody.blocking = (out as any).blocking;
        res.status(Number(out.error) || 500).json(errBody);
        return;
      }
      await logActivity({
        req,
        propertyId,
        username: actor.username,
        userId: actor.userId,
        userRole: actor.userRole,
        action: "إعادة فتح يوم العمل",
        actionType: "UPDATE",
        module: "front_office",
        entityType: "end_of_day_run",
        entityId: out.runId,
      });
      res.json(out);
    } catch (err) {
      fail(
        res,
        err,
        "end-of-day/reopen",
        "تعذر إعادة فتح يوم العمل",
        "Failed to reopen the business day",
      );
    }
  },
);

export default router;
