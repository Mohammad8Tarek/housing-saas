import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import { getApiBaseUrl } from "@/lib/api-origin";
import { SOURCE_TYPES, accountName, apiGet, money } from "../shared";
import {
  DateField,
  FilterBar,
  LoadError,
  cairoToday,
  headClass,
  selectClass,
  totalClass,
  useAccounts,
  type TabProps,
} from "./parts";

type Statement = {
  opening: number;
  closing: number;
  totals: { debit: number; credit: number };
  lines: Array<{
    id: number;
    entryNo: string;
    entryDate: string;
    sourceType: string;
    descriptionAr: string;
    descriptionEn: string;
    lineDescription: string;
    debit: number;
    credit: number;
    balance: number;
  }>;
};

/** The trial balance links here with the account and the month it showed. */
function askedFor() {
  const query = new URLSearchParams(window.location.search);
  const month = query.get("period");
  const today = cairoToday();
  if (!month || !/^\d{4}-\d{2}$/.test(month))
    return {
      account: query.get("account") ?? "",
      from: `${today.slice(0, 4)}-01-01`,
      to: today,
    };
  const [year, number] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return {
    account: query.get("account") ?? "",
    from: `${month}-01`,
    to: `${month}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function AccountStatement({ ar, propertyId }: TabProps) {
  const { can } = usePermission();
  const [asked] = useState(askedFor);
  const [accountId, setAccountId] = useState(asked.account);
  const [from, setFrom] = useState(asked.from);
  const [to, setTo] = useState(asked.to);
  const accounts = useAccounts(propertyId).data?.data ?? [];
  const path = `/api/accounting/accounts/${accountId}/statement?from=${from}&to=${to}`;

  const statement = useQuery({
    queryKey: ["accounting", "statement", propertyId, accountId, from, to],
    queryFn: () => apiGet<{ data: Statement }>(path, propertyId),
    enabled: Boolean(propertyId && accountId && from && to),
    retry: false,
  });
  const data = statement.data?.data;

  const download = async () => {
    const res = await fetch(
      `${getApiBaseUrl()}${path}&format=csv&propertyId=${propertyId}`,
      { credentials: "include" },
    );
    if (!res.ok) {
      toast.error(ar ? "تعذر تنزيل الكشف" : "Could not download it");
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `statement-${accounts.find((a) => String(a.id) === accountId)?.code ?? accountId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <FilterBar>
        <div>
          <Label htmlFor="statement-account" className="text-xs">
            {ar ? "الحساب" : "Account"}
          </Label>
          <select
            id="statement-account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className={`${selectClass} w-72`}
          >
            <option value="">{ar ? "اختر حساباً" : "Choose an account"}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.code} · {accountName(account, ar)}
              </option>
            ))}
          </select>
        </div>
        <DateField
          id="statement-from"
          label={ar ? "من" : "From"}
          value={from}
          onChange={setFrom}
        />
        <DateField
          id="statement-to"
          label={ar ? "إلى" : "To"}
          value={to}
          onChange={setTo}
        />
        {can("accounting", "export") && (
          <Button
            variant="outline"
            onClick={() => void download()}
            disabled={!data}
          >
            <Download className="me-2 h-4 w-4" />
            {ar ? "تصدير" : "Export"}
          </Button>
        )}
      </FilterBar>

      {statement.isError ? (
        <LoadError error={statement.error} />
      ) : (
        <TableShell
          loading={statement.isLoading}
          isEmpty={!data}
          empty={
            <EmptyState
              title={ar ? "اختر حساباً" : "Choose an account"}
              description={
                ar
                  ? "الحساب الرئيسي يعرض حركة كل الحسابات التي تحته."
                  : "A heading shows the movements of every account under it."
              }
            />
          }
        >
          <table className="w-full text-[13px]">
            <thead className={headClass}>
              <tr>
                <th className="w-28 p-3 text-start">
                  {ar ? "التاريخ" : "Date"}
                </th>
                <th className="w-36 p-3 text-start">
                  {ar ? "رقم القيد" : "Entry no."}
                </th>
                <th className="p-3 text-start">
                  {ar ? "البيان" : "Description"}
                </th>
                <th className="w-28 p-3 text-start">
                  {ar ? "المصدر" : "Source"}
                </th>
                <th className="w-28 p-3 text-end">{ar ? "مدين" : "Debit"}</th>
                <th className="w-28 p-3 text-end">{ar ? "دائن" : "Credit"}</th>
                <th className="w-32 p-3 text-end">
                  {ar ? "الرصيد" : "Balance"}
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              <tr className={totalClass}>
                <td className="p-3" colSpan={6}>
                  {ar ? "رصيد أول المدة" : "Opening balance"}
                </td>
                <td className="p-3 text-end">{money(data?.opening)}</td>
              </tr>
              {(data?.lines ?? []).map((line) => (
                <tr key={line.id} className="border-t border-border">
                  <td className="p-3">{formatDate(line.entryDate)}</td>
                  <td className="p-3 font-mono text-[12px]">{line.entryNo}</td>
                  <td className="p-3">
                    {ar
                      ? line.descriptionAr
                      : line.descriptionEn || line.descriptionAr}
                    {line.lineDescription && (
                      <div className="text-xs text-muted-foreground">
                        {line.lineDescription}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-xs">
                    {SOURCE_TYPES[line.sourceType]?.[ar ? "ar" : "en"] ??
                      line.sourceType}
                  </td>
                  <td className="p-3 text-end">
                    {line.debit ? money(line.debit) : ""}
                  </td>
                  <td className="p-3 text-end">
                    {line.credit ? money(line.credit) : ""}
                  </td>
                  <td className="p-3 text-end">{money(line.balance)}</td>
                </tr>
              ))}
              <tr className={totalClass}>
                <td className="p-3" colSpan={4}>
                  {ar ? "رصيد آخر المدة" : "Closing balance"}
                </td>
                <td className="p-3 text-end">{money(data?.totals.debit)}</td>
                <td className="p-3 text-end">{money(data?.totals.credit)}</td>
                <td className="p-3 text-end">{money(data?.closing)}</td>
              </tr>
            </tbody>
          </table>
        </TableShell>
      )}
    </div>
  );
}
