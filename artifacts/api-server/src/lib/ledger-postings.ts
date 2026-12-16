/**
 * The journal entries other modules hand to the ledger.
 *
 * Each module decides which accounts its event touches and on which side; the
 * ledger (`postToLedger`) only checks that the result balances and that every
 * account exists. Keeping the account choices here, as plain functions, means
 * the rules can be read - and tested - without a database:
 *
 *   payroll approved      Dr 5020 salaries       Cr 2030 accrued payroll
 *   restaurant check      Dr 1010 cash / 1030    Cr 4020 revenue, Cr 2020 VAT
 *   supplier invoice      Dr expense, Dr 1070    Cr 2010 supplier payables
 *   supplier payment      Dr 2010 payables       Cr 1010 cash / 1020 bank
 *   membership dues paid  Dr 1010 cash           Cr 4030 membership revenue
 *   sports enrolment paid Dr 1010 cash           Cr 4040 sports revenue
 */
import type { LedgerLine, LedgerRequest } from "./ledger.js";
import { money } from "../routes/procurement/shared.js";

type Money = string | number;

/**
 * An approved payroll run is a cost the hotel now owes its staff. The cost
 * belongs to the month the payroll is for, not to the day someone pressed
 * approve - otherwise a January run approved on 16 December lands in
 * December's books.
 */
export function payrollPosting(run: {
  id: number;
  period: string;
  totalGross: Money;
  totalNet: Money;
}): LedgerRequest {
  return {
    entryDate: `${run.period}-01`,
    descriptionAr: `رواتب ${run.period}`,
    descriptionEn: `Payroll ${run.period}`,
    sourceType: "payroll",
    sourceId: run.id,
    lines: [
      {
        accountCode: "5020",
        debit: run.totalGross,
        description: `Payroll ${run.period}`,
      },
      {
        accountCode: "2030",
        credit: run.totalGross,
        description: `Payroll ${run.period} accrued (net ${run.totalNet})`,
      },
    ],
  };
}

/**
 * A settled check is money the hotel has earned: cash or a card lands in cash,
 * a room charge or a member account becomes a guest receivable, and the
 * revenue and its VAT are recognised in the same entry.
 */
export function restaurantCheckPosting(
  row: {
    id: number;
    checkNumber?: string | null;
    total: Money;
    taxAmount?: Money | null;
    serviceCharge?: Money | null;
  },
  method: string,
): LedgerRequest {
  const debitCode =
    method === "room_charge"
      ? "1030"
      : method === "member_account"
        ? "1030"
        : "1010";
  // The check's total already holds the service charge and the tax
  // (restaurant-check.ts), so the food-and-beverage revenue is what is left
  // once both are taken out. Working in piastres keeps the three credits
  // summing to the debit exactly, even where the stored total was rounded
  // from unrounded parts.
  const piastres = (value: Money | null | undefined) =>
    Math.round(Number(value ?? 0) * 100);
  const totalP = piastres(row.total);
  const taxP = piastres(row.taxAmount);
  const serviceP = piastres(row.serviceCharge);
  const taxAmount = taxP / 100;
  const serviceCharge = serviceP / 100;
  const netRevenue = Math.max(0, totalP - taxP - serviceP) / 100;

  const lines: LedgerLine[] = [
    {
      accountCode: debitCode,
      debit: row.total,
      description: `Check ${row.checkNumber}`,
    },
    {
      accountCode: "4020",
      credit: netRevenue.toFixed(2),
      description: `Check ${row.checkNumber} revenue`,
    },
  ];
  if (taxAmount > 0) {
    lines.push({
      accountCode: "2020",
      credit: taxAmount.toFixed(2),
      description: `Check ${row.checkNumber} VAT`,
    });
  }
  if (serviceCharge > 0) {
    lines.push({
      accountCode: "4020",
      credit: serviceCharge.toFixed(2),
      description: `Check ${row.checkNumber} service charge`,
    });
  }

  return {
    descriptionAr: `فاتورة ${row.checkNumber ?? row.id}`,
    descriptionEn: `Restaurant check ${row.checkNumber ?? row.id}`,
    sourceType: "restaurant",
    sourceId: row.id,
    lines,
  };
}

/**
 * A recorded supplier invoice is a cost the hotel now owes: the goods or
 * services (net), the input VAT the supplier charged, and the payable (gross).
 */
export function supplierInvoicePosting(invoice: {
  id: number;
  invoiceNumber: string;
  entryDate: string;
  /** the account the purchase lands in; the route defaults it to 5010 */
  expenseAccountCode: string;
  subtotal: number;
  taxAmount: number;
  total: number;
}): LedgerRequest {
  const lines: LedgerLine[] = [
    {
      accountCode: invoice.expenseAccountCode,
      debit: money(invoice.subtotal),
      description: `Invoice ${invoice.invoiceNumber}`,
    },
    {
      accountCode: "2010",
      credit: money(invoice.total),
      description: `Invoice ${invoice.invoiceNumber} payable`,
    },
  ];
  if (invoice.taxAmount > 0) {
    lines.push({
      accountCode: "1070",
      debit: money(invoice.taxAmount),
      description: `Invoice ${invoice.invoiceNumber} input VAT`,
    });
  }
  return {
    entryDate: invoice.entryDate,
    descriptionAr: `فاتورة مورد ${invoice.invoiceNumber}`,
    descriptionEn: `Supplier invoice ${invoice.invoiceNumber}`,
    sourceType: "procurement",
    sourceId: invoice.id,
    lines,
  };
}

/**
 * Paying the supplier settles the payable: cash if it was paid from the
 * drawer, the bank otherwise.
 */
export function supplierPaymentPosting(payment: {
  invoiceId: number;
  invoiceNumber: string;
  entryDate: string;
  method: string;
  amount: number;
}): LedgerRequest {
  const creditCode = payment.method === "cash" ? "1010" : "1020";
  return {
    entryDate: payment.entryDate,
    descriptionAr: `سداد فاتورة ${payment.invoiceNumber}`,
    descriptionEn: `Payment on invoice ${payment.invoiceNumber}`,
    sourceType: "procurement",
    sourceId: payment.invoiceId,
    lines: [
      {
        accountCode: "2010",
        debit: money(payment.amount),
        description: `Payment on ${payment.invoiceNumber}`,
      },
      {
        accountCode: creditCode,
        credit: money(payment.amount),
        description: `Payment on ${payment.invoiceNumber}`,
      },
    ],
  };
}

/**
 * Money actually taken at the desk for a subscription is revenue the hotel has
 * earned. A subscription started on account (paidAmount 0) posts nothing,
 * because nothing was received: the answer is then null.
 */
export function membershipDuesPosting(
  subscription: {
    id: number;
    subscriptionNumber?: string | null;
    paidAmount: Money;
  },
  startDate: string,
): LedgerRequest | null {
  if (!(Number(subscription.paidAmount) > 0)) return null;
  const label = subscription.subscriptionNumber ?? subscription.id;
  return {
    entryDate: startDate,
    descriptionAr: `اشتراك عضوية ${label}`,
    descriptionEn: `Membership subscription ${label}`,
    sourceType: "membership",
    sourceId: subscription.id,
    lines: [
      {
        accountCode: "1010",
        debit: subscription.paidAmount,
        description: `Membership ${label}`,
      },
      {
        accountCode: "4030",
        credit: subscription.paidAmount,
        description: `Membership ${label}`,
      },
    ],
  };
}

/**
 * An enrolment paid at the desk is sports revenue the hotel has earned; one
 * enrolled on account posts nothing (null) until the money arrives.
 */
export function sportsEnrolmentPosting(
  enrolment: {
    id: number;
    paidAmount: Money;
    enrolledAt?: string | null;
  },
  today: string,
): LedgerRequest | null {
  if (!(Number(enrolment.paidAmount) > 0)) return null;
  return {
    entryDate: String(enrolment.enrolledAt ?? today),
    descriptionAr: `اشتراك نشاط رياضي #${enrolment.id}`,
    descriptionEn: `Sports enrolment #${enrolment.id}`,
    sourceType: "membership",
    sourceId: enrolment.id,
    lines: [
      {
        accountCode: "1010",
        debit: enrolment.paidAmount,
        description: `Sports enrolment #${enrolment.id}`,
      },
      {
        accountCode: "4040",
        credit: enrolment.paidAmount,
        description: `Sports enrolment #${enrolment.id}`,
      },
    ],
  };
}
