import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Label } from "@/components/ui/label";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { useProperty } from "@/context/PropertyContext";
import { formatDate } from "@/lib/date-utils";
import { apiGet, money } from "../shared";
import {
  DateField,
  FilterBar,
  LoadError,
  cairoToday,
  headClass,
  selectClass,
  totalClass,
  type TabProps,
} from "./parts";

const BANDS = [
  { key: "notDue", ar: "لم يحن", en: "Not due" },
  { key: "d30", ar: "1 إلى 30 يوم", en: "1 to 30 days" },
  { key: "d60", ar: "31 إلى 60", en: "31 to 60" },
  { key: "d90", ar: "61 إلى 90", en: "61 to 90" },
  { key: "older", ar: "أكثر من 90", en: "Over 90" },
] as const;

type Bands = Record<(typeof BANDS)[number]["key"] | "total", number> & {
  currency: string;
};
type Aging = {
  parties: Array<
    Bands & {
      key: string;
      name: string;
      nameAr: string;
      documents: Array<{
        id: number;
        document: string;
        dueDate: string;
        amount: number;
      }>;
    }
  >;
  totals: Bands[];
  ledger: {
    account: string;
    balance: number;
    difference: number;
    foreign: Array<{ currency: string; difference: number }>;
  };
};

/** How far the books are from the list, in each currency that differs. */
const gaps = ({ difference, foreign }: Aging["ledger"]) =>
  [
    ...(difference ? [money(difference)] : []),
    ...foreign.map((row) => `${money(row.difference)} ${row.currency}`),
  ].join(" + ");

export function AgedDebts({ ar, propertyId }: TabProps) {
  const [, navigate] = useLocation();
  const { propertySlug } = useProperty();
  const [side, setSide] = useState<"payable" | "receivable" | "company">(
    "payable",
  );
  const [date, setDate] = useState(cairoToday);
  const [open, setOpen] = useState<string | null>(null);
  const aging = useQuery({
    queryKey: ["accounting", "aging", propertyId, side, date],
    queryFn: () =>
      apiGet<{ data: Aging }>(
        `/api/accounting/aging?side=${side}&date=${date}`,
        propertyId,
      ),
    enabled: Boolean(propertyId && date),
    retry: false,
  });
  const data = aging.data?.data;
  const documentHref = (id: number) =>
    side === "payable"
      ? `/${propertySlug || "all"}/procurement/invoices/${id}`
      : side === "company"
        ? `/${propertySlug || "all"}/accounting/companies?id=${id}`
        : `/${propertySlug || "all"}/front-office/billing?folio=${id}`;

  return (
    <div className="space-y-4">
      <FilterBar>
        <div>
          <Label htmlFor="aging-side" className="text-xs">
            {ar ? "الديون" : "Debts"}
          </Label>
          <select
            id="aging-side"
            value={side}
            onChange={(e) => {
              setSide(e.target.value as typeof side);
              setOpen(null);
            }}
            className={selectClass}
          >
            <option value="payable">
              {ar ? "علينا للموردين" : "We owe suppliers"}
            </option>
            <option value="receivable">
              {ar ? "لنا عند النزلاء" : "Guests owe us"}
            </option>
            <option value="company">
              {ar ? "لنا عند الشركات والوكلاء" : "Companies owe us"}
            </option>
          </select>
        </div>
        <DateField
          id="aging-date"
          label={ar ? "في تاريخ" : "As of"}
          value={date}
          onChange={setDate}
        />
        {data && (
          <p className="pb-2 text-sm text-muted-foreground">
            {data.ledger.difference === 0 && data.ledger.foreign.length === 0
              ? ar
                ? `مطابق لرصيد حساب ${data.ledger.account} في الدفاتر.`
                : `Agrees with account ${data.ledger.account} in the books.`
              : ar
                ? `رصيد حساب ${data.ledger.account} في الدفاتر ${money(data.ledger.balance)}، بفرق ${gaps(data.ledger)} عن القائمة. السبب قيد يدوي أو رصيد افتتاحي أو قيد مرفوض.`
                : `Account ${data.ledger.account} stands at ${money(data.ledger.balance)}, ${gaps(data.ledger)} away from this list. A manual entry, an opening balance or a refused posting explains it.`}
          </p>
        )}
      </FilterBar>
      {aging.isError ? (
        <LoadError error={aging.error} />
      ) : (
        <TableShell
          loading={aging.isLoading}
          isEmpty={(data?.parties ?? []).length === 0}
          empty={
            <EmptyState
              title={ar ? "لا توجد ديون مفتوحة" : "Nothing is outstanding"}
              description={
                ar
                  ? "كل المستندات مسددة في هذا التاريخ."
                  : "Everything was settled on this date."
              }
            />
          }
        >
          <table className="w-full text-[13px]">
            <thead className={headClass}>
              <tr>
                <th className="p-3 text-start">
                  {side === "payable"
                    ? ar
                      ? "المورد"
                      : "Supplier"
                    : side === "company"
                      ? ar
                        ? "الشركة"
                        : "Company"
                      : ar
                        ? "النزيل"
                        : "Guest"}
                </th>
                {BANDS.map((band) => (
                  <th key={band.key} className="p-3 text-end">
                    {ar ? band.ar : band.en}
                  </th>
                ))}
                <th className="p-3 text-end">{ar ? "الإجمالي" : "Total"}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {(data?.parties ?? []).map((party) => (
                <Fragment key={party.key}>
                  <tr className="border-t border-border">
                    <td className="p-3">
                      <button
                        type="button"
                        aria-expanded={open === party.key}
                        className="text-start text-primary hover:underline"
                        onClick={() =>
                          setOpen(open === party.key ? null : party.key)
                        }
                      >
                        {(ar && party.nameAr) || party.name}
                      </button>
                    </td>
                    {BANDS.map((band) => (
                      <td key={band.key} className="p-3 text-end">
                        {party[band.key] ? money(party[band.key]) : ""}
                      </td>
                    ))}
                    <td className="p-3 text-end font-medium">
                      {money(party.total)} {party.currency}
                    </td>
                  </tr>
                  {open === party.key &&
                    party.documents.map((document, index) => (
                      <tr key={index} className="bg-muted/30 text-xs">
                        <td className="p-2 ps-6" colSpan={BANDS.length + 1}>
                          <button
                            type="button"
                            className="font-mono text-primary hover:underline"
                            onClick={() => navigate(documentHref(document.id))}
                          >
                            {document.document ||
                              (document.amount < 0
                                ? ar
                                  ? "دفعة مقدمة"
                                  : "Paid ahead"
                                : ar
                                  ? "رصيد افتتاحي"
                                  : "Opening balance")}
                          </button>{" "}
                          · {ar ? "يستحق" : "due"}{" "}
                          {formatDate(document.dueDate)}
                        </td>
                        <td className="p-2 text-end">
                          {money(document.amount)}
                        </td>
                      </tr>
                    ))}
                </Fragment>
              ))}
              {(data?.totals ?? []).map((total) => (
                <tr key={total.currency} className={totalClass}>
                  <td className="p-3">
                    {ar ? "الإجمالي" : "Total"} {total.currency}
                  </td>
                  {BANDS.map((band) => (
                    <td key={band.key} className="p-3 text-end">
                      {money(total[band.key])}
                    </td>
                  ))}
                  <td className="p-3 text-end">{money(total.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      )}
    </div>
  );
}
