import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TableShell } from "@/components/ui/data-table";
import { accountName, apiGet, money } from "../shared";
import {
  DateField,
  FilterBar,
  LoadError,
  cairoToday,
  headClass,
  totalClass,
  type TabProps,
} from "./parts";

type Row = {
  accountId: number;
  code: string;
  nameAr: string;
  nameEn: string;
  balance: number;
};
type Sheet = {
  assets: Row[];
  liabilities: Row[];
  equity: Row[];
  earnings: number;
  totals: {
    assets: number;
    liabilities: number;
    equity: number;
    balanced: boolean;
  };
};

export function BalanceSheet({ ar, propertyId }: TabProps) {
  const [date, setDate] = useState(cairoToday);
  const sheet = useQuery({
    queryKey: ["accounting", "balance-sheet", propertyId, date],
    queryFn: () =>
      apiGet<{ data: Sheet }>(
        `/api/accounting/balance-sheet?date=${date}`,
        propertyId,
      ),
    enabled: Boolean(propertyId && date),
    retry: false,
  });
  const data = sheet.data?.data;

  const section = (title: string, rows: Row[], total: number, extra?: Row) => (
    <TableShell loading={sheet.isLoading} isEmpty={false}>
      <table className="w-full text-[13px]">
        <thead className={headClass}>
          <tr>
            <th className="p-3 text-start" colSpan={2}>
              {title}
            </th>
            <th className="w-36 p-3 text-end">{ar ? "الرصيد" : "Balance"}</th>
          </tr>
        </thead>
        <tbody>
          {[...rows, ...(extra ? [extra] : [])].map((row) => (
            <tr key={row.accountId} className="border-t border-border">
              <td className="w-20 p-3 font-mono text-[12px]">{row.code}</td>
              <td className="p-3">{accountName(row, ar)}</td>
              <td className="p-3 text-end tabular-nums">
                {money(row.balance)}
              </td>
            </tr>
          ))}
          <tr className={totalClass}>
            <td className="p-3" colSpan={2}>
              {ar ? "الإجمالي" : "Total"}
            </td>
            <td className="p-3 text-end tabular-nums">{money(total)}</td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );

  return (
    <div className="space-y-4">
      <FilterBar>
        <DateField
          id="sheet-date"
          label={ar ? "في تاريخ" : "As of"}
          value={date}
          onChange={setDate}
        />
        {data && (
          <p
            className={`pb-2 text-sm ${data.totals.balanced ? "text-status-approved-text" : "text-status-rejected-text"}`}
          >
            {data.totals.balanced
              ? ar
                ? "الأصول تساوي الالتزامات وحقوق الملكية."
                : "Assets equal liabilities plus equity."
              : ar
                ? "الطرفان غير متساويين، راجع القيود."
                : "The two sides differ; check the entries."}
          </p>
        )}
      </FilterBar>
      {sheet.isError ? (
        <LoadError error={sheet.error} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {section(
            ar ? "الأصول" : "Assets",
            data?.assets ?? [],
            data?.totals.assets ?? 0,
          )}
          <div className="space-y-4">
            {section(
              ar ? "الالتزامات" : "Liabilities",
              data?.liabilities ?? [],
              data?.totals.liabilities ?? 0,
            )}
            {section(
              ar ? "حقوق الملكية" : "Equity",
              data?.equity ?? [],
              data?.totals.equity ?? 0,
              {
                accountId: 0,
                code: "",
                nameAr: "ربح أو خسارة لم تُقفل بعد",
                nameEn: "Profit or loss not closed yet",
                balance: data?.earnings ?? 0,
              },
            )}
          </div>
        </div>
      )}
    </div>
  );
}
