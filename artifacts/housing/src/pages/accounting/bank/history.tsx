import { useMutation } from "@tanstack/react-query";
import { Printer, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/date-utils";
import { usePrintDocument } from "@/lib/use-print-document";
import { apiSend, money, type Account } from "../shared";
import { headClass } from "../statements/parts";
import {
  bookText,
  reconciliationReport,
  totalOf,
  type BankMatch,
  type Reconciliation,
} from "./shared";

function useUndo(ar: boolean, propertyId: number, done: string) {
  return useMutation({
    mutationFn: (path: string) =>
      apiSend(`/api/accounting/bank/${path}`, "DELETE", {}, propertyId),
    onSuccess: () => toast.success(done),
    onError: (err: Error) => toast.error(err.message),
  });
}

export function Reconciliations({
  ar,
  propertyId,
  account,
  rows,
  canUndo,
}: {
  ar: boolean;
  propertyId: number;
  account: Account;
  rows: Reconciliation[];
  canUndo: boolean;
}) {
  const print = usePrintDocument();
  const undo = useUndo(
    ar,
    propertyId,
    ar ? "المطابقة اتلغت" : "The reconciliation is undone",
  );
  if (rows.length === 0) return null;
  return (
    <section className="overflow-x-auto rounded-xl border border-border bg-card">
      <h2 className="p-4 text-sm font-semibold">
        {ar ? "كشوف اتطابقت" : "Reconciled statements"}
      </h2>
      <table className="w-full text-[13px]">
        <thead className={headClass}>
          <tr>
            <th className="p-3 text-start">
              {ar ? "تاريخ الكشف" : "Statement date"}
            </th>
            <th className="p-3 text-end">{ar ? "رصيد البنك" : "Bank"}</th>
            <th className="p-3 text-end">{ar ? "رصيد الدفاتر" : "Books"}</th>
            <th className="p-3 text-end">{ar ? "بنود معلقة" : "Open items"}</th>
            <th className="p-3 text-start">{ar ? "بواسطة" : "By"}</th>
            <th />
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row, index) => (
            <tr key={row.id} className="border-t border-border">
              <td className="p-3">{formatDate(row.statementDate)}</td>
              <td className="p-3 text-end">{money(row.statementBalance)}</td>
              <td className="p-3 text-end">{money(row.bookBalance)}</td>
              <td className="p-3 text-end">
                {row.openItems.books.length + row.openItems.bank.length}
              </td>
              <td className="p-3">{row.createdBy}</td>
              <td className="p-2 text-end">
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1.5"
                  onClick={() =>
                    print((lang) => reconciliationReport(account, row, lang))
                  }
                >
                  <Printer className="h-4 w-4" />
                  {ar ? "طباعة" : "Print"}
                </Button>
                {canUndo && index === 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5"
                    disabled={undo.isPending}
                    onClick={() => undo.mutate(`reconciliations/${row.id}`)}
                  >
                    <Undo2 className="h-4 w-4" />
                    {ar ? "إلغاء" : "Undo"}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function RecentMatches({
  ar,
  propertyId,
  rows,
  reconciledTo,
  canUndo,
}: {
  ar: boolean;
  propertyId: number;
  rows: BankMatch[];
  reconciledTo: string;
  canUndo: boolean;
}) {
  const undo = useUndo(
    ar,
    propertyId,
    ar ? "اتفكت المطابقة" : "The lines are open again",
  );
  if (rows.length === 0) return null;
  const side = (lines: Array<{ id: number; date: string; text: string }>) =>
    lines.length === 0
      ? "—"
      : lines.slice(0, 3).map((line) => (
          <span key={line.id} className="block">
            {formatDate(line.date)} · {line.text}
          </span>
        ));
  const more = (count: number) =>
    count > 3 && (
      <span className="text-xs text-muted-foreground">
        {ar ? `و${count - 3} غيرهم` : `and ${count - 3} more`}
      </span>
    );
  return (
    <section className="overflow-x-auto rounded-xl border border-border bg-card">
      <h2 className="p-4 text-sm font-semibold">
        {ar ? "آخر المطابقات" : "Latest matches"}
      </h2>
      <table className="w-full text-[13px]">
        <thead className={headClass}>
          <tr>
            <th className="p-3 text-start">{ar ? "البنك" : "Bank"}</th>
            <th className="p-3 text-start">{ar ? "الدفاتر" : "Books"}</th>
            <th className="p-3 text-end">{ar ? "المبلغ" : "Amount"}</th>
            <th />
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border align-top">
              <td className="p-3">
                {side(
                  row.bank.map((line) => ({
                    ...line,
                    text: line.description || line.reference,
                  })),
                )}
                {more(row.bank.length)}
              </td>
              <td className="p-3">
                {side(
                  row.books.map((line) => ({
                    ...line,
                    text: `${line.entryNo} · ${bookText(line, ar)}`,
                  })),
                )}
                {more(row.books.length)}
              </td>
              <td className="p-3 text-end" dir="ltr">
                {money(totalOf(row.books))}
              </td>
              <td className="p-2 text-end">
                {canUndo && row.settledOn > reconciledTo && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5"
                    disabled={undo.isPending}
                    onClick={() => undo.mutate(`matches/${row.id}`)}
                  >
                    <Undo2 className="h-4 w-4" />
                    {ar ? "فك المطابقة" : "Undo"}
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
