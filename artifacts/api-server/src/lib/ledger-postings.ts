/**
 * The journal entries other modules hand to the ledger.
 *
 * Each module decides which accounts its event touches and on which side; the
 * ledger (`postToLedger`) only checks that the result balances and that every
 * account exists. Keeping the account choices here, as plain functions, means
 * the rules can be read - and tested - without a database:
 *
 *   payroll approved      Dr 5020 salaries       Cr 2030 accrued payroll
 *                         Dr 5100 employer NI    Cr 2060 income tax withheld
 *                                               Cr 2070/2071 insurance
 *   payroll paid          Dr 2030 accrued        Cr 1020 bank / 1010 cash (net)
 *   restaurant check      Dr 1010/1020 / 1030    Cr 4020 revenue, Cr 2020 VAT
 *   supplier invoice      Dr expense, Dr 1070    Cr 2010 supplier payables
 *   supplier payment      Dr 2010 payables       Cr 1010 cash / 1020 bank
 *   membership dues paid  Dr 1010/1020           Cr 4030 membership revenue
 *   sports enrolment paid Dr 1010/1020           Cr 4040 sports revenue
 *   folio charge          Dr 1030 guest due      Cr 4010 room revenue
 *   folio tax             Dr 1030 guest due      Cr 2020 VAT payable
 *   folio payment         Dr 1010/1020 cash      Cr 1030 guest due
 *   goods into the store  Dr 1040/1050 stock     Cr 2050 received, not invoiced
 *   that bill arriving    Dr 2050                Cr 2010 supplier payables
 *   stock issued          Dr 5010/5030/5050/5070 Cr 1040/1050 stock
 *   count difference      Dr 5090 / Cr 1040/1050 or the other way round
 *   anything voided       the same lines, swapped (reverseSource in ledger.ts)
 */
import type { LedgerLine, LedgerRequest } from "./ledger.js";
import { money } from "../routes/procurement/shared.js";

type Money = string | number;

/** Notes in the drawer are cash; a card, a transfer or a cheque is the bank. */
export function moneyAccount(method?: string | null): "1010" | "1020" {
  return !method || method === "cash" ? "1010" : "1020";
}

/**
 * An approved payroll run is a cost the hotel now owes its staff. The cost
 * belongs to the month the payroll is for, not to the day someone pressed
 * approve - otherwise a January run approved on 16 December lands in
 * December's books.
 */
export function payrollPosting(
  run: {
    id: number;
    period: string;
    totalGross: Money;
    totalNet: Money;
    /** Withheld from the people this month, owed onwards. */
    totalIncomeTax?: Money;
    totalEmployeeInsurance?: Money;
    /** The hotel's own share: a cost, never a deduction from anybody's pay. */
    totalEmployerInsurance?: Money;
  },
  /** One entry per employee, for the department split. */
  lines: Array<{
    department?: string | null;
    gross?: Money;
    employerInsurance?: Money;
  }> = [],
): LedgerRequest {
  const tax = Number(run.totalIncomeTax ?? 0);
  const employeeInsurance = Number(run.totalEmployeeInsurance ?? 0);
  const employerInsurance = Number(run.totalEmployerInsurance ?? 0);

  const base: LedgerRequest = {
    entryDate: `${run.period}-01`,
    descriptionAr: `رواتب ${run.period}`,
    descriptionEn: `Payroll ${run.period}`,
    sourceType: "payroll",
    sourceId: run.id,
    lines: [],
  };

  // A payroll with no tax and no insurance is the old, one-line payroll: the
  // hotel owes the people everything it recorded as gross.
  if (tax === 0 && employeeInsurance === 0 && employerInsurance === 0) {
    return {
      ...base,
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

  const ledgerLines: LedgerLine[] = [];

  // The salary cost, split by department when the run carries departments, so
  // a department report shows what its own people cost rather than a hotel-wide
  // number repeated on every line.
  const byDepartment = new Map<
    string,
    { gross: number; employerInsurance: number }
  >();
  for (const line of lines) {
    const key = (line.department ?? "").trim();
    const current = byDepartment.get(key) ?? {
      gross: 0,
      employerInsurance: 0,
    };
    current.gross += Number(line.gross ?? 0);
    current.employerInsurance += Number(line.employerInsurance ?? 0);
    byDepartment.set(key, current);
  }

  if (byDepartment.size > 0) {
    for (const [department, sums] of byDepartment) {
      if (sums.gross > 0) {
        ledgerLines.push({
          accountCode: "5020",
          debit: money(sums.gross),
          department: department || undefined,
          costCenter: department || undefined,
          description: `Payroll ${run.period}${department ? ` - ${department}` : ""}`,
        });
      }
      if (sums.employerInsurance > 0) {
        ledgerLines.push({
          accountCode: "5100",
          debit: money(sums.employerInsurance),
          department: department || undefined,
          costCenter: department || undefined,
          description: `Employer social insurance ${run.period}${department ? ` - ${department}` : ""}`,
        });
      }
    }
  } else {
    ledgerLines.push({
      accountCode: "5020",
      debit: run.totalGross,
      description: `Payroll ${run.period}`,
    });
    if (employerInsurance > 0) {
      ledgerLines.push({
        accountCode: "5100",
        debit: money(employerInsurance),
        description: `Employer social insurance ${run.period}`,
      });
    }
  }

  // What is owed onwards: the tax office and the insurance, each on its own
  // account so each can be paid and reconciled, and the rest on 2030. That is
  // the net, and whatever else was deducted (a loan, a penalty): paying the net
  // leaves it there, still owed to whoever it was deducted for.
  ledgerLines.push({
    accountCode: "2030",
    credit: money(Number(run.totalGross) - tax - employeeInsurance),
    description: `Payroll ${run.period} accrued (net ${run.totalNet})`,
  });
  if (tax > 0) {
    ledgerLines.push({
      accountCode: "2060",
      credit: money(tax),
      description: `Income tax withheld ${run.period}`,
    });
  }
  if (employeeInsurance > 0) {
    ledgerLines.push({
      accountCode: "2070",
      credit: money(employeeInsurance),
      description: `Social insurance withheld ${run.period}`,
    });
  }
  if (employerInsurance > 0) {
    ledgerLines.push({
      accountCode: "2071",
      credit: money(employerInsurance),
      description: `Employer social insurance ${run.period}`,
    });
  }

  return { ...base, lines: ledgerLines };
}

/**
 * Paying the run clears what the approval said the hotel owes. Only the net
 * leaves the hotel: whatever was withheld stays in 2030 as money still owed, to
 * the tax office, the insurance or whoever the deduction was made for.
 */
export function payrollPaymentPosting(
  run: { id: number; period: string; totalNet: Money },
  method: string,
  date: string,
): LedgerRequest | null {
  if (!(Number(run.totalNet) > 0)) return null;
  const text = `Payroll ${run.period} paid`;
  return {
    entryDate: date,
    descriptionAr: `صرف رواتب ${run.period}`,
    descriptionEn: text,
    sourceType: "payroll",
    sourceId: run.id,
    lines: [
      { accountCode: "2030", debit: run.totalNet, description: text },
      {
        accountCode: moneyAccount(method),
        credit: run.totalNet,
        description: text,
      },
    ],
  };
}

/**
 * A settled check is money the hotel has earned: cash lands in the drawer, a
 * card in the bank, a room charge or a member account becomes a guest
 * receivable, and the revenue and its VAT are recognised in the same entry. A
 * complimentary check collects nothing and earns nothing, so it has no entry.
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
): LedgerRequest | null {
  if (method === "complimentary") return null;
  const debitCode =
    method === "room_charge" || method === "member_account"
      ? "1030"
      : moneyAccount(method);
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
 * Where the net of an invoice against an order goes. Goods that went into the
 * store are already an asset, owed for on 2050 since the day they arrived, so
 * their share clears that account instead of becoming a cost a second time.
 * The rest is a cost: on the account chosen for the bill, or over the accounts
 * the order's own lines name, each in proportion to what it is worth.
 */
export function splitInvoiceNet(input: {
  subtotal: number;
  /** value received on the order and not invoiced yet, this bill included */
  uninvoiced: number;
  /** the part of that which is sitting on 2050 */
  stockUninvoiced: number;
  /** the order's lines that did not go into the store */
  lines: Array<{ account: string; value: number }>;
  chosenAccount?: string;
}): Array<{ accountCode: string; amount: number }> {
  const round = (value: number) => Math.round(value * 100) / 100;
  const parts: Array<{ accountCode: string; amount: number }> = [];
  const stockShare =
    input.stockUninvoiced > 0 && input.uninvoiced > 0
      ? round(
          Math.min(
            input.subtotal,
            input.stockUninvoiced,
            (input.subtotal * input.stockUninvoiced) / input.uninvoiced,
          ),
        )
      : 0;
  if (stockShare > 0)
    parts.push({ accountCode: GOODS_RECEIVED_ACCOUNT, amount: stockShare });

  const rest = round(input.subtotal - stockShare);
  if (rest <= 0) return parts;

  const byAccount = new Map<string, number>();
  for (const line of input.lines) {
    if (line.value <= 0) continue;
    const account = input.chosenAccount || line.account || "5010";
    byAccount.set(account, (byAccount.get(account) ?? 0) + line.value);
  }
  if (byAccount.size === 0) byAccount.set(input.chosenAccount || "5010", 1);
  const weight = [...byAccount.values()].reduce((sum, value) => sum + value, 0);
  let left = rest;
  [...byAccount].forEach(([accountCode, value], index) => {
    const amount =
      index === byAccount.size - 1 ? left : round((rest * value) / weight);
    left = round(left - amount);
    if (amount > 0) parts.push({ accountCode, amount });
  });
  return parts;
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
  currency?: string | null;
  /** the cost centre name and department the purchase belongs to */
  costCenter?: string;
  department?: string;
  /** the supplier we owe, so the statement and ageing can find these lines */
  supplierId?: number | null;
  /**
   * How the net splits across expense accounts, when the order's lines named
   * their own. Empty means the whole net goes to expenseAccountCode.
   */
  allocations?: Array<{ accountCode: string; amount: number }>;
}): LedgerRequest {
  const partner = {
    partnerType: invoice.supplierId ? "supplier" : "",
    partnerId: invoice.supplierId ?? undefined,
  };
  const debitLines: LedgerLine[] =
    invoice.allocations && invoice.allocations.length > 0
      ? invoice.allocations.map((allocation) => ({
          accountCode: allocation.accountCode,
          debit: money(allocation.amount),
          costCenter: invoice.costCenter,
          department: invoice.department,
          ...partner,
          description: `Invoice ${invoice.invoiceNumber}`,
        }))
      : [
          {
            accountCode: invoice.expenseAccountCode,
            debit: money(invoice.subtotal),
            costCenter: invoice.costCenter,
            department: invoice.department,
            ...partner,
            description: `Invoice ${invoice.invoiceNumber}`,
          },
        ];
  const lines: LedgerLine[] = [
    ...debitLines,
    {
      accountCode: "2010",
      credit: money(invoice.total),
      costCenter: invoice.costCenter,
      department: invoice.department,
      ...partner,
      description: `Invoice ${invoice.invoiceNumber} payable`,
    },
  ];
  if (invoice.taxAmount > 0) {
    lines.push({
      accountCode: "1070",
      debit: money(invoice.taxAmount),
      costCenter: invoice.costCenter,
      department: invoice.department,
      ...partner,
      description: `Invoice ${invoice.invoiceNumber} input VAT`,
    });
  }
  return {
    entryDate: invoice.entryDate,
    currency: invoice.currency,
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
  currency?: string | null;
  costCenter?: string;
  department?: string;
  /** the supplier being paid, so the statement shows the settlement */
  supplierId?: number | null;
}): LedgerRequest {
  const creditCode = moneyAccount(payment.method);
  const partner = {
    partnerType: payment.supplierId ? "supplier" : "",
    partnerId: payment.supplierId ?? undefined,
  };
  return {
    entryDate: payment.entryDate,
    currency: payment.currency,
    descriptionAr: `سداد فاتورة ${payment.invoiceNumber}`,
    descriptionEn: `Payment on invoice ${payment.invoiceNumber}`,
    sourceType: "procurement",
    sourceId: payment.invoiceId,
    lines: [
      {
        accountCode: "2010",
        debit: money(payment.amount),
        costCenter: payment.costCenter,
        department: payment.department,
        ...partner,
        description: `Payment on ${payment.invoiceNumber}`,
      },
      {
        accountCode: creditCode,
        credit: money(payment.amount),
        costCenter: payment.costCenter,
        department: payment.department,
        ...partner,
        description: `Payment on ${payment.invoiceNumber}`,
      },
    ],
  };
}

/**
 * Money taken at the desk, or handed back when the amount is negative, against
 * the revenue it belongs to. Nothing taken means nothing to post (null).
 */
function collectionPosting(input: {
  sourceType: "membership" | "sports";
  sourceId: number;
  revenueCode: string;
  amount: Money;
  method?: string | null;
  date: string;
  textAr: string;
  textEn: string;
}): LedgerRequest | null {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount === 0) return null;
  const cash = moneyAccount(input.method);
  const value = Math.abs(amount);
  const [debit, credit] =
    amount > 0 ? [cash, input.revenueCode] : [input.revenueCode, cash];
  return {
    entryDate: input.date,
    descriptionAr: amount > 0 ? input.textAr : `رد مبلغ: ${input.textAr}`,
    descriptionEn: amount > 0 ? input.textEn : `Refund: ${input.textEn}`,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    lines: [
      { accountCode: debit, debit: value, description: input.textEn },
      { accountCode: credit, credit: value, description: input.textEn },
    ],
  };
}

/**
 * Money taken for a subscription. A subscription started on account posts
 * nothing until the money arrives; each later collection posts what arrived
 * that day, and lowering the amount collected posts the refund.
 */
export function membershipDuesPosting(
  subscription: {
    id: number;
    subscriptionNumber?: string | null;
    paidAmount: Money;
  },
  date: string,
  method?: string | null,
): LedgerRequest | null {
  const label = subscription.subscriptionNumber ?? subscription.id;
  return collectionPosting({
    sourceType: "membership",
    sourceId: subscription.id,
    revenueCode: "4030",
    amount: subscription.paidAmount,
    method,
    date,
    textAr: `اشتراك عضوية ${label}`,
    textEn: `Membership subscription ${label}`,
  });
}

/**
 * Money taken for a sports enrolment, on the same terms. It is its own module's
 * money, not a club membership: the journal has to say so, or the club's
 * revenue looks like it earned it.
 */
export function sportsEnrolmentPosting(
  enrolment: { id: number; paidAmount: Money; enrolledAt?: string | null },
  today: string,
  method?: string | null,
): LedgerRequest | null {
  return collectionPosting({
    sourceType: "sports",
    sourceId: enrolment.id,
    revenueCode: "4040",
    amount: enrolment.paidAmount,
    method,
    date: String(enrolment.enrolledAt ?? today),
    textAr: `اشتراك نشاط رياضي #${enrolment.id}`,
    textEn: `Sports enrolment #${enrolment.id}`,
  });
}

/**
 * The front desk is where most of a hotel's money actually moves, and until now
 * it moved outside the books: a folio took payments and charges and the ledger
 * never heard about it. A folio is a running account with one guest, so every
 * line on it has a double entry:
 *
 *   a charge or a rate night puts the guest in debt to the house
 *       Dr 1030 guest receivables   Cr 4010 room revenue
 *   the tax on that night is the tax authority's, not the hotel's
 *       Dr 1030 guest receivables   Cr 2020 VAT payable
 *   a payment clears the debt into the drawer or the bank
 *       Dr 1010 cash / 1020 bank    Cr 1030 guest receivables
 *
 * Postings are stored signed - charges positive, payments negative - so the
 * sign decides which side of the entry the guest account lands on. A negative
 * adjustment (a discount) simply reverses the pair.
 *
 * Returns null when there is nothing to post: a zero amount, or a posting with
 * no money in it at all. The caller treats null as "no entry" and carries on.
 */
export function folioPostingEntry(posting: {
  id: number;
  folioId: number;
  businessDate: string;
  kind: string;
  source?: string | null;
  amount: Money;
  method?: string | null;
  description?: string | null;
  code?: string | null;
  currency?: string | null;
  /** the room's cost centre and department, when the posting carries them */
  costCenter?: string | null;
  department?: string | null;
}): LedgerRequest | null {
  const amount = Number(posting.amount);
  if (!Number.isFinite(amount) || amount === 0) return null;
  // A restaurant check charged to the room already put the guest in debt in its
  // own entry, revenue and tax apart; the folio line only shows it on the bill.
  if (posting.source === "restaurant") return null;

  const label = posting.description?.trim()
    ? posting.description.trim()
    : `Folio ${posting.folioId} #${posting.id}`;
  const value = Math.abs(amount);

  let debitCode: string;
  let creditCode: string;

  if (posting.kind === "payment") {
    // money arriving: the drawer or the bank gains, the guest owes less
    const cashCode = moneyAccount(posting.method);
    const moneyIn = amount < 0;
    debitCode = moneyIn ? cashCode : "1030";
    creditCode = moneyIn ? "1030" : cashCode;
  } else {
    const revenueCode = folioRevenueCode(posting.source, posting.code);
    const guestOwes = amount > 0;
    debitCode = guestOwes ? "1030" : revenueCode;
    creditCode = guestOwes ? revenueCode : "1030";
  }

  return {
    entryDate: posting.businessDate,
    currency: posting.currency,
    // The folio number leads the description and the line's own number follows,
    // so the journal can open the folio a line belongs to while the source id
    // stays the line - which is what keeps a retry from posting twice.
    descriptionAr: `حساب نزيل ${posting.folioId} #${posting.id}: ${label}`,
    descriptionEn: `Guest folio ${posting.folioId} #${posting.id}: ${label}`,
    sourceType: "front_office",
    sourceId: posting.id,
    lines: [
      {
        accountCode: debitCode,
        debit: value,
        description: label,
        costCenter: posting.costCenter ?? undefined,
        department: posting.department ?? undefined,
      },
      {
        accountCode: creditCode,
        credit: value,
        description: label,
        costCenter: posting.costCenter ?? undefined,
        department: posting.department ?? undefined,
      },
    ],
  };
}

/**
 * Which revenue account a folio line belongs to. The nightly rate is room
 * revenue, the tax line is a liability, and anything a receptionist typed by
 * hand is other revenue rather than pretending to be a room night. A discount
 * coded ROOM is taken off the room night it was given on.
 */
function folioRevenueCode(
  source?: string | null,
  code?: string | null,
): string {
  if (source === "tax") return "2020";
  if (source === "rate") return "4010";
  if (source === "adjustment" && code === "ROOM") return "4010";
  return "4050";
}

/**
 * Which expense account a purchase lands in when no store item says so.
 *
 * The department decides, and the cost centre stands in when there is no
 * department. A plumbing order that lands on "تكلفة الأغذية والمشروبات" skews
 * the cost report for both the kitchen and the maintenance team, so an
 * unrecognised department gets administrative expense, never food and beverage.
 */
const DEPARTMENT_EXPENSE_ACCOUNT: Array<[RegExp, string]> = [
  [
    /أغذية|اغذية|مشروبات|مطبخ|مطعم|food|beverage|f&b|\bfb\b|kitchen|restaurant/i,
    "5010",
  ],
  [/تدبير|نظافة|مغسلة|غسيل|housekeep|clean|laundry|linen/i, "5030"],
  [/كهرباء|مياه|مرافق|utilit|electric|water/i, "5040"],
  [/صيانة|هندسة|اصلاح|إصلاح|maintenance|engineering|repair/i, "5050"],
  [/إيجار|ايجار|rent|lease/i, "5060"],
  [/تسويق|بيع|marketing|sales/i, "5080"],
];

export function defaultExpenseAccount(
  ...texts: (string | null | undefined)[]
): string {
  const haystack = texts
    .filter((t) => !!t && String(t).trim() !== "")
    .join(" ");
  for (const [pattern, code] of DEPARTMENT_EXPENSE_ACCOUNT) {
    if (pattern.test(haystack)) return code;
  }
  return "5070";
}

/** Goods that arrived and whose supplier invoice has not been recorded yet. */
export const GOODS_RECEIVED_ACCOUNT = "2050";
export const OPENING_BALANCE_ACCOUNT = "3030";
const COUNT_DIFFERENCE_ACCOUNT = "5090";

/** Where a store category sits as an asset, and as a cost once it is used. */
const STOCK_COST_ACCOUNT: Record<string, string> = {
  fnb: "5010",
  amenities: "5030",
  cleaning: "5030",
  linen: "5030",
  engineering_spares: "5050",
};

export function stockAccounts(category: string): {
  stock: "1040" | "1050";
  cost: string;
} {
  return {
    stock: category === "fnb" ? "1040" : "1050",
    cost: STOCK_COST_ACCOUNT[category] ?? "5070",
  };
}

/**
 * A stock movement in money. Goods coming in are owed for until their invoice
 * arrives; goods issued become the cost of the department that took them; what
 * a count finds or misses is a difference of its own. A transfer between two
 * stores changes nothing the hotel owns, so it has no entry.
 */
export function stockMovePosting(move: {
  id: number;
  moveNumber: string | null;
  kind: string;
  /** signed: positive into the store */
  quantity: Money;
  value: Money;
  category: string;
  itemName: string;
  entryDate: string;
  currency?: string | null;
  costCenter?: string;
  department?: string;
}): LedgerRequest | null {
  const value = Math.abs(Number(move.value));
  if (!value) return null;
  const { stock, cost } = stockAccounts(move.category);
  const against: Record<string, string> = {
    receipt: GOODS_RECEIVED_ACCOUNT,
    issue: cost,
    return: cost,
    adjustment: COUNT_DIFFERENCE_ACCOUNT,
  };
  const other = against[move.kind];
  if (!other) return null;

  const [debit, credit] =
    Number(move.quantity) > 0 ? [stock, other] : [other, stock];
  const [textAr, textEn] = {
    receipt: ["استلام مخزن", "Stock received"],
    issue: ["صرف مخزن", "Stock issued"],
    return: ["مرتجع للمخزن", "Stock returned"],
    adjustment: ["تسوية جرد", "Stock count"],
  }[move.kind] as [string, string];
  const number = move.moveNumber ?? `#${move.id}`;
  const line = {
    costCenter: move.costCenter,
    department: move.department,
    description: `${number} ${move.itemName}`,
  };
  return {
    entryDate: move.entryDate,
    currency: move.currency,
    descriptionAr: `${textAr} ${number}: ${move.itemName}`,
    descriptionEn: `${textEn} ${number}: ${move.itemName}`,
    sourceType: "inventory",
    sourceId: move.id,
    lines: [
      { ...line, accountCode: debit, debit: money(value) },
      { ...line, accountCode: credit, credit: money(value) },
    ],
  };
}
