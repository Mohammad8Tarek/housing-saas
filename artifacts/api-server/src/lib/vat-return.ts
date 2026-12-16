/**
 * The VAT return from the posted ledger: output VAT collected on sales (the
 * credit balance of 2020 VAT payable) against input VAT paid on purchases (the
 * debit balance of 1070 input VAT recoverable). A positive net is owed to the
 * tax authority, a negative one is reclaimable.
 */

export const OUTPUT_VAT_ACCOUNT = "2020";
export const INPUT_VAT_ACCOUNT = "1070";

const round2 = (value: number) => Math.round(value * 100) / 100;

export function vatReturnFrom(
  rows: Array<{ code: string; debit: number; credit: number }>,
  period: string,
) {
  const output = rows.find((row) => row.code === OUTPUT_VAT_ACCOUNT);
  const input = rows.find((row) => row.code === INPUT_VAT_ACCOUNT);
  const outputVat = round2((output?.credit ?? 0) - (output?.debit ?? 0));
  const inputVat = round2((input?.debit ?? 0) - (input?.credit ?? 0));
  const net = round2(outputVat - inputVat);

  return {
    period: period || "all",
    outputVat,
    inputVat,
    net,
    // positive net is owed to the tax authority, negative is reclaimable
    due: net > 0,
  };
}
