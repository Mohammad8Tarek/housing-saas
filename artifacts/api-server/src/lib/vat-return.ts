/**
 * The VAT return from the posted ledger, read through the tax model.
 *
 * Each tax row names the account it posts to and whether it is collected on
 * sales (output VAT) or paid on purchases (input VAT, recoverable). The return
 * sums those accounts and nets one against the other: positive is owed to the
 * tax authority, negative is reclaimable. Nothing here names an account, so a
 * property that maps its VAT somewhere else still gets a correct return.
 *
 * The general Egyptian VAT rate is 14% - Law 67/2016 Article 3 (13% for
 * FY2016/2017, 14% from FY2017/2018), restated by Law 149/2026.
 */

const round2 = (value: number) => Math.round(value * 100) / 100;

export type TaxDefinition = {
  code: string;
  nameAr: string;
  nameEn?: string;
  rate: string | number;
  scope: "sales" | "purchase" | string;
  accountCode: string;
};

export type TaxLine = {
  code: string;
  nameAr: string;
  nameEn: string;
  rate: number;
  scope: string;
  accountCode: string;
  amount: number;
};

/**
 * Output and input VAT from the posted lines, with the tax each figure came
 * from, so a return can be read back to the rate and the account behind it.
 */
export function vatReturnFrom(
  taxes: TaxDefinition[],
  rows: Array<{ code: string; debit: number; credit: number }>,
  period: string,
) {
  const lines: TaxLine[] = taxes.map((tax) => {
    const row = rows.find((r) => r.code === tax.accountCode);
    const debit = row?.debit ?? 0;
    const credit = row?.credit ?? 0;
    const amount =
      tax.scope === "purchase"
        ? round2(debit - credit)
        : round2(credit - debit);
    return {
      code: tax.code,
      nameAr: tax.nameAr,
      nameEn: tax.nameEn ?? "",
      rate: Number(tax.rate),
      scope: tax.scope,
      accountCode: tax.accountCode,
      amount,
    };
  });

  const outputVat = round2(
    lines
      .filter((l) => l.scope !== "purchase")
      .reduce((s, l) => s + l.amount, 0),
  );
  const inputVat = round2(
    lines
      .filter((l) => l.scope === "purchase")
      .reduce((s, l) => s + l.amount, 0),
  );
  const net = round2(outputVat - inputVat);

  return {
    period: period || "all",
    outputVat,
    inputVat,
    net,
    // positive net is owed to the tax authority, negative is reclaimable
    due: net > 0,
    taxes: lines,
  };
}
