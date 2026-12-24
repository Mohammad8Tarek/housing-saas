import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/date-utils";
import { money } from "../shared";
import { headClass, totalClass } from "../statements/parts";
import { totalOf } from "./shared";

export type OpenLine = {
  id: number;
  date: string;
  text: string;
  reference: string;
  amount: number;
};

/** More rows than this are found by searching, not by scrolling. */
const SHOWN = 200;

/** One side: its unmatched lines, to pick from. */
export function OpenLines({
  ar,
  title,
  rows,
  loading,
  empty,
  picked,
  onPick,
  onRemove,
}: {
  ar: boolean;
  title: string;
  rows: OpenLine[];
  loading: boolean;
  empty: string;
  picked: Set<number>;
  onPick: (ids: Set<number>) => void;
  onRemove?: (row: OpenLine) => void;
}) {
  const [search, setSearch] = useState("");
  const found = useMemo(() => {
    const needle = search.trim().toLowerCase().replace(/,/g, "");
    return rows.filter((row) =>
      `${row.date} ${row.text} ${row.reference} ${row.amount.toFixed(2)}`
        .toLowerCase()
        .includes(needle),
    );
  }, [rows, search]);
  const shown = found.slice(0, SHOWN);
  const all = found.length > 0 && found.every((row) => picked.has(row.id));
  const toggle = (ids: number[], on: boolean) => {
    const next = new Set(picked);
    for (const id of ids)
      if (on) next.add(id);
      else next.delete(id);
    onPick(next);
  };

  return (
    <TableShell
      loading={loading}
      isEmpty={rows.length === 0}
      toolbar={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            {title} ({rows.length})
          </h2>
          <Input
            aria-label={`${ar ? "بحث في" : "Search"} ${title}`}
            placeholder={
              ar ? "البيان أو المبلغ أو التاريخ" : "Text, amount or date"
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 max-w-52"
          />
        </div>
      }
      empty={<EmptyState title={title} description={empty} />}
    >
      <table className="w-full text-[13px]">
        <thead className={headClass}>
          <tr>
            <th className="w-9 p-2">
              <Checkbox
                aria-label={ar ? "اختيار الكل" : "Select all"}
                checked={all}
                onCheckedChange={(on) =>
                  toggle(
                    found.map((row) => row.id),
                    on === true,
                  )
                }
              />
            </th>
            <th className="p-2 text-start">{ar ? "التاريخ" : "Date"}</th>
            <th className="p-2 text-start">{ar ? "البيان" : "Description"}</th>
            <th className="p-2 text-end">{ar ? "المبلغ" : "Amount"}</th>
            {onRemove && <th className="w-9" />}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {shown.map((row) => (
            <tr key={row.id} className="border-t border-border">
              <td className="p-2">
                <Checkbox
                  aria-label={`${row.text} ${money(row.amount)}`}
                  checked={picked.has(row.id)}
                  onCheckedChange={(on) => toggle([row.id], on === true)}
                />
              </td>
              <td className="whitespace-nowrap p-2">{formatDate(row.date)}</td>
              <td className="p-2">
                {row.text}
                {row.reference && (
                  <span className="block text-xs text-muted-foreground">
                    {row.reference}
                  </span>
                )}
              </td>
              <td className="p-2 text-end" dir="ltr">
                {money(row.amount)}
              </td>
              {onRemove && (
                <td className="p-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    aria-label={ar ? "حذف السطر" : "Remove line"}
                    onClick={() => onRemove(row)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </td>
              )}
            </tr>
          ))}
          {found.length > SHOWN && (
            <tr className="border-t border-border">
              <td className="p-2 text-xs text-muted-foreground" colSpan={5}>
                {ar
                  ? `ظاهر ${SHOWN} من ${found.length}. استخدم البحث للباقي.`
                  : `Showing ${SHOWN} of ${found.length}. Search for the rest.`}
              </td>
            </tr>
          )}
          <tr className={totalClass}>
            <td className="p-2" colSpan={3}>
              {ar ? "الإجمالي" : "Total"}
            </td>
            <td className="p-2 text-end" dir="ltr">
              {money(totalOf(found))}
            </td>
            {onRemove && <td />}
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}
