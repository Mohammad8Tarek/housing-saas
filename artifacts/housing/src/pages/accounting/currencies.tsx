/**
 * Accounting · Currencies.
 *
 * What each foreign currency is worth, from which day. A bill or an invoice
 * reaches the books at the rate in force on its own day.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { pageName } from "@/config/page-names";
import { useCurrencies } from "@/components/currency-field";
import { Button } from "@/components/ui/button";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import { apiGet, apiSend, useActivePropertyId } from "./shared";
import {
  DateField,
  FilterBar,
  LoadError,
  cairoToday,
  headClass,
} from "./statements/parts";

type Rate = {
  id: number;
  currency: string;
  rateDate: string;
  rate: string;
  createdBy: string;
};

export default function CurrenciesPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { can } = usePermission();
  const propertyId = useActivePropertyId();
  const known = useCurrencies(propertyId);
  const books = known?.books ?? "EGP";
  const canSet = can("accounting", "manage_accounts");
  const [form, setForm] = useState({
    currency: "USD",
    date: cairoToday(),
    rate: "",
  });
  const rates = useQuery({
    queryKey: ["accounting", "exchange-rates", propertyId],
    queryFn: () =>
      apiGet<{ data: Rate[] }>("/api/accounting/currencies/rates", propertyId),
    enabled: Boolean(propertyId),
    retry: false,
  });
  const onError = (err: Error) => toast.error(err.message);
  const save = useMutation({
    mutationFn: () =>
      apiSend("/api/accounting/currencies/rates", "POST", form, propertyId),
    onSuccess: () => {
      toast.success(ar ? "اتسجل السعر" : "Rate saved");
      setForm((prev) => ({ ...prev, rate: "" }));
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) =>
      apiSend(
        `/api/accounting/currencies/rates/${id}`,
        "DELETE",
        {},
        propertyId,
      ),
    onSuccess: () => toast.success(ar ? "اتحذف السعر" : "Rate removed"),
    onError,
  });
  const rows = rates.data?.data ?? [];

  return (
    <div className="space-y-5 p-4 md:p-6">
      <PageHeader
        breadcrumb={ar ? "المالية" : "Finance"}
        title={pageName("currencies", ar)}
        subtitle={
          ar
            ? `الدفاتر بعملة ${books}. أي حساب أو فاتورة بعملة تانية بتترحّل بسعر يومها، والفرق وقت الدفع بيتسجل في حساب 5120.`
            : `The books are kept in ${books}. A bill in another currency is posted at its own day's rate, and any difference when it is paid goes to account 5120.`
        }
      />
      {!propertyId ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {ar ? "اختر فندقاً أولاً." : "Select a property first."}
        </p>
      ) : (
        <>
          {canSet && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                save.mutate();
              }}
            >
              <FilterBar>
                <div>
                  <Label htmlFor="rate-currency" className="text-xs">
                    {ar ? "العملة" : "Currency"}
                  </Label>
                  <Input
                    id="rate-currency"
                    required
                    maxLength={3}
                    minLength={3}
                    pattern="[A-Za-z]{3}"
                    placeholder="USD"
                    value={form.currency}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        currency: e.target.value.toUpperCase(),
                      })
                    }
                    className="mt-1 h-9 w-24 font-mono"
                  />
                </div>
                <DateField
                  id="rate-date"
                  label={ar ? "من يوم" : "From"}
                  value={form.date}
                  onChange={(date) => setForm({ ...form, date })}
                />
                <div>
                  <Label htmlFor="rate-value" className="text-xs">
                    {ar
                      ? `الوحدة بكام ${books}`
                      : `One unit is worth (${books})`}
                  </Label>
                  <Input
                    id="rate-value"
                    type="number"
                    required
                    min="0.000001"
                    step="0.000001"
                    value={form.rate}
                    onChange={(e) => setForm({ ...form, rate: e.target.value })}
                    className="mt-1 h-9 w-36"
                  />
                </div>
                <Button type="submit" size="sm" disabled={save.isPending}>
                  {ar ? "سجّل السعر" : "Save the rate"}
                </Button>
                <p className="basis-full text-xs text-muted-foreground">
                  {ar
                    ? "السعر بيفضل ساري لحد ما تسجّل سعر بعده. تسجيل نفس اليوم مرة تانية بيصححه، والقيود اللي اترحّلت مش بتتغير."
                    : "A rate stays in force until a later one. Saving the same day again corrects it, and entries already posted do not change."}
                </p>
              </FilterBar>
            </form>
          )}
          {rates.isError ? (
            <LoadError error={rates.error} />
          ) : (
            <TableShell
              loading={rates.isLoading}
              isEmpty={rows.length === 0}
              empty={
                <EmptyState
                  title={ar ? "لا توجد أسعار صرف" : "No exchange rates"}
                  description={
                    ar
                      ? "سجّل سعر عملة، وبعدها تظهر في الأسعار والمشتريات والدفع."
                      : "Enter a currency's rate, and it appears in room rates, purchasing and payments."
                  }
                />
              }
            >
              <table className="w-full text-[13px]">
                <thead className={headClass}>
                  <tr>
                    <th className="p-3 text-start">
                      {ar ? "العملة" : "Currency"}
                    </th>
                    <th className="p-3 text-start">{ar ? "من يوم" : "From"}</th>
                    <th className="p-3 text-end">
                      {ar ? "السعر" : "Rate"} ({books})
                    </th>
                    <th className="p-3 text-start">{ar ? "بواسطة" : "By"}</th>
                    <th className="w-12" />
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {rows.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="p-3 font-mono">
                        {row.currency}
                        {known?.currencies.some(
                          (now) =>
                            now.currency === row.currency &&
                            now.rateDate === row.rateDate,
                        ) && (
                          <span className="ms-2 font-sans text-xs text-muted-foreground">
                            {ar ? "ساري النهارده" : "in force today"}
                          </span>
                        )}
                      </td>
                      <td className="p-3">{formatDate(row.rateDate)}</td>
                      <td className="p-3 text-end">{Number(row.rate)}</td>
                      <td className="p-3">{row.createdBy}</td>
                      <td className="p-1">
                        {canSet && (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={remove.isPending}
                            aria-label={ar ? "حذف السعر" : "Remove rate"}
                            onClick={() => remove.mutate(row.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          )}
        </>
      )}
    </div>
  );
}
