/**
 * Accounting · One account.
 *
 * The chart of accounts is a list of balances; this is the page where a balance
 * becomes readable: every line posted to the account in date order, the document
 * behind it, and a running balance, with a link from each entry to the record
 * that caused it (a supplier invoice, a restaurant check, a payroll run, a club
 * subscription, a guest folio). Only entries in the books are shown, so the
 * closing balance is the one the trial balance reports.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { ArrowRight, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { PropertyRequired } from "@/components/ui/property-required";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import {
  ACCOUNT_TYPES,
  ENTRY_STATUS,
  SOURCE_TYPES,
  apiGet,
  money,
  sourceHref,
  useActivePropertyId,
} from "./shared";

type Line = {
  lineId: number;
  entryId: number;
  entryNo: string;
  entryDate: string;
  period: string;
  status: string;
  sourceType: string;
  sourceId: number | null;
  descriptionAr: string;
  descriptionEn: string;
  lineDescription: string;
  costCenter: string;
  department: string;
  debit: number;
  credit: number;
  balance: number;
};

type Detail = {
  account: {
    id: number;
    code: string;
    nameAr: string;
    nameEn: string;
    accountType: string;
    isPostable: boolean;
    normalBalance: string;
    costCenter: string;
    descriptionAr: string;
    descriptionEn: string;
    isActive: boolean;
  };
  opening: number;
  lines: Line[];
  totals: {
    debit: number;
    credit: number;
    balance: number;
    lineCount: number;
  };
  truncated: boolean;
};

export default function AccountingAccountPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const params = useParams<{ id: string }>();
  const accountId = Number(params.id);

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  // The API answers { success, data }: reading the body as the detail made
  // every field undefined and crashed the page on the totals.
  const { data, isLoading } = useQuery<{ data: Detail }>({
    queryKey: ["accounting", "account", propertyId, accountId, from, to],
    queryFn: () =>
      apiGet<{ data: Detail }>(
        `/api/accounting/accounts/${accountId}?from=${from}&to=${to}`,
        propertyId,
      ),
    enabled: Number.isFinite(accountId) && accountId > 0,
  });

  // "All properties" has no records of its own: say so rather than show the
  // not-found state for a record that exists.
  if (!propertyId) return <PropertyRequired />;

  const detail = data?.data;
  const account = detail?.account;
  const lines = detail?.lines ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          account
            ? ar
              ? account.nameAr || account.nameEn
              : account.nameEn || account.nameAr
            : ar
              ? "الحساب"
              : "Account"
        }
        subtitle={
          account
            ? `${account.code} · ${
                ar
                  ? (ACCOUNT_TYPES[account.accountType]?.ar ??
                    account.accountType)
                  : (ACCOUNT_TYPES[account.accountType]?.en ??
                    account.accountType)
              }`
            : undefined
        }
        actions={
          <div className="flex items-center gap-2">
            <Link href="/accounting/accounts">
              <Button variant="outline" size="sm">
                <ArrowRight className="me-2 h-4 w-4" />
                {ar ? "دليل الحسابات" : "Chart of accounts"}
              </Button>
            </Link>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="me-2 h-4 w-4" />
              {ar ? "طباعة" : "Print"}
            </Button>
          </div>
        }
      />

      {account && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <StatusChip
            status={account.isActive ? "active" : "pending"}
            label={
              account.isActive
                ? ar
                  ? "نشط"
                  : "Active"
                : ar
                  ? "موقوف"
                  : "Inactive"
            }
          />
          <StatusChip
            status={account.isPostable ? "active" : "pending"}
            label={
              account.isPostable
                ? ar
                  ? "يقبل القيود"
                  : "Takes lines"
                : ar
                  ? "عنوان"
                  : "Heading"
            }
          />
          <span>
            {ar ? "مركز التكلفة" : "Cost centre"}: {account.costCenter || "—"}
          </span>
          <span>
            {ar ? "طبيعة الرصيد" : "Normal side"}:{" "}
            {account.normalBalance === "credit"
              ? ar
                ? "دائن"
                : "Credit"
              : ar
                ? "مدين"
                : "Debit"}
          </span>
          {(ar ? account.descriptionAr : account.descriptionEn) && (
            <span>{ar ? account.descriptionAr : account.descriptionEn}</span>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          {
            label: ar ? "رصيد افتتاحي" : "Opening",
            value: detail?.opening,
            strong: false,
          },
          {
            label: ar ? "مدين" : "Debit",
            value: detail?.totals?.debit,
            strong: false,
          },
          {
            label: ar ? "دائن" : "Credit",
            value: detail?.totals?.credit,
            strong: false,
          },
          {
            label: ar ? "الرصيد" : "Balance",
            value: detail?.totals?.balance,
            strong: true,
          },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-lg border border-border bg-card p-3"
          >
            <div className="text-xs text-muted-foreground">{card.label}</div>
            <div
              className={`tabular-nums ${
                card.strong ? "text-lg font-semibold" : "text-base"
              }`}
            >
              {money(card.value ?? 0)}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="from" className="text-xs">
            {ar ? "من تاريخ" : "From"}
          </Label>
          <Input
            id="from"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="w-40"
          />
        </div>
        <div>
          <Label htmlFor="to" className="text-xs">
            {ar ? "إلى تاريخ" : "To"}
          </Label>
          <Input
            id="to"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="w-40"
          />
        </div>
        {(from || to) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFrom("");
              setTo("");
            }}
          >
            {ar ? "مسح المدى" : "Clear range"}
          </Button>
        )}
      </div>

      <TableShell
        loading={isLoading}
        isEmpty={!isLoading && lines.length === 0}
        empty={
          <EmptyState
            title={
              ar ? "لا توجد قيود على هذا الحساب" : "No lines on this account"
            }
            description={
              ar
                ? "القيود تصل من الوحدات التي تصدرها: المشتريات والمطعم والرواتب والعضويات والاستقبال."
                : "Lines arrive from the modules that post them: procurement, restaurant, payroll, memberships and front office."
            }
          />
        }
      >
        <table className="w-full text-[13px]">
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-3 text-start w-28">{ar ? "التاريخ" : "Date"}</th>
              <th className="p-3 text-start w-24">{ar ? "القيد" : "Entry"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "المصدر" : "Source"}
              </th>
              <th className="p-3 text-start">
                {ar ? "البيان" : "Description"}
              </th>
              <th className="p-3 text-start w-24">
                {ar ? "مركز التكلفة" : "Cost centre"}
              </th>
              <th className="p-3 text-start w-24">{ar ? "مدين" : "Debit"}</th>
              <th className="p-3 text-start w-24">{ar ? "دائن" : "Credit"}</th>
              <th className="p-3 text-start w-28">
                {ar ? "الرصيد" : "Balance"}
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const href = sourceHref(line);
              return (
                <tr
                  key={line.lineId}
                  className="border-t border-border hover:bg-muted/40"
                >
                  <td className="p-3 tabular-nums">{line.entryDate}</td>
                  <td className="p-3 font-mono text-[12px]">
                    {line.entryNo}
                    {line.status !== "posted" && (
                      <div className="text-[11px] text-muted-foreground">
                        {ar
                          ? (ENTRY_STATUS[line.status]?.ar ?? line.status)
                          : (ENTRY_STATUS[line.status]?.en ?? line.status)}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-sm">
                    {href ? (
                      <Link href={href} className="text-primary underline">
                        {ar
                          ? (SOURCE_TYPES[line.sourceType]?.ar ??
                            line.sourceType)
                          : (SOURCE_TYPES[line.sourceType]?.en ??
                            line.sourceType)}
                      </Link>
                    ) : ar ? (
                      (SOURCE_TYPES[line.sourceType]?.ar ?? line.sourceType)
                    ) : (
                      (SOURCE_TYPES[line.sourceType]?.en ?? line.sourceType)
                    )}
                  </td>
                  <td className="p-3">
                    <div>
                      {ar
                        ? line.descriptionAr || line.descriptionEn
                        : line.descriptionEn || line.descriptionAr}
                    </div>
                    {line.lineDescription && (
                      <div className="text-[11px] text-muted-foreground">
                        {line.lineDescription}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-sm">{line.costCenter || "—"}</td>
                  <td className="p-3 tabular-nums">
                    {line.debit ? money(line.debit) : "—"}
                  </td>
                  <td className="p-3 tabular-nums">
                    {line.credit ? money(line.credit) : "—"}
                  </td>
                  <td className="p-3 tabular-nums font-medium">
                    {money(line.balance)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableShell>

      {detail?.truncated && (
        <p className="text-xs text-muted-foreground">
          {ar
            ? "أول 2000 سطر فقط معروضة. ضيّق المدى بالتاريخ لرؤية الباقي."
            : "Only the first 2000 lines are shown. Narrow the date range to see the rest."}
        </p>
      )}
    </div>
  );
}
