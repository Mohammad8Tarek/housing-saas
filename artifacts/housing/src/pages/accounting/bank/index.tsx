/**
 * Accounting · Bank reconciliation.
 *
 * The bank's lines beside the ledger's. Lines that are the same money are
 * matched, by one press where there is only one possible partner and by hand
 * for the rest, until the statement is explained and can be finished.
 */
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCheck, Plus, Upload, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { pageName } from "@/config/page-names";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import {
  accountName,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
} from "../shared";
import {
  FilterBar,
  LoadError,
  selectClass,
  useAccounts,
} from "../statements/parts";
import { AddBankLine, FinishReconciliation, ImportStatement } from "./dialogs";
import { RecentMatches, Reconciliations } from "./history";
import { MatchBar } from "./match-bar";
import { OpenLines } from "./open-lines";
import { bookText, totalOf, type BankView } from "./shared";

const NONE = new Set<number>();

export default function BankReconciliationPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { can } = usePermission();
  const propertyId = useActivePropertyId();
  const [chosen, setChosen] = useState("");
  const [bankPicked, setBankPicked] = useState(NONE);
  const [bookPicked, setBookPicked] = useState(NONE);
  const [dialog, setDialog] = useState<"import" | "line" | "finish" | null>(
    null,
  );
  const canMatch = can("accounting", "create");

  const accounts = useAccounts(propertyId).data?.data ?? [];
  const banks = accounts.filter(
    (row) => row.accountType === "asset" && row.isPostable && row.isActive,
  );
  const account =
    banks.find((row) => String(row.id) === chosen) ??
    banks.find((row) => row.code === "1020");

  const clear = () => {
    setBankPicked(NONE);
    setBookPicked(NONE);
  };
  useEffect(clear, [account?.id, propertyId]);

  const view = useQuery({
    queryKey: ["accounting", "bank", propertyId, account?.id],
    queryFn: () =>
      apiGet<{ data: BankView }>(
        `/api/accounting/bank/${account!.id}`,
        propertyId,
      ),
    enabled: Boolean(propertyId && account),
    retry: false,
  });
  const data = view.data?.data;
  const bank = useMemo(
    () =>
      (data?.bank ?? []).map((row) => ({
        ...row,
        text: row.description || row.reference,
        reference: row.description ? row.reference : "",
      })),
    [data],
  );
  const books = useMemo(
    () =>
      (data?.books ?? []).map((row) => ({
        ...row,
        text: bookText(row, ar),
        reference: row.entryNo,
      })),
    [data, ar],
  );
  // A picked line can be matched elsewhere before this screen hears of it.
  const pickedBank = bank.filter((row) => bankPicked.has(row.id));
  const pickedBooks = books.filter((row) => bookPicked.has(row.id));
  const gap =
    Math.round((totalOf(pickedBank) - totalOf(pickedBooks)) * 100) / 100;
  const last = data?.reconciliations[0];

  const auto = useMutation({
    mutationFn: () =>
      apiSend<{ data: { matched: number } }>(
        `/api/accounting/bank/${account!.id}/auto-match`,
        "POST",
        {},
        propertyId,
      ),
    onSuccess: ({ data: { matched } }) => {
      clear();
      toast.success(
        ar
          ? matched
            ? `اتطابق ${matched}. الباقي محتاج اختيارك.`
            : "مفيش سطور ليها مقابل واحد مؤكد. اختر بنفسك."
          : matched
            ? `${matched} matched. The rest need you to choose.`
            : "No line has a single certain partner. Choose them yourself.",
      );
    },
    onError: (err: Error) => toast.error(err.message),
  });
  const remove = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/accounting/bank/lines/${id}`, "DELETE", {}, propertyId),
    onSuccess: () => toast.success(ar ? "اتحذف السطر" : "Line removed"),
    onError: (err: Error) => toast.error(err.message),
  });

  const ready = propertyId && account;
  return (
    <div className="space-y-5 p-4 md:p-6">
      <PageHeader
        breadcrumb={ar ? "المالية" : "Finance"}
        title={pageName("bankReconciliation", ar)}
        subtitle={
          ar
            ? "كشف البنك قدام الدفاتر: طابق السطور، وسجّل عمولات البنك، واطبع مذكرة التسوية."
            : "The bank's statement beside the books: match the lines, post the bank's fees, and print the reconciliation."
        }
        actions={
          ready &&
          canMatch && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => setDialog("line")}
              >
                <Plus className="h-4 w-4" />
                {ar ? "سطر بنك" : "Bank line"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => setDialog("import")}
              >
                <Upload className="h-4 w-4" />
                {ar ? "استيراد الكشف" : "Import statement"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={auto.isPending || !data}
                onClick={() => auto.mutate()}
              >
                <Wand2 className="h-4 w-4" />
                {ar ? "طابق المؤكد" : "Match the certain ones"}
              </Button>
              {can("accounting", "close_period") && (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setDialog("finish")}
                >
                  <CheckCheck className="h-4 w-4" />
                  {ar ? "إنهاء المطابقة" : "Finish"}
                </Button>
              )}
            </div>
          )
        }
      />
      {!propertyId ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
          {ar ? "اختر فندقاً أولاً." : "Select a property first."}
        </p>
      ) : (
        <>
          <FilterBar>
            <div>
              <Label htmlFor="bank-account" className="text-xs">
                {ar ? "حساب البنك" : "Bank account"}
              </Label>
              <select
                id="bank-account"
                value={account?.id ?? ""}
                onChange={(e) => setChosen(e.target.value)}
                className={`${selectClass} w-72`}
              >
                {!account && (
                  <option value="">
                    {ar ? "اختر حساباً" : "Choose an account"}
                  </option>
                )}
                {banks.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.code} · {accountName(row, ar)}
                  </option>
                ))}
              </select>
            </div>
            {data && (
              <dl className="flex flex-wrap gap-6 text-sm tabular-nums">
                {[
                  [
                    ar ? "مجموع سطور البنك" : "Bank lines come to",
                    money(data.bankBalance),
                  ],
                  [
                    ar ? "رصيد الدفاتر" : "Balance in the books",
                    money(data.bookBalance),
                  ],
                  [
                    ar ? "متطابق لحد" : "Reconciled up to",
                    last ? formatDate(last.statementDate) : "—",
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-1 font-semibold" dir="ltr">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </FilterBar>
          {view.isError ? (
            <LoadError error={view.error} />
          ) : (
            account && (
              <>
                <div className="grid gap-4 xl:grid-cols-2">
                  <OpenLines
                    ar={ar}
                    title={
                      ar ? "في البنك من غير مقابل" : "At the bank, unmatched"
                    }
                    rows={bank}
                    loading={view.isLoading}
                    empty={
                      ar
                        ? "استورد كشف البنك أو ضيف سطوره. أول مرة، ابدأ برصيد أول المدة."
                        : "Import the bank's statement or add its lines. The first time, start with the opening balance."
                    }
                    picked={bankPicked}
                    onPick={setBankPicked}
                    onRemove={
                      canMatch ? (row) => remove.mutate(row.id) : undefined
                    }
                  />
                  <OpenLines
                    ar={ar}
                    title={
                      ar ? "في الدفاتر من غير مقابل" : "In the books, unmatched"
                    }
                    rows={books}
                    loading={view.isLoading}
                    empty={
                      ar
                        ? "كل قيود الحساب ده متطابقة."
                        : "Every entry on this account is matched."
                    }
                    picked={bookPicked}
                    onPick={setBookPicked}
                  />
                </div>
                {canMatch && pickedBank.length + pickedBooks.length > 0 && (
                  <MatchBar
                    ar={ar}
                    propertyId={propertyId}
                    account={account}
                    accounts={accounts}
                    bankIds={pickedBank.map((row) => row.id)}
                    bookIds={pickedBooks.map((row) => row.id)}
                    gap={gap}
                    canPost={can("accounting", "post")}
                    onDone={clear}
                  />
                )}
                <Reconciliations
                  ar={ar}
                  propertyId={propertyId}
                  account={account}
                  rows={data?.reconciliations ?? []}
                  canUndo={can("accounting", "reopen_period")}
                />
                <RecentMatches
                  ar={ar}
                  propertyId={propertyId}
                  rows={data?.matches ?? []}
                  reconciledTo={last?.statementDate ?? ""}
                  canUndo={canMatch}
                />
              </>
            )
          )}
          {ready && dialog === "import" && (
            <ImportStatement
              ar={ar}
              propertyId={propertyId}
              accountId={account.id}
              onClose={() => setDialog(null)}
            />
          )}
          {ready && dialog === "line" && (
            <AddBankLine
              ar={ar}
              propertyId={propertyId}
              accountId={account.id}
              onClose={() => setDialog(null)}
            />
          )}
          {ready && dialog === "finish" && (
            <FinishReconciliation
              ar={ar}
              propertyId={propertyId}
              accountId={account.id}
              onClose={() => setDialog(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
