/**
 * Money in another currency, on its way into books that are kept in one.
 *
 * A record is worth what its currency was worth on its own day. What settles
 * it later moves at that later day's rate, so the two differ by a little, and
 * the difference is a gain or a loss of its own: never a debt that is left on
 * a bill already paid.
 */
import { and, desc, eq, lte, sql, type SQLWrapper } from "drizzle-orm";
import { exchangeRatesTable } from "@workspace/db";
import { BOOKS_CURRENCY } from "./books-currency.js";
import { hotelToday } from "./business-date.js";
import { Refusal } from "./refusal.js";

export const currencyOf = (value?: string | null): string =>
  (value || BOOKS_CURRENCY).trim().toUpperCase();

/** The rate in force on a day: the latest one entered for it or before it. */
export async function rateOn(
  tenantDb: any,
  currency: string | null | undefined,
  date: string,
): Promise<number | null> {
  const code = currencyOf(currency);
  if (code === BOOKS_CURRENCY) return 1;
  const [row] = await tenantDb
    .select({ rate: exchangeRatesTable.rate })
    .from(exchangeRatesTable)
    .where(
      and(
        eq(exchangeRatesTable.currency, code),
        lte(exchangeRatesTable.rateDate, date),
      ),
    )
    .orderBy(desc(exchangeRatesTable.rateDate))
    .limit(1);
  return row ? Number(row.rate) : null;
}

/** The same, for a step that cannot go on without one. */
export async function requireRate(
  tenantDb: any,
  currency: string | null | undefined,
  date = hotelToday(),
): Promise<number> {
  const rate = await rateOn(tenantDb, currency, date);
  if (rate === null)
    throw new Refusal(
      409,
      `there is no exchange rate for ${currencyOf(currency)} on ${date}; add it in Accounting › Currencies first`,
      `مفيش سعر صرف لعملة ${currencyOf(currency)} يوم ${date}؛ سجّله في الحسابات › العملات الأول`,
    );
  return rate;
}

/** An amount in the books' currency, inside a query. */
export const inBooksCurrency = (
  amount: SQLWrapper,
  currency: SQLWrapper,
  date: SQLWrapper | string,
) => sql`(${amount} * coalesce((
    select r.rate from exchange_rates r
     where r.currency = upper(trim(${currency})) and r.rate_date <= (${date})::date
     order by r.rate_date desc limit 1), 1))`;

const cents = (value: number) => Math.round(value * 100);

export type ForeignLine = {
  accountCode: string;
  /** debit less credit, in the record's own currency */
  amount: number;
  /** what it is worth in the books, when that is already known */
  worth?: number;
};

export type Settling = {
  accountCode: string;
  /** still open on the record, debit less credit, in both currencies */
  open: { amount: number; worth: number };
  /** money moves at the day's rate; a discount undoes the charge at its own */
  byMoney: boolean;
};

/**
 * Each line in the books' currency, and what the exchange itself gained
 * (below zero) or lost. Amounts are signed: debits above zero.
 */
export function intoBooks(
  lines: ForeignLine[],
  rate: number,
  settling?: Settling,
): { worths: number[]; exchange: number } {
  let others = rate;
  const worths = lines.map((line) => {
    if (line.worth !== undefined)
      return cents(line.worth) * Math.sign(line.amount);
    if (!settling || line.accountCode !== settling.accountCode) return null;
    const { amount: open, worth } = settling.open;
    if (!open || line.amount * open >= 0) return null;
    // Up to what is open leaves at what it came in for; beyond it is new.
    const size = Math.abs(line.amount);
    const closed = Math.min(size, Math.abs(open));
    const value = closed * (worth / open) + (size - closed) * rate;
    if (!settling.byMoney) others = value / size;
    return cents(value) * Math.sign(line.amount);
  });
  const settled = worths.some((worth) => worth !== null);
  const all = lines.map(
    (line, index) => worths[index] ?? cents(line.amount * others),
  );
  let rest = all.reduce((sum, worth) => sum + worth, 0);

  // Piastres lost to rounding belong to the largest line, not to an exchange.
  const oneRate = !settled || (settling && !settling.byMoney);
  if (
    rest !== 0 &&
    oneRate &&
    !lines.some((line) => line.worth !== undefined)
  ) {
    const largest = all.reduce(
      (best, worth, index) =>
        lines[index].accountCode !== settling?.accountCode &&
        (best < 0 || Math.abs(worth) > Math.abs(all[best]))
          ? index
          : best,
      -1,
    );
    if (largest >= 0) {
      all[largest] -= rest;
      rest = 0;
    }
  }
  return {
    worths: all.map((worth) => worth / 100),
    exchange: (0 - rest) / 100,
  };
}
