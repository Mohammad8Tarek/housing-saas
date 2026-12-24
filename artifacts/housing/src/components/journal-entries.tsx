/**
 * The journal entries one record produced, as a card.
 *
 * A bill, a payroll run and any later record page all need the same thing:
 * what actually reached the books, with accounts and sides. An empty list is
 * never an empty box - it says the posting was refused and the record itself is
 * still saved, because that is the difference between a bug and a closed month.
 */
import { StatusChip } from "@/components/ui/status-chip";
import { formatDate } from "@/lib/date-utils";

export type JournalLine = {
  accountCode: string;
  accountNameAr: string;
  accountNameEn?: string | null;
  costCenter: string;
  description: string;
  debit: string;
  credit: string;
};

export type JournalEntry = {
  id: number;
  entryNo: string;
  entryDate: string;
  period: string;
  descriptionAr: string;
  descriptionEn: string;
  status: string;
  totalDebit: string;
  totalCredit: string;
  currency?: string;
  exchangeRate?: string | null;
  lines: JournalLine[];
};

/** The account of a line, in the language of the screen. */
export const lineAccountName = (
  line: Pick<JournalLine, "accountNameAr" | "accountNameEn">,
  ar: boolean,
): string =>
  (ar ? line.accountNameAr : line.accountNameEn) || line.accountNameAr;

/**
 * What a line says. Lines the system writes are worded in English only, so an
 * Arabic reader gets the entry's own Arabic wording instead.
 */
export const systemLineText = (
  line: Pick<JournalLine, "description">,
  entry: { descriptionAr: string },
  ar: boolean,
): string =>
  ar && !/[\u0600-\u06FF]/.test(line.description)
    ? entry.descriptionAr
    : line.description;

function money(value: unknown): string {
  const n = Number(value ?? 0);
  const formatted = new Intl.NumberFormat("en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
  return `${formatted} EGP`;
}

const statusLabel = (status: string, ar: boolean) =>
  status === "posted"
    ? ar
      ? "مُرحَّل"
      : "Posted"
    : status === "reversed"
      ? ar
        ? "معكوس"
        : "Reversed"
      : ar
        ? "مسودة"
        : "Draft";

export function JournalEntriesCard({
  entries,
  ar,
  emptyAr,
  emptyEn,
}: {
  entries: JournalEntry[];
  ar: boolean;
  emptyAr: string;
  emptyEn: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border p-3">
        <h2 className="text-[14px] font-semibold">
          {ar ? "قيود الدفتر" : "Journal entries"}
        </h2>
        <span className="text-xs text-muted-foreground">
          {entries.length}{" "}
          {ar ? "قيد" : entries.length === 1 ? "entry" : "entries"}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="p-4 text-[12.5px] text-muted-foreground">
          {ar ? emptyAr : emptyEn}
        </p>
      ) : (
        <div className="divide-y divide-border">
          {entries.map((entry) => (
            <div key={entry.id} className="p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="font-mono">{entry.entryNo}</span>
                <span className="text-muted-foreground">
                  {formatDate(entry.entryDate)}
                </span>
                <StatusChip
                  status={entry.status}
                  label={statusLabel(entry.status, ar)}
                />
                {entry.exchangeRate && (
                  <span className="text-muted-foreground">
                    {entry.currency} {ar ? "بسعر" : "at"}{" "}
                    {Number(entry.exchangeRate)}
                  </span>
                )}
                <span className="ms-auto tabular-nums text-muted-foreground">
                  {ar ? "مدين" : "Dr"} {money(entry.totalDebit)}{" "}
                  {ar ? "دائن" : "Cr"} {money(entry.totalCredit)}
                </span>
              </div>
              <table className="w-full text-[12.5px]">
                <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="p-2 text-start w-24">
                      {ar ? "الحساب" : "Account"}
                    </th>
                    <th className="p-2 text-start">{ar ? "البيان" : "Line"}</th>
                    <th className="p-2 text-end w-28">
                      {ar ? "مدين" : "Debit"}
                    </th>
                    <th className="p-2 text-end w-28">
                      {ar ? "دائن" : "Credit"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entry.lines.map((line, index) => (
                    <tr key={index} className="border-t border-border/50">
                      <td className="p-2 font-mono text-xs">
                        {line.accountCode}
                      </td>
                      <td className="p-2">
                        {lineAccountName(line, ar)}
                        <div className="text-xs text-muted-foreground">
                          {systemLineText(line, entry, ar)}
                        </div>
                      </td>
                      <td className="p-2 text-end tabular-nums">
                        {Number(line.debit) > 0 ? money(line.debit) : "—"}
                      </td>
                      <td className="p-2 text-end tabular-nums">
                        {Number(line.credit) > 0 ? money(line.credit) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
