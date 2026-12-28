/**
 * Business date and end-of-day close — the pure half.
 *
 * A hotel's "today" is not the wall clock: it advances when the night audit is
 * closed, and everything posted in between belongs to that business date. The
 * rules here are DB-free so the close can be tested without Postgres; the
 * transactional half lives in the front-office routes.
 */
import { addDays, isValidDate, round2, toAmount } from "./rates.js";
import { type FolioPostingLike, summarizePostings } from "./folio.js";

export const DEFAULT_BUSINESS_DATE_OFFSET_MINUTES = 0;

/** Today's date in the property's timezone, as YYYY-MM-DD. */
export function todayIn(
  timeZone = "Africa/Cairo",
  now: Date = new Date(),
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts;
}

/** Today where the hotel is. UTC is still on yesterday until 02:00 in Cairo. */
export function hotelToday(now: Date = new Date()): string {
  return todayIn(process.env.BUSINESS_TIMEZONE || "Africa/Cairo", now);
}

export function nextBusinessDate(current: string): string {
  if (!isValidDate(current))
    throw new Error(`Invalid business date: ${current}`);
  return addDays(current, 1);
}

/**
 * The date a reopen goes back to. Only ever one day: a reopen is "undo
 * tonight's close", not a way to walk the books backwards.
 */
export function previousBusinessDate(current: string): string {
  if (!isValidDate(current))
    throw new Error(`Invalid business date: ${current}`);
  return addDays(current, -1);
}

export type ExceptionSeverity = "error" | "warning";

export interface CloseException {
  code: string;
  /** Arabic: this is what the screen shows. */
  message: string;
  /** English, for logs and reports. */
  messageEn?: string;
  severity: ExceptionSeverity;
  folioId?: number;
}

export interface CloseInput {
  businessDate: string;
  openFolios: Array<{ id: number; guestName: string; balance: number }>;
  staysWithoutRate: Array<{ id: number; guestName: string }>;
  unpostedNights: Array<{ id: number; guestName: string; nights: number }>;
  zeroPostings: Array<{ id: number; folioId: number }>;
}

/**
 * What the night audit must tell the desk before it closes the day.
 *
 * `error` blocks nothing on its own — an Opera-shaped close records the
 * exceptions and still closes the day, because a hotel cannot be stopped from
 * rolling the date. The distinction is for the UI and the report.
 */
export function collectCloseExceptions(input: CloseInput): CloseException[] {
  const out: CloseException[] = [];

  for (const f of input.openFolios) {
    const balance = round2(toAmount(f.balance));
    if (balance !== 0) {
      out.push({
        code: balance > 0 ? "OPEN_BALANCE" : "NEGATIVE_BALANCE",
        // The screen is Arabic, so the sentence is Arabic and the code above
        // stays the machine-readable one for logs and reports.
        message:
          balance > 0
            ? `الحساب ${f.id} (${f.guestName}) عليه مديونية ${balance.toFixed(2)}`
            : `الحساب ${f.id} (${f.guestName}) له رصيد دائن ${Math.abs(balance).toFixed(2)}`,
        messageEn:
          balance > 0
            ? `Folio ${f.id} (${f.guestName}) still owes ${balance.toFixed(2)}`
            : `Folio ${f.id} (${f.guestName}) has a credit of ${Math.abs(balance).toFixed(2)}`,
        severity: balance > 0 ? "warning" : "error",
        folioId: f.id,
      });
    }
  }

  for (const s of input.staysWithoutRate) {
    out.push({
      code: "NO_RATE_PLAN",
      message: `الحساب ${s.id} (${s.guestName}) مقيم بلا خطة أسعار`,
      messageEn: `Folio ${s.id} (${s.guestName}) is in house with no rate plan`,
      severity: "error",
      folioId: s.id,
    });
  }

  for (const n of input.unpostedNights) {
    out.push({
      code: "UNPOSTED_NIGHTS",
      message: `الحساب ${n.id} (${n.guestName}) لديه ${n.nights} ليلة لم تُرحَّل بعد`,
      messageEn: `Folio ${n.id} (${n.guestName}) has ${n.nights} night(s) not yet posted`,
      severity: "warning",
      folioId: n.id,
    });
  }

  for (const z of input.zeroPostings) {
    out.push({
      code: "ZERO_POSTING",
      message: `الحساب ${z.folioId} به حركة بقيمة صفر (${z.id})`,
      messageEn: `Folio ${z.folioId} has a zero-amount posting (${z.id})`,
      severity: "warning",
      folioId: z.folioId,
    });
  }

  return out;
}

export interface DayTotals {
  revenue: number;
  tax: number;
  payments: number;
  adjustments: number;
  byCode: Record<string, number>;
  byMethod: Record<string, number>;
}

/** Totals for one business date, from the ledger rows only. */
export function dayTotals(
  postings: Array<
    FolioPostingLike & {
      businessDate?: string;
      code?: string;
      method?: string | null;
      source?: string;
    }
  >,
): DayTotals {
  const byCode: Record<string, number> = {};
  const byMethod: Record<string, number> = {};
  let revenue = 0;
  let tax = 0;
  let payments = 0;
  let adjustments = 0;

  for (const p of postings) {
    if (p.voidedAt) continue;
    const amount = toAmount(p.amount);
    const code = (p.code || p.kind || "OTHER").toUpperCase();
    if (p.kind === "charge") {
      if (code === "TAX" || p.source === "tax") tax += amount;
      else revenue += amount;
      byCode[code] = round2((byCode[code] ?? 0) + amount);
    } else if (p.kind === "payment") {
      // stored below zero; a refund is stored above it and lowers the takings
      payments -= amount;
      const method = (p.method || "OTHER").toUpperCase();
      byMethod[method] = round2((byMethod[method] ?? 0) - amount);
    } else {
      adjustments += amount;
      byCode[code] = round2((byCode[code] ?? 0) + amount);
    }
  }

  return {
    revenue: round2(revenue),
    tax: round2(tax),
    payments: round2(payments),
    adjustments: round2(adjustments),
    byCode,
    byMethod,
  };
}

/** Totals for a whole folio, keyed the same way (used by the folio screen). */
export function folioTotals(postings: FolioPostingLike[]) {
  return summarizePostings(postings);
}
