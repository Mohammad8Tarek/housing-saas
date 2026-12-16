/**
 * Restaurant check arithmetic.
 *
 * The order is fixed: the member's tier discount comes off the subtotal first,
 * the outlet's service charge is a percentage of what is left, and tax is a
 * percentage of the discounted subtotal plus the service charge. Each figure is
 * stored rounded to the piastre; the total is rounded from the unrounded parts.
 */

const money = (value: number) => value.toFixed(2);

export type CheckRates = {
  /** sum of the live (non-void) line totals */
  subtotal: number;
  /** the member tier's discount, 0 when the check carries no member */
  discountPercent: number;
  serviceChargePercent: number;
  taxPercent: number;
};

export function checkTotals(rates: CheckRates) {
  const { subtotal, discountPercent } = rates;
  const discountAmount = (subtotal * discountPercent) / 100;
  const afterDiscount = subtotal - discountAmount;
  const serviceCharge = (afterDiscount * rates.serviceChargePercent) / 100;
  const taxAmount = ((afterDiscount + serviceCharge) * rates.taxPercent) / 100;
  const total = afterDiscount + serviceCharge + taxAmount;
  return {
    subtotal: money(subtotal),
    discountAmount: money(discountAmount),
    serviceCharge: money(serviceCharge),
    taxAmount: money(taxAmount),
    total: money(total),
  };
}

/**
 * A check with nothing on it is not a sale: settling it would move a table to
 * cleaning and post nothing, which reads as a lost bill.
 */
export function isEmptyCheck(
  recalculated: { total: string | number } | null | undefined,
): boolean {
  return !recalculated || Number(recalculated.total) <= 0;
}
