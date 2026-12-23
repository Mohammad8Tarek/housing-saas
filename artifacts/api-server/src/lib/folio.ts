/**
 * Folio ledger rules.
 *
 * The ledger is append-only: a posting is never edited or deleted. A mistake is
 * voided (voided_at) or corrected with an adjustment. The balance is always the
 * sum of live postings, computed, never stored as truth — that is what makes the
 * end-of-day reconciliation trustworthy.
 *
 * Pure and DB-free so the arithmetic can be tested without Postgres.
 */
import { round2, toAmount } from "./rates.js";

export type PostingKind = "charge" | "payment" | "adjustment";

export interface FolioPostingLike {
  kind: PostingKind | string;
  amount: number | string;
  voidedAt?: Date | string | null;
}

export function isLive(posting: FolioPostingLike): boolean {
  return !posting.voidedAt;
}

export function livePostings<T extends FolioPostingLike>(postings: T[]): T[] {
  return postings.filter(isLive);
}

/** Charges and adjustments are positive, payments are negative. */
export function signedAmount(
  kind: PostingKind | string,
  amount: number,
): number {
  const value = Math.abs(toAmount(amount));
  if (kind === "payment") return round2(-value);
  return round2(value);
}

export function folioBalance(postings: FolioPostingLike[]): number {
  return round2(
    livePostings(postings).reduce((sum, p) => sum + toAmount(p.amount), 0),
  );
}

export interface FolioSummary {
  charges: number;
  payments: number;
  adjustments: number;
  balance: number;
  postings: number;
}

export function summarizePostings(postings: FolioPostingLike[]): FolioSummary {
  const live = livePostings(postings);
  let charges = 0;
  let payments = 0;
  let adjustments = 0;
  for (const p of live) {
    const amount = toAmount(p.amount);
    if (p.kind === "charge") charges += amount;
    else if (p.kind === "payment") payments += Math.abs(amount);
    else adjustments += amount;
  }
  return {
    charges: round2(charges),
    payments: round2(payments),
    adjustments: round2(adjustments),
    balance: folioBalance(postings),
    postings: live.length,
  };
}

/** A folio may only be closed once nothing is owed and nothing is refundable. */
export function canCloseFolio(postings: FolioPostingLike[]): boolean {
  return folioBalance(postings) === 0;
}

/** Running balance after each live posting, in ledger order. */
export function runningBalance<T extends FolioPostingLike>(
  postings: T[],
): Array<T & { runningBalance: number }> {
  let balance = 0;
  return livePostings(postings).map((p) => {
    balance = round2(balance + toAmount(p.amount));
    return { ...p, runningBalance: balance };
  });
}

export function validatePostingInput(input: {
  kind: PostingKind | string;
  amount?: number | string;
  quantity?: number | string;
  unitAmount?: number | string;
  method?: string | null;
}):
  | { ok: true; amount: number; quantity: number; unitAmount: number }
  | { ok: false; error: string; errorEn?: string } {
  if (!["charge", "payment", "adjustment"].includes(String(input.kind))) {
    return {
      ok: false,
      error: "نوع القيد يجب أن يكون تحميلاً أو دفعة أو تسوية",
      errorEn: "kind must be charge, payment or adjustment",
    };
  }
  const quantity =
    input.quantity === undefined ||
    input.quantity === null ||
    input.quantity === ""
      ? 1
      : toAmount(input.quantity);
  if (quantity <= 0)
    return {
      ok: false,
      error: "الكمية يجب أن تكون أكبر من صفر",
      errorEn: "quantity must be greater than 0",
    };

  const unitAmount =
    input.unitAmount === undefined ||
    input.unitAmount === null ||
    input.unitAmount === ""
      ? 0
      : toAmount(input.unitAmount);

  const explicit =
    input.amount === undefined || input.amount === null || input.amount === ""
      ? null
      : toAmount(input.amount);

  const amount = round2(
    explicit === null ? quantity * unitAmount : Math.abs(explicit),
  );
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      error: "المبلغ يجب أن يكون أكبر من صفر",
      errorEn: "amount must be greater than 0",
    };
  }
  if (input.kind === "payment" && !input.method) {
    return {
      ok: false,
      error: "الدفعة تحتاج طريقة دفع",
      errorEn: "a payment needs a method",
    };
  }
  return { ok: true, amount, quantity, unitAmount: round2(unitAmount) };
}
