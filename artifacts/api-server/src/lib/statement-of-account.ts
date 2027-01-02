/**
 * A partner's statement, and how old what they are owed has become.
 *
 * A ledger line that knows which partner it belongs to is the difference
 * between books that balance and books that can answer "who do we owe, and how
 * late are we". The statement is the partner's own view of their account: every
 * line with a running balance, so a supplier can be shown the same figures the
 * hotel sees. The ageing is the same debt sorted by how long it has been due,
 * which is the only form in which anybody acts on it.
 *
 * The buckets are a reporting convention, not a legal rate: current (not yet
 * due), 1-30, 31-60, 61-90 and over 90 days past the due date.
 */

const round2 = (value: number) => Math.round(value * 100) / 100;

export type StatementLine = {
  entryDate: string;
  entryNo?: string;
  description: string;
  debit: number;
  credit: number;
};

export type Statement = {
  opening: number;
  closing: number;
  totalDebit: number;
  totalCredit: number;
  lines: Array<StatementLine & { balance: number }>;
};

/**
 * The partner's account in date order, with the balance carried down each line.
 * A debit adds to what the partner owes us, a credit reduces it; the sign is
 * kept as it is rather than flipped, so a supplier statement reads like the
 * ledger it came from.
 */
export function statementFrom(lines: StatementLine[], opening = 0): Statement {
  const ordered = [...lines].sort((a, b) =>
    a.entryDate === b.entryDate
      ? String(a.entryNo ?? "").localeCompare(String(b.entryNo ?? ""))
      : a.entryDate.localeCompare(b.entryDate),
  );
  let balance = round2(opening);
  let totalDebit = 0;
  let totalCredit = 0;
  const withBalance = ordered.map((line) => {
    const debit = round2(Number(line.debit) || 0);
    const credit = round2(Number(line.credit) || 0);
    totalDebit = round2(totalDebit + debit);
    totalCredit = round2(totalCredit + credit);
    balance = round2(balance + debit - credit);
    return { ...line, debit, credit, balance };
  });
  return {
    opening: round2(opening),
    closing: balance,
    totalDebit,
    totalCredit,
    lines: withBalance,
  };
}

export type AgeingInvoice = {
  /** ISO date the invoice falls due; empty means due on receipt. */
  dueDate: string;
  /** What is still unpaid on it. */
  outstanding: number;
};

export type AgeingBuckets = {
  current: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  over90: number;
  total: number;
};

const DAY = 24 * 60 * 60 * 1000;

/**
 * What a partner owes, sorted by how far past its due date it is. A due date in
 * the future is current; anything already due falls into the bucket its age
 * lands in. An empty due date is treated as due on the day it was raised, so it
 * ages rather than sitting in "current" for ever.
 */
export function ageingOf(
  invoices: AgeingInvoice[],
  today: string,
  options: { fallbackDueDate?: (invoice: AgeingInvoice) => string } = {},
): AgeingBuckets {
  const asOf = Date.parse(today);
  const buckets: AgeingBuckets = {
    current: 0,
    days1to30: 0,
    days31to60: 0,
    days61to90: 0,
    over90: 0,
    total: 0,
  };
  for (const invoice of invoices) {
    const outstanding = round2(Number(invoice.outstanding) || 0);
    if (outstanding <= 0) continue;
    const due = Date.parse(
      invoice.dueDate || options.fallbackDueDate?.(invoice) || today,
    );
    const daysLate = Number.isFinite(due) ? Math.floor((asOf - due) / DAY) : 0;
    if (daysLate <= 0) buckets.current = round2(buckets.current + outstanding);
    else if (daysLate <= 30)
      buckets.days1to30 = round2(buckets.days1to30 + outstanding);
    else if (daysLate <= 60)
      buckets.days31to60 = round2(buckets.days31to60 + outstanding);
    else if (daysLate <= 90)
      buckets.days61to90 = round2(buckets.days61to90 + outstanding);
    else buckets.over90 = round2(buckets.over90 + outstanding);
    buckets.total = round2(buckets.total + outstanding);
  }
  return buckets;
}
