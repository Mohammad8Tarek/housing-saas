/**
 * The arithmetic behind the statements, apart from where the figures come from.
 */
import { addDays } from "./rates.js";

const round = (value: number) => Math.round(value * 100) / 100;

export type AccountBalance = {
  accountId: number;
  code: string;
  nameAr: string;
  nameEn: string;
  accountType: string;
  debit: number;
  credit: number;
};

type SheetRow = Pick<
  AccountBalance,
  "accountId" | "code" | "nameAr" | "nameEn"
> & { balance: number };

/**
 * What the hotel owns, and who has a claim on it. What was earned and not
 * closed into retained earnings yet is a claim of the owners like any other, so
 * the two sides agree on every day of the year and not only after a close.
 */
export function balanceSheetFrom(rows: AccountBalance[]) {
  const section = (type: string, sign: 1 | -1): SheetRow[] =>
    rows
      .filter((row) => row.accountType === type)
      .map(({ accountId, code, nameAr, nameEn, debit, credit }) => ({
        accountId,
        code,
        nameAr,
        nameEn,
        balance: round(sign * (debit - credit)),
      }))
      .filter((row) => row.balance !== 0);
  const total = (list: SheetRow[]) =>
    round(list.reduce((sum, row) => sum + row.balance, 0));

  const assets = section("asset", 1);
  const liabilities = section("liability", -1);
  const equity = section("equity", -1);
  const earnings = round(
    total(section("revenue", -1)) - total(section("expense", 1)),
  );
  const totals = {
    assets: total(assets),
    liabilities: total(liabilities),
    equity: round(total(equity) + earnings),
  };
  return {
    assets,
    liabilities,
    equity,
    /** profit or loss of the time since the last year was closed */
    earnings,
    totals: {
      ...totals,
      balanced: totals.assets === round(totals.liabilities + totals.equity),
    },
  };
}

export type Debt = {
  id: number;
  /** whose debt it is; debts with one key are added up */
  partyKey: string;
  name: string;
  nameAr: string;
  document: string;
  date: string;
  dueDate: string;
  currency: string;
  /** still unpaid; below zero is money paid ahead */
  amount: number;
};

export const AGE_BANDS = ["notDue", "d30", "d60", "d90", "older"] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

export function ageBand(dueDate: string, asOf: string): AgeBand {
  if (asOf <= dueDate) return "notDue";
  if (asOf <= addDays(dueDate, 30)) return "d30";
  if (asOf <= addDays(dueDate, 60)) return "d60";
  if (asOf <= addDays(dueDate, 90)) return "d90";
  return "older";
}

type Bands = Record<AgeBand, number> & { total: number };
const emptyBands = (): Bands => ({
  notDue: 0,
  d30: 0,
  d60: 0,
  d90: 0,
  older: 0,
  total: 0,
});
const addTo = (bands: Bands, band: AgeBand, amount: number) => {
  bands[band] = round(bands[band] + amount);
  bands.total = round(bands.total + amount);
};

/** One row per debtor and currency, the oldest money first, with its documents. */
export function ageDebts(debts: Debt[], asOf: string) {
  const parties = new Map<
    string,
    Bands & {
      key: string;
      name: string;
      nameAr: string;
      currency: string;
      documents: Array<
        Pick<Debt, "id" | "document" | "date" | "dueDate" | "amount"> & {
          band: AgeBand;
        }
      >;
    }
  >();
  const totals = new Map<string, Bands & { currency: string }>();
  for (const debt of debts) {
    if (debt.amount === 0) continue;
    const key = `${debt.partyKey}|${debt.currency}`;
    const party = parties.get(key) ?? {
      ...emptyBands(),
      key,
      name: debt.name,
      nameAr: debt.nameAr,
      currency: debt.currency,
      documents: [],
    };
    const total = totals.get(debt.currency) ?? {
      ...emptyBands(),
      currency: debt.currency,
    };
    const band = ageBand(debt.dueDate, asOf);
    addTo(party, band, debt.amount);
    addTo(total, band, debt.amount);
    party.documents.push({
      id: debt.id,
      document: debt.document,
      date: debt.date,
      dueDate: debt.dueDate,
      amount: debt.amount,
      band,
    });
    parties.set(key, party);
    totals.set(debt.currency, total);
  }
  return {
    parties: [...parties.values()].sort(
      (a, b) => b.older - a.older || b.total - a.total,
    ),
    totals: [...totals.values()],
  };
}
