/**
 * Rate engine.
 *
 * Pure and DB-free on purpose: what a stay costs is the kind of decision that
 * must be testable without Postgres, and it is the same function the API uses
 * to post nightly charges and the admin uses to preview a plan.
 *
 * Money is handled as JS numbers rounded to 2 decimals; the database stores
 * numeric(12,2) and does the summing, so no float drift accumulates.
 */

export type RatePricingMode = "nightly" | "weekly" | "monthly";

export interface RatePlanLike {
  code?: string;
  nameEn?: string;
  pricingMode: RatePricingMode | string;
  baseAmount: number | string;
  taxPercent: number | string;
}

export interface RatePriceLike {
  roomType: string;
  amount: number | string;
}

export interface RateSeasonLike {
  name: string;
  startDate: string;
  endDate: string;
  multiplier: number | string;
}

export interface RateLine {
  date: string;
  amount: number;
  seasonName: string | null;
  source: "room_type" | "base";
}

export interface StayRate {
  lines: RateLine[];
  nights: number;
  subtotal: number;
  tax: number;
  total: number;
  currency?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function round2(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function toAmount(value: number | string | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function parse(value: string): Date {
  if (!isValidDate(value)) throw new Error(`Invalid date: ${String(value)}`);
  return new Date(`${value}T00:00:00Z`);
}

export function addDays(value: string, days: number): string {
  const d = parse(value);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The nights of a stay: half-open interval, so a stay from the 1st to the 3rd
 * is two nights (1st, 2nd). Throws when the interval is empty or inverted.
 */
export function nightsBetween(checkIn: string, checkOut: string): string[] {
  const start = parse(checkIn);
  const end = parse(checkOut);
  if (end.getTime() <= start.getTime()) {
    throw new Error("checkOutDate must be after checkInDate");
  }
  const out: string[] = [];
  for (
    let d = start;
    d.getTime() < end.getTime();
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** The first season covering this date, or null. Inclusive on both ends. */
export function seasonFor(
  date: string,
  seasons: RateSeasonLike[],
): RateSeasonLike | null {
  for (const s of seasons) {
    if (!isValidDate(s.startDate) || !isValidDate(s.endDate)) continue;
    if (date >= s.startDate && date <= s.endDate) return s;
  }
  return null;
}

/**
 * Amount for one night, before seasons:
 *  - nightly: the plan's rate
 *  - weekly:  the plan's rate is per week, so a night is 1/7 of it
 *  - monthly: the plan's rate is per month, so a night is 1/30 of it
 */
export function nightlyBaseAmount(plan: RatePlanLike): number {
  const base = toAmount(plan.baseAmount);
  switch (String(plan.pricingMode)) {
    case "weekly":
      return base / 7;
    case "monthly":
      return base / 30;
    default:
      return base;
  }
}

export function computeStayRate(opts: {
  plan: RatePlanLike;
  prices?: RatePriceLike[];
  seasons?: RateSeasonLike[];
  checkIn: string;
  checkOut: string;
  roomType?: string;
  /** Overrides the plan's per-night amount, e.g. a negotiated rate on a stay. */
  overrideNightly?: number | null;
}): StayRate {
  const nights = nightsBetween(opts.checkIn, opts.checkOut);
  const prices = opts.prices ?? [];
  const seasons = opts.seasons ?? [];

  const roomTypePrice =
    opts.roomType && opts.roomType.trim()
      ? prices.find(
          (p) =>
            String(p.roomType).trim().toLowerCase() ===
            opts.roomType!.trim().toLowerCase(),
        )
      : undefined;

  const override =
    opts.overrideNightly === null || opts.overrideNightly === undefined
      ? null
      : toAmount(opts.overrideNightly);

  const baseNightly =
    override !== null
      ? override
      : roomTypePrice
        ? toAmount(roomTypePrice.amount)
        : nightlyBaseAmount(opts.plan);

  const source: RateLine["source"] = roomTypePrice ? "room_type" : "base";

  const lines: RateLine[] = nights.map((date) => {
    const season = seasonFor(date, seasons);
    const multiplier = season ? toAmount(season.multiplier) || 1 : 1;
    return {
      date,
      amount: round2(baseNightly * multiplier),
      seasonName: season ? season.name : null,
      source,
    };
  });

  const subtotal = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  const tax = round2((subtotal * toAmount(opts.plan.taxPercent)) / 100);

  return {
    lines,
    nights: lines.length,
    subtotal,
    tax,
    total: round2(subtotal + tax),
  };
}
