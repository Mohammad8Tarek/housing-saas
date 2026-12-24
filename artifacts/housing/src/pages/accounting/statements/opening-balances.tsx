import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableShell } from "@/components/ui/data-table";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import { lineAccountName } from "@/components/journal-entries";
import { ACCOUNT_TYPES, accountName, apiGet, apiSend, money } from "../shared";
import {
  DateField,
  FilterBar,
  LoadError,
  cairoToday,
  headClass,
  totalClass,
  useAccounts,
  type TabProps,
} from "./parts";

type Opening = {
  entryNo: string;
  entryDate: string;
  lines: Array<{
    accountId: number;
    accountCode: string;
    accountNameAr: string;
    accountNameEn: string | null;
    debit: number;
    credit: number;
  }>;
} | null;

type Typed = { debit: string; credit: string };
const BALANCING_ACCOUNT = "3030";

export function OpeningBalances({ ar, propertyId }: TabProps) {
  const { can } = usePermission();
  const accounts = useAccounts(propertyId);
  const [entryDate, setEntryDate] = useState(
    () => `${cairoToday().slice(0, 4)}-01-01`,
  );
  const [typed, setTyped] = useState<Record<number, Typed>>({});

  const opening = useQuery({
    queryKey: ["accounting", "opening", propertyId],
    queryFn: () =>
      apiGet<{ data: Opening }>("/api/accounting/opening-balances", propertyId),
    enabled: Boolean(propertyId),
    retry: false,
  });
  const posted = opening.data?.data;

  const rows = (accounts.data?.data ?? []).filter(
    (account) =>
      account.isPostable &&
      account.isActive &&
      account.code !== BALANCING_ACCOUNT &&
      ["asset", "liability", "equity"].includes(account.accountType),
  );
  const totals = useMemo(() => {
    const sum = (key: keyof Typed) =>
      Object.values(typed).reduce((all, row) => all + Number(row[key] || 0), 0);
    return { debit: sum("debit"), credit: sum("credit") };
  }, [typed]);
  const difference = Math.round((totals.debit - totals.credit) * 100) / 100;

  const type = (id: number, row: Typed) =>
    setTyped((prev) => ({ ...prev, [id]: row }));

  const save = useMutation({
    mutationFn: () =>
      apiSend<{ data: { entryNo: string } }>(
        "/api/accounting/opening-balances",
        "POST",
        {
          entryDate,
          lines: Object.entries(typed)
            .filter(([, row]) => Number(row.debit) || Number(row.credit))
            .map(([id, row]) => ({
              accountId: Number(id),
              debit: row.debit || "0",
              credit: row.credit || "0",
            })),
        },
        propertyId,
      ),
    onSuccess: (res) => {
      toast.success(
        ar
          ? `تم تسجيل الأرصدة الافتتاحية بالقيد ${res.data.entryNo}`
          : `Opening balances posted as ${res.data.entryNo}`,
      );
      setTyped({});
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (opening.isError) return <LoadError error={opening.error} />;

  if (posted)
    return (
      <div className="space-y-4">
        <p className="rounded-xl border border-border bg-card p-4 text-sm">
          {ar
            ? `الأرصدة الافتتاحية مسجلة بالقيد ${posted.entryNo} بتاريخ ${formatDate(posted.entryDate)}. لتعديلها اعكس القيد من شاشة القيود ثم سجلها من جديد.`
            : `Opening balances are posted as ${posted.entryNo} on ${formatDate(posted.entryDate)}. To correct them, reverse that entry on the entries screen and enter them again.`}
        </p>
        <TableShell loading={false} isEmpty={false}>
          <table className="w-full text-[13px]">
            <Head ar={ar} />
            <tbody className="tabular-nums">
              {posted.lines.map((line) => (
                <tr key={line.accountId} className="border-t border-border">
                  <td className="p-3 font-mono text-[12px]">
                    {line.accountCode}
                  </td>
                  <td className="p-3">{lineAccountName(line, ar)}</td>
                  <td className="p-3 text-end">
                    {line.debit ? money(line.debit) : ""}
                  </td>
                  <td className="p-3 text-end">
                    {line.credit ? money(line.credit) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      </div>
    );

  const canPost = can("accounting", "post");
  return (
    <div className="space-y-4">
      <FilterBar>
        <DateField
          id="opening-date"
          label={ar ? "تاريخ البداية" : "Start date"}
          value={entryDate}
          onChange={setEntryDate}
        />
        {canPost && (
          <Button
            onClick={() => save.mutate()}
            disabled={
              save.isPending || !entryDate || totals.debit + totals.credit === 0
            }
          >
            {ar ? "تسجيل الأرصدة" : "Post the balances"}
          </Button>
        )}
        <p className="basis-full text-xs text-muted-foreground">
          {ar
            ? "اكتب رصيد كل حساب يوم بداية الشغل على السيستم. الأرصدة تُسجل مرة واحدة بقيد واحد. رصيد المخزون الموجود على السيستم يتسجل من شاشة نظرة على المخزون، فلا تكتبه هنا مرة ثانية."
            : "Enter what each account stood at on the day the hotel started on the system. They post once, as one entry. Stock already on the system is brought in from the Inventory Overview, so do not enter it here as well."}
        </p>
      </FilterBar>
      <TableShell loading={accounts.isLoading} isEmpty={false}>
        <table className="w-full text-[13px]">
          <Head ar={ar} />
          <tbody className="tabular-nums">
            {rows.map((account) => {
              const row = typed[account.id];
              const name = accountName(account, ar);
              return (
                <tr key={account.id} className="border-t border-border">
                  <td className="p-3 font-mono text-[12px]">{account.code}</td>
                  <td className="p-3">
                    {name}
                    <div className="text-xs text-muted-foreground">
                      {ACCOUNT_TYPES[account.accountType]?.[ar ? "ar" : "en"]}
                    </div>
                  </td>
                  {(["debit", "credit"] as const).map((key) => (
                    <td key={key} className="p-2">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`${name}: ${key === "debit" ? (ar ? "مدين" : "debit") : ar ? "دائن" : "credit"}`}
                        disabled={!canPost}
                        value={row?.[key] ?? ""}
                        // One side only: typing one clears the other.
                        onChange={(e) =>
                          type(account.id, {
                            debit: "",
                            credit: "",
                            [key]: e.target.value,
                          })
                        }
                        className="h-8 text-end"
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
            <tr className={totalClass}>
              <td className="p-3" colSpan={2}>
                {ar ? "الإجمالي" : "Total"}
              </td>
              <td className="p-3 text-end">{money(totals.debit)}</td>
              <td className="p-3 text-end">{money(totals.credit)}</td>
            </tr>
          </tbody>
        </table>
      </TableShell>
      {difference !== 0 && (
        <p className="text-sm text-muted-foreground">
          {ar
            ? `الفرق ${money(Math.abs(difference))} يذهب إلى حساب ${BALANCING_ACCOUNT} أرصدة افتتاحية، ويبقى ظاهراً لحد ما يكتمل الباقي.`
            : `The difference of ${money(Math.abs(difference))} goes to account ${BALANCING_ACCOUNT}, opening balances, and stays visible until the rest is known.`}
        </p>
      )}
    </div>
  );
}

function Head({ ar }: { ar: boolean }) {
  return (
    <thead className={headClass}>
      <tr>
        <th className="w-24 p-3 text-start">{ar ? "الكود" : "Code"}</th>
        <th className="p-3 text-start">{ar ? "الحساب" : "Account"}</th>
        <th className="w-40 p-3 text-end">{ar ? "مدين" : "Debit"}</th>
        <th className="w-40 p-3 text-end">{ar ? "دائن" : "Credit"}</th>
      </tr>
    </thead>
  );
}
