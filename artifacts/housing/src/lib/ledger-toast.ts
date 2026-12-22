import { toast } from "sonner";

export type LedgerOutcome = {
  posted: boolean;
  reason?: string;
  reasonAr?: string;
} | null;

/**
 * The record saved either way, but if the ledger refused the posting the person
 * has to know: money that never reached the books is worse than a failure.
 */
export function warnIfNotPosted(
  response: { ledger?: LedgerOutcome } | null | undefined,
  ar: boolean,
): void {
  const ledger = response?.ledger;
  if (!ledger || ledger.posted) return;
  toast.warning(
    ar
      ? `لم يُسجَّل القيد: ${ledger.reasonAr || ledger.reason}`
      : `Not posted to the ledger: ${ledger.reason}`,
  );
}
