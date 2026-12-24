import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { accountName, apiSend, money, type Account } from "../shared";
import { selectClass } from "../statements/parts";

/** What is picked on each side, the gap between them, and the match button. */
export function MatchBar({
  ar,
  propertyId,
  account,
  accounts,
  bankIds,
  bookIds,
  gap,
  canPost,
  onDone,
}: {
  ar: boolean;
  propertyId: number;
  account: Account;
  accounts: Account[];
  bankIds: number[];
  bookIds: number[];
  /** bank less books */
  gap: number;
  canPost: boolean;
  onDone: () => void;
}) {
  const [differenceTo, setDifferenceTo] = useState("");
  // Only money the bank really moved is posted from here.
  const canCover = gap !== 0 && canPost && bankIds.length > 0;
  const match = useMutation({
    mutationFn: () =>
      apiSend<{ data: { entryNo: string | null } }>(
        `/api/accounting/bank/${account.id}/matches`,
        "POST",
        {
          bankLineIds: bankIds,
          bookLineIds: bookIds,
          ...(canCover &&
            differenceTo && {
              difference: { accountId: Number(differenceTo) },
            }),
        },
        propertyId,
      ),
    onSuccess: ({ data }) => {
      toast.success(
        data.entryNo
          ? ar
            ? `اتطابقت، والفرق اترحّل في القيد ${data.entryNo}`
            : `Matched, and the difference posted as ${data.entryNo}`
          : ar
            ? "اتطابقت"
            : "Matched",
      );
      setDifferenceTo("");
      onDone();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="sticky bottom-2 z-10 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="text-sm">
        {ar
          ? `مختار ${bankIds.length} من البنك و${bookIds.length} من الدفاتر. الفرق: `
          : `${bankIds.length} from the bank and ${bookIds.length} from the books. Difference: `}
        <span dir="ltr" className="font-semibold tabular-nums">
          {money(gap)}
        </span>
      </p>
      <div className="flex flex-wrap items-end gap-3">
        {canCover && (
          <div>
            <Label htmlFor="difference-to" className="text-xs">
              {ar ? "الفرق يتقيد على" : "Post the difference to"}
            </Label>
            <select
              id="difference-to"
              value={differenceTo}
              onChange={(e) => setDifferenceTo(e.target.value)}
              className={`${selectClass} w-64`}
            >
              <option value="">
                {ar ? "اختر حساباً" : "Choose an account"}
              </option>
              {accounts
                .filter(
                  (row) =>
                    row.isPostable && row.isActive && row.id !== account.id,
                )
                .map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.code} · {accountName(row, ar)}
                  </option>
                ))}
            </select>
          </div>
        )}
        <Button
          disabled={
            match.isPending || (gap !== 0 && !(canCover && differenceTo))
          }
          onClick={() => match.mutate()}
        >
          {gap !== 0
            ? ar
              ? "طابق ورحّل الفرق"
              : "Match and post the difference"
            : ar
              ? "طابق"
              : "Match"}
        </Button>
      </div>
    </div>
  );
}
