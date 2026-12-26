/**
 * Money collected against a price: club subscriptions and sports enrolments
 * take it on the same terms, so the terms are written once.
 */

/** A money field a form left blank ("" or null) was not given, it is not zero. */
export function given(value: unknown): string | number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return value as string | number;
}

export function paymentMethodOf(body: Record<string, unknown>): string {
  return String(body.paymentMethod || "cash");
}

/** Taking more than the price is a typing mistake until someone raises it. */
export function overpaidRefusal(price: number): {
  message: string;
  messageAr: string;
} {
  const shown = price.toFixed(2);
  return {
    message: `the amount collected is more than the price (${shown})`,
    messageAr: `المبلغ المحصل أكبر من السعر (${shown})`,
  };
}

/** Which button a change in the amount collected is: taking money or giving it back. */
export function moneyButton(
  next: number,
  before: string | number,
): "collect" | "refund" | null {
  const moved = Math.round((next - Number(before)) * 100);
  return moved === 0 ? null : moved > 0 ? "collect" : "refund";
}
