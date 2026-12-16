/**
 * Three-way match classification: what was ordered, what arrived (the
 * receipts) and what the supplier billed, for one purchase order.
 */

/** A tolerance of one piastre: rounding must never raise a variance. */
export const MATCH_TOLERANCE = 0.01;

export type MatchStatus =
  | "matched"
  | "awaiting_receipt"
  | "awaiting_invoice"
  | "variance"
  | "over_invoiced"
  | "over_received";

export function classifyMatch(
  ordered: number,
  received: number,
  invoiced: number,
): MatchStatus {
  if (received + MATCH_TOLERANCE < ordered && invoiced === 0) {
    return "awaiting_receipt";
  }
  if (received > 0 && invoiced === 0) return "awaiting_invoice";
  if (invoiced > received + MATCH_TOLERANCE) return "over_invoiced";
  if (received > ordered + MATCH_TOLERANCE) return "over_received";
  if (Math.abs(invoiced - received) > MATCH_TOLERANCE) return "variance";
  return "matched";
}

/**
 * The cap on a supplier invoice recorded against an order: its net subtotal
 * may not exceed the value received on the order less what has already been
 * invoiced on it (net), give or take a piastre. Tax the supplier charged is
 * not part of the comparison, because an order raised without VAT still gets
 * an invoice that carries it.
 */
export function invoiceCap(
  subtotal: number,
  receivedValue: number,
  invoicedNetSoFar: number,
): { allowed: number; over: boolean } {
  const allowed = receivedValue - invoicedNetSoFar;
  return { allowed, over: subtotal - allowed > 0.01 };
}
