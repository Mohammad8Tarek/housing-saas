/**
 * Accounting · Journal entries and reports.
 *
 * The screen shows what the ledger says: the entries of a period, whether each
 * one is still a draft, and the two reports a hotel asks for first - the trial
 * balance and the profit and loss. A new entry is written with its lines on the
 * same screen, and the running difference between debits and credits is shown
 * while typing, because an entry that does not balance cannot be posted.
 */
import { pageName } from "@/config/page-names";
import { Fragment, useMemo, useState } from "react";
import { getApiBaseUrl } from "@/lib/api-origin";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ChevronDown,
  Download,
  BadgeCheck,
  BookOpen,
  Plus,
  RotateCcw,
  Scale,
  Search,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";
import { useProperty } from "@/context/PropertyContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState, TableShell } from "@/components/ui/data-table";
import { DataPagination } from "@/components/DataPagination";
import { PageHeader } from "@/components/ui/page-header";
import { KpiCard } from "@/components/ui/kpi-card";
import { StatusChip } from "@/components/ui/status-chip";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { useDebounce } from "@/hooks/use-debounce";
import { usePager } from "@/hooks/use-pager";
import {
  ACCOUNT_TYPES,
  ENTRY_STATUS,
  SOURCE_TYPES,
  apiGet,
  apiSend,
  money,
  useActivePropertyId,
  type Account,
  type Entry,
  sourceHref,
} from "./shared";
import { formatDate } from "@/lib/date-utils";

import { showApiError } from "@/lib/api-error";
type Refusal = {
  id: number;
  action: string;
  module: string;
  entityType: string | null;
  entityId: number | null;
  details: string;
  username: string;
  timestamp: string;
  postedEntryNo?: string | null;
};

/**
 * The modules whose posting can be rebuilt from the saved record. Payroll is
 * absent on purpose: re-approving a run is not the same act as reposting its
 * cost. A supplier invoice is repostable only when it recorded the account it
 * posted to; one that never did is refused with a plain reason instead of
 * posting somewhere guessed.
 */
const REPOSTABLE_MODULES = new Set([
  "sports",
  "restaurant",
  "memberships",
  "hr",
  "procurement",
  "inventory",
]);

const MODULE_LABELS: Record<string, [string, string]> = {
  front_office: ["Front office", "الاستقبال"],
  restaurant: ["Restaurant", "المطعم"],
  procurement: ["Procurement", "المشتريات"],
  payroll: ["Payroll", "الرواتب"],
  hr: ["HR", "الموارد البشرية"],
  memberships: ["Club memberships", "العضويات"],
  sports: ["Sports activities", "الأنشطة"],
  inventory: ["Store", "المخزن"],
};

type Summary = {
  accounts: { total: number; postable: number };
  entries: { drafts: number; posted: number; postedThisMonth: number };
  byType: Record<string, number>;
  balanced: boolean;
};

type LineDraft = {
  accountId: string;
  debit: string;
  credit: string;
  description: string;
};

const emptyLine: LineDraft = {
  accountId: "",
  debit: "",
  credit: "",
  description: "",
};

export default function AccountingEntriesPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const propertyId = useActivePropertyId();
  const { propertySlug } = useProperty();
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const { can } = usePermission();

  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [tab, setTab] = useState<
    "entries" | "trial" | "pnl" | "periods" | "refusals"
  >("entries");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 300);
  const { page, setPage, pageSize, setPageSize } = usePager([
    period,
    debouncedSearch,
  ]);
  // reopening a closed period asks why, in the app rather than in a browser prompt
  const [reopenTarget, setReopenTarget] = useState<string | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const [entryDate, setEntryDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [descriptionAr, setDescriptionAr] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([
    { ...emptyLine },
    { ...emptyLine },
  ]);

  const summaryQuery = useQuery({
    queryKey: ["accounting", "summary", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Summary }>(
        "/api/accounting/summary",
        propertyId,
      ),
    enabled: Boolean(propertyId),
  });

  const accountsQuery = useQuery({
    queryKey: ["accounting", "accounts", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Account[] }>(
        "/api/accounting/accounts",
        propertyId,
      ),
    enabled: Boolean(propertyId),
  });

  // A journal entry is a header and its lines; the list shows the header, so a
  // row opens the lines it is made of instead of leaving them in an export.
  const [openEntryId, setOpenEntryId] = useState<number | null>(null);

  const entriesQuery = useQuery({
    queryKey: [
      "accounting",
      "entries",
      propertyId,
      period,
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: Entry[];
        pagination?: { total: number };
      }>(
        `/api/accounting/entries?period=${period}&search=${encodeURIComponent(debouncedSearch)}&page=${page}&limit=${pageSize}`,
        propertyId,
      ),
    enabled: Boolean(propertyId),
    placeholderData: keepPreviousData,
  });

  const entryDetailQuery = useQuery({
    queryKey: ["accounting", "entry", propertyId, openEntryId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          entry: Entry;
          lines: {
            id: number;
            accountId: number;
            accountCode: string;
            accountNameAr: string;
            description: string;
            costCenter: string;
            department: string;
            debit: string;
            credit: string;
          }[];
        };
      }>(`/api/accounting/entries/${openEntryId}`, propertyId),
    enabled: Boolean(propertyId) && openEntryId !== null,
  });

  const trialQuery = useQuery({
    queryKey: ["accounting", "trial", propertyId, period],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          rows: {
            accountId: number;
            code: string;
            nameAr: string;
            accountType: string;
            debit: number;
            credit: number;
          }[];
          totals: { debit: number; credit: number; balanced: boolean };
        };
      }>(`/api/accounting/trial-balance?period=${period}`, propertyId),
    enabled: Boolean(propertyId) && tab === "trial",
  });

  const pnlQuery = useQuery({
    queryKey: ["accounting", "pnl", propertyId, period],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          rows: {
            accountId: number;
            code: string;
            nameAr: string;
            accountType: string;
            debit: number;
            credit: number;
          }[];
          totals: { revenue: number; expense: number; net: number };
        };
      }>(`/api/accounting/income-statement?period=${period}`, propertyId),
    enabled: Boolean(propertyId) && tab === "pnl",
  });

  const periodsQuery = useQuery({
    queryKey: ["accounting", "periods", propertyId],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          period: string;
          entries: number;
          drafts: number;
          status: string;
          closedBy: string;
          closedAt: string | null;
          // the later closed month that has to open before this one
          reopenFirst?: string | null;
        }[];
      }>("/api/accounting/periods", propertyId),
    enabled: Boolean(propertyId) && tab === "periods",
  });

  const vatQuery = useQuery({
    queryKey: ["accounting", "vat", propertyId, period],
    queryFn: () =>
      apiGet<{
        success: boolean;
        data: {
          outputVat: number;
          inputVat: number;
          net: number;
          due: boolean;
          taxes?: Array<{
            code: string;
            nameAr: string;
            nameEn: string;
            rate: number;
            scope: string;
            accountCode: string;
            amount: number;
          }>;
        };
      }>(`/api/accounting/vat-return?period=${period}`, propertyId),
    enabled: Boolean(propertyId) && tab === "periods",
  });

  // What the books refused, from every module: a bill, a payroll run, a check
  // or a subscription that saved while its entry was declined.
  const refusalsQuery = useQuery({
    queryKey: ["accounting", "refusals", propertyId],
    queryFn: () =>
      apiGet<{ success: boolean; data: Refusal[] }>(
        "/api/accounting/posting-refusals?limit=50",
        propertyId,
      ),
    enabled: Boolean(propertyId) && tab === "refusals",
  });

  // Reposting a refused line: the source record is saved and only the entry is
  // missing, so the entry can be rebuilt from the record - once.
  const repostMutation = useMutation({
    mutationFn: (logId: number) =>
      apiSend<{
        success: boolean;
        alreadyPosted?: boolean;
        entryNo?: string;
        message?: string;
        ledger?: { posted: boolean; entryNo?: string; reason?: string };
      }>(
        `/api/accounting/posting-refusals/${logId}/repost`,
        "POST",
        {},
        propertyId,
      ),
    onSuccess: (res) => {
      if (res.alreadyPosted) {
        toast.info(
          ar
            ? `مُرحَّل بالفعل بالقيد ${res.entryNo}، لم يُضَف شيء`
            : `Already posted as ${res.entryNo}; nothing was added`,
        );
      } else if (res.ledger?.posted) {
        toast.success(
          ar
            ? `تم الترحيل بالقيد ${res.ledger.entryNo}`
            : `Posted as ${res.ledger.entryNo}`,
        );
      } else {
        toast.warning(
          ar
            ? `لم يُرحَّل: ${res.ledger?.reason ?? ""}`
            : `Not posted: ${res.ledger?.reason ?? ""}`,
        );
      }
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  const setPeriodStatus = (period: string, status: "open" | "closed") => {
    queryClient.setQueryData<
      | {
          success: boolean;
          data: {
            period: string;
            entries: number;
            drafts: number;
            status: string;
            closedBy: string;
            closedAt: string | null;
            // the later closed month that has to open before this one
            reopenFirst?: string | null;
          }[];
        }
      | undefined
    >(["accounting", "periods", propertyId], (old) => {
      if (!old?.data) return old;
      return {
        ...old,
        data: old.data.map((row) =>
          row.period === period
            ? {
                ...row,
                status,
                closedAt: status === "closed" ? new Date().toISOString() : null,
              }
            : row,
        ),
      };
    });
  };

  const closePeriod = useMutation({
    mutationFn: (target: string) =>
      apiSend(
        `/api/accounting/periods/${target}/close`,
        "POST",
        {},
        propertyId,
      ),
    onSuccess: (_data, target) => {
      toast.success(ar ? "تم إغلاق الفترة" : "Period closed");
      // The list kept showing the period as open after a successful close
      // until the page was reloaded, so the row is written here as well as
      // refetched: the screen must say what the books say.
      setPeriodStatus(target, "closed");
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  const reopenPeriod = useMutation({
    mutationFn: (input: { period: string; reason: string }) =>
      apiSend(
        `/api/accounting/periods/${input.period}/reopen`,
        "POST",
        { reason: input.reason },
        propertyId,
      ),
    onSuccess: (_data, input) => {
      toast.success(ar ? "تم إعادة فتح الفترة" : "Period reopened");
      setPeriodStatus(input.period, "open");
      setReopenTarget(null);
      setReopenReason("");
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  const summary = summaryQuery.data?.data;
  const accounts = accountsQuery.data?.data ?? [];
  const postable = accounts.filter((a) => a.isPostable);
  const entries = entriesQuery.data?.data ?? [];
  const entriesTotal = entriesQuery.data?.pagination?.total ?? entries.length;

  const difference = useMemo(() => {
    const debit = lines.reduce(
      (sum, l) => sum + Math.round(Number(l.debit || 0) * 100),
      0,
    );
    const credit = lines.reduce(
      (sum, l) => sum + Math.round(Number(l.credit || 0) * 100),
      0,
    );
    return (debit - credit) / 100;
  }, [lines]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiSend(
        "/api/accounting/entries",
        "POST",
        {
          entryDate,
          descriptionAr,
          sourceType: "manual",
          lines: lines
            .filter((l) => l.accountId && (l.debit || l.credit))
            .map((l) => ({
              accountId: Number(l.accountId),
              debit: l.debit || "0",
              credit: l.credit || "0",
              description: l.description,
            })),
        },
        propertyId,
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إنشاء القيد" : "Entry created");
      setOpen(false);
      setLines([{ ...emptyLine }, { ...emptyLine }]);
      setDescriptionAr("");
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  const postMutation = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/accounting/entries/${id}/post`, "POST", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم ترحيل القيد" : "Entry posted");
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  const reverseMutation = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/accounting/entries/${id}/reverse`, "POST", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم إنشاء القيد العكسي" : "Reversing entry created");
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) =>
      apiSend(`/api/accounting/entries/${id}`, "DELETE", {}, propertyId),
    onSuccess: () => {
      toast.success(ar ? "تم حذف المسودة" : "Draft deleted");
      queryClient.invalidateQueries({ queryKey: ["accounting"] });
    },
    onError: (err) => showApiError(err),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={pageName("accounting", ar)}
        subtitle={
          ar
            ? "القيود اليومية وميزان المراجعة وقائمة الأرباح والخسائر."
            : "Journal entries, trial balance and profit and loss."
        }
        actions={
          <div className="flex items-center gap-2">
            {can("accounting", "export") && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const response = await fetch(
                    `${getApiBaseUrl()}/api/accounting/entries/export.csv?propertyId=${propertyId}&period=${period}`,
                    { credentials: "include" },
                  );
                  if (!response.ok) {
                    toast.error(ar ? "فشل التنزيل" : "Download failed");
                    return;
                  }
                  const blob = await response.blob();
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `journal-${period}.csv`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download className="me-2 h-4 w-4" />
                {ar ? "تصدير دفتر اليومية" : "Export journal"}
              </Button>
            )}
            <Input
              type="month"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="w-40"
            />
            {can("accounting", "create") && (
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="me-2 h-4 w-4" />
                {ar ? "قيد جديد" : "New entry"}
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={ar ? "الحسابات" : "Accounts"}
          value={String(summary?.accounts.total ?? 0)}
          icon={BookOpen}
        />
        <KpiCard
          label={ar ? "مسودات" : "Drafts"}
          value={String(summary?.entries.drafts ?? 0)}
          icon={Scale}
        />
        <KpiCard
          label={ar ? "مُرحَّل هذا الشهر" : "Posted this month"}
          value={String(summary?.entries.postedThisMonth ?? 0)}
          icon={BadgeCheck}
        />
        <KpiCard
          label={ar ? "صافي الربح" : "Net"}
          value={money(
            (summary?.byType.revenue ?? 0) - (summary?.byType.expense ?? 0),
          )}
          icon={TrendingUp}
          tone={summary?.balanced ? "default" : "alert"}
        />
      </div>

      <div className="flex gap-2">
        {(
          [
            ["entries", ar ? "القيود" : "Entries"],
            ["trial", ar ? "ميزان المراجعة" : "Trial balance"],
            ["pnl", ar ? "الأرباح والخسائر" : "Profit & loss"],
            ["periods", ar ? "الفترات والضريبة" : "Periods & VAT"],
            ["refusals", ar ? "قيود مرفوضة" : "Refused postings"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={tab === key ? "default" : "outline"}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {tab === "entries" && (
        <TableShell
          toolbar={
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute start-2 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={
                    ar
                      ? "ابحث برقم القيد أو البيان"
                      : "Search entry no. or description"
                  }
                  className="w-64 ps-8"
                />
              </div>
              <span className="ms-auto text-xs text-muted-foreground">
                {ar ? `${entriesTotal} قيد` : `${entriesTotal} entries`}
              </span>
            </>
          }
          loading={entriesQuery.isLoading}
          isEmpty={entries.length === 0}
          footer={
            <DataPagination
              total={entriesTotal}
              pageSize={pageSize}
              currentPage={page}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          }
          empty={
            <EmptyState
              title={
                debouncedSearch
                  ? ar
                    ? "لا توجد قيود مطابقة"
                    : "No matching entries"
                  : ar
                    ? "لا توجد قيود في هذا الشهر"
                    : "No entries in this month"
              }
              description={
                ar
                  ? "أنشئ قيداً يدوياً، أو انتظر قيود المطعم والمشتريات والرواتب."
                  : "Create a manual entry, or wait for the restaurant, procurement and payroll postings."
              }
            />
          }
        >
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="p-3 text-start w-36">
                  {ar ? "رقم القيد" : "Entry no."}
                </th>
                <th className="p-3 text-start w-28">
                  {ar ? "التاريخ" : "Date"}
                </th>
                <th className="p-3 text-start">
                  {ar ? "البيان" : "Description"}
                </th>
                <th className="p-3 text-start w-28">
                  {ar ? "المصدر" : "Source"}
                </th>
                <th className="p-3 text-start w-28">{ar ? "مدين" : "Debit"}</th>
                <th className="p-3 text-start w-28">
                  {ar ? "دائن" : "Credit"}
                </th>
                <th className="p-3 text-start w-24">
                  {ar ? "الحالة" : "Status"}
                </th>
                <th className="p-3 text-end w-40" />
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <Fragment key={entry.id}>
                  <tr className="border-t border-border hover:bg-muted/40">
                    <td className="p-3 font-mono text-[12px]">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 hover:text-primary"
                        title={ar ? "عرض سطور القيد" : "Show the entry's lines"}
                        onClick={() =>
                          setOpenEntryId(
                            openEntryId === entry.id ? null : entry.id,
                          )
                        }
                      >
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${openEntryId === entry.id ? "rotate-180" : ""}`}
                        />
                        {entry.entryNo}
                      </button>
                    </td>
                    <td className="p-3 tabular-nums">
                      {formatDate(entry.entryDate)}
                    </td>
                    <td className="p-3">
                      {ar
                        ? entry.descriptionAr
                        : entry.descriptionEn || entry.descriptionAr}
                    </td>
                    <td className="p-3 text-sm">
                      {sourceHref(entry) ? (
                        <button
                          type="button"
                          className="underline decoration-dotted underline-offset-4 hover:text-primary"
                          onClick={() => {
                            const href = sourceHref(entry)!;
                            // The router drops a query string on in-app
                            // navigation, so the folio number is handed over
                            // directly and the link still works from outside.
                            const folio = /[?&]folio=(\d+)/.exec(href);
                            if (folio)
                              sessionStorage.setItem("openFolioId", folio[1]);
                            navigate(href.split("?")[0]);
                          }}
                        >
                          {ar
                            ? (SOURCE_TYPES[entry.sourceType]?.ar ??
                              entry.sourceType)
                            : (SOURCE_TYPES[entry.sourceType]?.en ??
                              entry.sourceType)}
                        </button>
                      ) : ar ? (
                        (SOURCE_TYPES[entry.sourceType]?.ar ?? entry.sourceType)
                      ) : (
                        (SOURCE_TYPES[entry.sourceType]?.en ?? entry.sourceType)
                      )}
                    </td>
                    <td className="p-3 tabular-nums">
                      {money(entry.totalDebit)}
                    </td>
                    <td className="p-3 tabular-nums">
                      {money(entry.totalCredit)}
                    </td>
                    <td className="p-3">
                      <StatusChip
                        status={entry.status}
                        label={
                          ar
                            ? (ENTRY_STATUS[entry.status]?.ar ?? entry.status)
                            : (ENTRY_STATUS[entry.status]?.en ?? entry.status)
                        }
                      />
                    </td>
                    <td className="p-3 text-end">
                      <div className="flex justify-end gap-1">
                        {can("accounting", "delete") &&
                          entry.status === "draft" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              disabled={deleteMutation.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    ar
                                      ? `حذف القيد المسودة ${entry.entryNo}؟`
                                      : `Delete draft entry ${entry.entryNo}?`,
                                  )
                                )
                                  deleteMutation.mutate(entry.id);
                              }}
                            >
                              {ar ? "حذف" : "Delete"}
                            </Button>
                          )}
                        {can("accounting", "post") &&
                          entry.status === "draft" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => postMutation.mutate(entry.id)}
                            >
                              {ar ? "ترحيل" : "Post"}
                            </Button>
                          )}
                        {can("accounting", "reverse") &&
                          entry.status === "posted" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => reverseMutation.mutate(entry.id)}
                            >
                              <RotateCcw className="me-1 h-4 w-4" />
                              {ar ? "عكس" : "Reverse"}
                            </Button>
                          )}
                      </div>
                    </td>
                  </tr>
                  {openEntryId === entry.id && (
                    <tr className="border-t border-border/60 bg-muted/20">
                      <td colSpan={8} className="p-0">
                        {entryDetailQuery.isLoading ? (
                          <div className="px-6 py-3 text-xs text-muted-foreground">
                            {ar
                              ? "جاري تحميل السطور..."
                              : "Loading the lines..."}
                          </div>
                        ) : entryDetailQuery.isError ? (
                          <div className="px-6 py-3 text-xs text-destructive">
                            {ar
                              ? "تعذّر تحميل سطور القيد."
                              : "Could not load the entry's lines."}
                          </div>
                        ) : (
                          <table className="w-full text-[12px]">
                            <thead className="text-muted-foreground">
                              <tr>
                                <th className="p-2 ps-6 text-start w-24">
                                  {ar ? "الحساب" : "Account"}
                                </th>
                                <th className="p-2 text-start">
                                  {ar ? "البيان" : "Description"}
                                </th>
                                <th className="p-2 text-start w-32">
                                  {ar ? "مركز التكلفة" : "Cost centre"}
                                </th>
                                <th className="p-2 text-end w-28">
                                  {ar ? "مدين" : "Debit"}
                                </th>
                                <th className="p-2 text-end w-28">
                                  {ar ? "دائن" : "Credit"}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(entryDetailQuery.data?.data?.lines ?? []).map(
                                (line) => (
                                  <tr
                                    key={line.id}
                                    className="border-t border-border/40"
                                  >
                                    <td className="p-2 ps-6 font-mono">
                                      <Link
                                        href={`/${propertySlug || "all"}/accounting/accounts/${line.accountId}`}
                                        className="underline decoration-dotted underline-offset-4 hover:text-primary"
                                      >
                                        {line.accountCode}
                                      </Link>
                                    </td>
                                    <td className="p-2">
                                      {line.description ||
                                        (ar ? line.accountNameAr : "")}
                                    </td>
                                    <td className="p-2 text-muted-foreground">
                                      {line.costCenter || "—"}
                                    </td>
                                    <td className="p-2 text-end tabular-nums">
                                      {money(line.debit)}
                                    </td>
                                    <td className="p-2 text-end tabular-nums">
                                      {money(line.credit)}
                                    </td>
                                  </tr>
                                ),
                              )}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </TableShell>
      )}

      {tab === "trial" && (
        <TableShell
          loading={trialQuery.isLoading}
          isEmpty={(trialQuery.data?.data.rows ?? []).length === 0}
        >
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
                <th className="p-3 text-start">{ar ? "الحساب" : "Account"}</th>
                <th className="p-3 text-start w-32">{ar ? "النوع" : "Type"}</th>
                <th className="p-3 text-start w-32">{ar ? "مدين" : "Debit"}</th>
                <th className="p-3 text-start w-32">
                  {ar ? "دائن" : "Credit"}
                </th>
              </tr>
            </thead>
            <tbody>
              {(trialQuery.data?.data.rows ?? []).map((row) => (
                <tr key={row.accountId} className="border-t border-border">
                  <td className="p-3 font-mono text-[12px]">{row.code}</td>
                  <td className="p-3">{row.nameAr}</td>
                  <td className="p-3 text-sm">
                    {ar
                      ? (ACCOUNT_TYPES[row.accountType]?.ar ?? row.accountType)
                      : (ACCOUNT_TYPES[row.accountType]?.en ?? row.accountType)}
                  </td>
                  <td className="p-3 tabular-nums">{money(row.debit)}</td>
                  <td className="p-3 tabular-nums">{money(row.credit)}</td>
                </tr>
              ))}
              <tr className="border-t border-border bg-muted/40 font-medium">
                <td className="p-3" colSpan={3}>
                  {ar ? "الإجمالي" : "Total"}
                </td>
                <td className="p-3 tabular-nums">
                  {money(trialQuery.data?.data.totals.debit ?? 0)}
                </td>
                <td className="p-3 tabular-nums">
                  {money(trialQuery.data?.data.totals.credit ?? 0)}
                </td>
              </tr>
            </tbody>
          </table>
        </TableShell>
      )}

      {tab === "pnl" && (
        <TableShell
          loading={pnlQuery.isLoading}
          isEmpty={(pnlQuery.data?.data.rows ?? []).length === 0}
        >
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="p-3 text-start w-24">{ar ? "الكود" : "Code"}</th>
                <th className="p-3 text-start">{ar ? "الحساب" : "Account"}</th>
                <th className="p-3 text-start w-32">{ar ? "النوع" : "Type"}</th>
                <th className="p-3 text-start w-32">
                  {ar ? "المبلغ" : "Amount"}
                </th>
              </tr>
            </thead>
            <tbody>
              {(pnlQuery.data?.data.rows ?? []).map((row) => {
                const amount =
                  row.accountType === "revenue"
                    ? row.credit - row.debit
                    : row.debit - row.credit;
                return (
                  <tr key={row.accountId} className="border-t border-border">
                    <td className="p-3 font-mono text-[12px]">{row.code}</td>
                    <td className="p-3">{row.nameAr}</td>
                    <td className="p-3 text-sm">
                      {ar
                        ? (ACCOUNT_TYPES[row.accountType]?.ar ??
                          row.accountType)
                        : (ACCOUNT_TYPES[row.accountType]?.en ??
                          row.accountType)}
                    </td>
                    <td className="p-3 tabular-nums">{money(amount)}</td>
                  </tr>
                );
              })}
              <tr className="border-t border-border bg-muted/40 font-medium">
                <td className="p-3" colSpan={3}>
                  {ar ? "صافي الربح" : "Net"}
                </td>
                <td className="p-3 tabular-nums">
                  {money(pnlQuery.data?.data.totals.net ?? 0)}
                </td>
              </tr>
            </tbody>
          </table>
        </TableShell>
      )}

      {tab === "refusals" && (
        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border p-3">
            <div>
              <h2 className="text-[14px] font-semibold">
                {ar ? "قيود مرفوضة" : "Refused postings"}
              </h2>
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                {ar
                  ? "سجلات حُفظت ولم يدخل قيدها الدفتر: شهر مغلق أو حساب ناقص. ما رُحِّل بعد ذلك يظهر بالقيد الذي غطّاه، وما لم يُرحَّل بعد يبقى قابلًا للترحيل."
                  : "Records that saved while their entry was refused - a closed month or a missing account. A line posted since shows the entry that covers it; the rest can be posted from here."}
              </p>
            </div>
            <span className="text-[11.5px] text-muted-foreground">
              {refusalsQuery.isLoading
                ? "…"
                : (refusalsQuery.data?.data.length ?? 0)}
            </span>
          </div>
          <table className="w-full text-[13px]">
            <thead className="bg-muted/60 text-[10.5px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="p-3 text-start w-36">{ar ? "الوقت" : "When"}</th>
                <th className="p-3 text-start w-36">
                  {ar ? "الوحدة" : "Module"}
                </th>
                <th className="p-3 text-start">{ar ? "الإجراء" : "Action"}</th>
                <th className="p-3 text-start">{ar ? "السبب" : "Reason"}</th>
                <th className="p-3 text-start w-28">{ar ? "بواسطة" : "By"}</th>
                <th className="p-3 text-end w-32" />
              </tr>
            </thead>
            <tbody>
              {refusalsQuery.isLoading && (
                <tr>
                  <td
                    colSpan={6}
                    className="p-4 text-[12.5px] text-muted-foreground"
                  >
                    {ar ? "جارٍ تحميل السجل…" : "Loading the log…"}
                  </td>
                </tr>
              )}
              {!refusalsQuery.isLoading &&
                (refusalsQuery.data?.data ?? []).length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="p-4 text-[12.5px] text-muted-foreground"
                    >
                      {ar
                        ? "لا توجد قيود مرفوضة. كل ما حُفظ وصل إلى الدفتر."
                        : "Nothing was refused. Everything that saved reached the books."}
                    </td>
                  </tr>
                )}
              {refusalsQuery.isError && (
                <tr>
                  <td
                    colSpan={6}
                    className="p-4 text-[12.5px] text-destructive"
                  >
                    {ar
                      ? "تعذّر تحميل سجل القيود المرفوضة."
                      : "Could not load the refused-postings log."}
                  </td>
                </tr>
              )}
              {(refusalsQuery.data?.data ?? []).map((row) => {
                const [modEn, modAr] = MODULE_LABELS[row.module] ?? [
                  row.module,
                  row.module,
                ];
                return (
                  <tr key={row.id} className="border-t border-border/70">
                    <td className="p-3 text-xs tabular-nums">
                      {row.timestamp
                        ? new Date(row.timestamp).toLocaleString("en-GB")
                        : "—"}
                    </td>
                    <td className="p-3">{ar ? modAr : modEn}</td>
                    <td className="p-3">{row.action}</td>
                    <td className="p-3 text-muted-foreground">
                      {String(row.details ?? "").replace(/^not posted:\s*/, "")}
                    </td>
                    <td className="p-3 text-xs">{row.username || "—"}</td>
                    <td className="p-3 text-end">
                      {row.postedEntryNo ? (
                        <span className="text-[11.5px] text-muted-foreground">
                          {ar
                            ? `مُرحَّل بالقيد ${row.postedEntryNo}`
                            : `Posted as ${row.postedEntryNo}`}
                        </span>
                      ) : (
                        REPOSTABLE_MODULES.has(row.module) &&
                        can("accounting", "repost") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={repostMutation.isPending}
                            onClick={() => repostMutation.mutate(row.id)}
                          >
                            {ar ? "ترحيل" : "Repost"}
                          </Button>
                        )
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === "periods" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <KpiCard
              label={ar ? "ضريبة المخرجات" : "Output VAT"}
              value={money(vatQuery.data?.data.outputVat ?? 0)}
              icon={TrendingUp}
            />
            <KpiCard
              label={ar ? "ضريبة المدخلات" : "Input VAT"}
              value={money(vatQuery.data?.data.inputVat ?? 0)}
              icon={Scale}
            />
            <KpiCard
              label={
                vatQuery.data?.data.due
                  ? ar
                    ? "مستحق للمصلحة"
                    : "Due to the authority"
                  : ar
                    ? "مستحق الاسترداد"
                    : "Reclaimable"
              }
              value={money(Math.abs(vatQuery.data?.data.net ?? 0))}
              icon={BadgeCheck}
              tone={vatQuery.data?.data.due ? "alert" : "default"}
            />
          </div>

          {/* Which taxes the return was built from, with the account each one
              posts to: the figure can be read back to its rate and account
              instead of being a number nobody can trace. */}
          {(vatQuery.data?.data.taxes ?? []).length > 0 && (
            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border p-3 text-[13.5px] font-semibold">
                {ar
                  ? "الضرائب المستخدمة في الإقرار"
                  : "Taxes behind the return"}
              </div>
              <table className="w-full text-[12.5px]">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-start">{ar ? "الضريبة" : "Tax"}</th>
                    <th className="p-2 text-start">{ar ? "النوع" : "Scope"}</th>
                    <th className="p-2 text-start">{ar ? "النسبة" : "Rate"}</th>
                    <th className="p-2 text-start">
                      {ar ? "الحساب" : "Account"}
                    </th>
                    <th className="p-2 text-end">{ar ? "المبلغ" : "Amount"}</th>
                  </tr>
                </thead>
                <tbody>
                  {(vatQuery.data?.data.taxes ?? []).map((tax) => (
                    <tr
                      key={`${tax.code}-${tax.scope}`}
                      className="border-t border-border/70"
                    >
                      <td className="p-2">
                        {ar ? tax.nameAr : tax.nameEn || tax.nameAr}
                      </td>
                      <td className="p-2">
                        {tax.scope === "purchase"
                          ? ar
                            ? "مشتريات"
                            : "Purchases"
                          : ar
                            ? "مبيعات"
                            : "Sales"}
                      </td>
                      <td className="p-2 tabular-nums">{tax.rate}%</td>
                      <td className="p-2 font-mono">{tax.accountCode}</td>
                      <td className="p-2 text-end tabular-nums">
                        {money(tax.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            {ar
              ? "إغلاق شهر يقفل معه كل الشهور التي قبله، وإعادة الفتح تبدأ من آخر شهر مغلق."
              : "Closing a month closes every month before it, and reopening starts from the last closed month."}
          </p>

          <TableShell
            loading={periodsQuery.isLoading}
            isEmpty={(periodsQuery.data?.data ?? []).length === 0}
            empty={
              <EmptyState
                title={ar ? "لا توجد فترات بعد" : "No periods yet"}
                description={
                  ar
                    ? "تظهر الفترة هنا بعد أول قيد مسجّل فيها."
                    : "A month appears here once it has an entry."
                }
              />
            }
          >
            <table className="w-full text-[13px]">
              <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="p-3 text-start w-28">
                    {ar ? "الفترة" : "Period"}
                  </th>
                  <th className="p-3 text-start w-24">
                    {ar ? "القيود" : "Entries"}
                  </th>
                  <th className="p-3 text-start w-24">
                    {ar ? "مسودات" : "Drafts"}
                  </th>
                  <th className="p-3 text-start w-24">
                    {ar ? "الحالة" : "Status"}
                  </th>
                  <th className="p-3 text-start">
                    {ar ? "أغلقتها" : "Closed by"}
                  </th>
                  <th className="p-3 text-end w-40" />
                </tr>
              </thead>
              <tbody>
                {(periodsQuery.data?.data ?? []).map((row) => (
                  <tr key={row.period} className="border-t border-border">
                    <td className="p-3 font-mono text-[12px]">{row.period}</td>
                    <td className="p-3 tabular-nums">{row.entries}</td>
                    <td className="p-3 tabular-nums">{row.drafts}</td>
                    <td className="p-3">
                      <StatusChip
                        status={
                          row.status === "closed" ? "approved" : "pending"
                        }
                        label={
                          row.status === "closed"
                            ? ar
                              ? "مغلقة"
                              : "Closed"
                            : ar
                              ? "مفتوحة"
                              : "Open"
                        }
                      />
                    </td>
                    <td className="p-3 text-sm">{row.closedBy || "—"}</td>
                    <td className="p-3 text-end">
                      {can(
                        "accounting",
                        row.status === "closed"
                          ? "reopen_period"
                          : "close_period",
                      ) &&
                        (row.reopenFirst ? (
                          <span className="text-xs text-muted-foreground">
                            {ar
                              ? `افتح ${row.reopenFirst} أولاً`
                              : `Reopen ${row.reopenFirst} first`}
                          </span>
                        ) : row.status === "closed" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setReopenTarget(row.period);
                              setReopenReason("");
                            }}
                          >
                            {ar ? "إعادة فتح" : "Reopen"}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => closePeriod.mutate(row.period)}
                          >
                            {ar ? "إغلاق" : "Close"}
                          </Button>
                        ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </div>
      )}

      <Dialog
        open={reopenTarget !== null}
        onOpenChange={(next) => {
          if (!next) {
            setReopenTarget(null);
            setReopenReason("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {ar
                ? `إعادة فتح الفترة ${reopenTarget ?? ""}`
                : `Reopen period ${reopenTarget ?? ""}`}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "الفترة المغلقة تمنع أي قيد جديد. اكتب سبب إعادة الفتح ليُسجَّل في سجل الحركة."
                : "A closed period refuses new entries. Say why it is being reopened; the reason is kept in the activity log."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label>{ar ? "السبب" : "Reason"}</Label>
            <Input
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder={
                ar
                  ? "مثال: فاتورة مورد وصلت متأخرة"
                  : "e.g. a supplier invoice arrived late"
              }
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              onClick={() => {
                setReopenTarget(null);
                setReopenReason("");
              }}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              disabled={!reopenReason.trim() || reopenPeriod.isPending}
              onClick={() =>
                reopenTarget &&
                reopenPeriod.mutate({
                  period: reopenTarget,
                  reason: reopenReason.trim(),
                })
              }
            >
              {ar ? "إعادة الفتح" : "Reopen period"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{ar ? "قيد جديد" : "New journal entry"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{ar ? "التاريخ" : "Date"}</Label>
              <Input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
              />
            </div>
            <div>
              <Label>{ar ? "البيان" : "Description"}</Label>
              <Input
                value={descriptionAr}
                onChange={(e) => setDescriptionAr(e.target.value)}
              />
            </div>
          </div>
          <div className="mt-3 space-y-2">
            {lines.map((line, index) => (
              <div key={index} className="grid grid-cols-12 gap-2">
                <select
                  value={line.accountId}
                  onChange={(e) =>
                    setLines(
                      lines.map((l, i) =>
                        i === index ? { ...l, accountId: e.target.value } : l,
                      ),
                    )
                  }
                  className="col-span-5 h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">
                    {ar ? "اختر الحساب" : "Select account"}
                  </option>
                  {postable.map((account) => (
                    <option key={account.id} value={String(account.id)}>
                      {account.code} ·{" "}
                      {ar ? account.nameAr : account.nameEn || account.nameAr}
                    </option>
                  ))}
                </select>
                <Input
                  className="col-span-3"
                  type="number"
                  placeholder={ar ? "مدين" : "Debit"}
                  value={line.debit}
                  onChange={(e) =>
                    setLines(
                      lines.map((l, i) =>
                        i === index
                          ? { ...l, debit: e.target.value, credit: "" }
                          : l,
                      ),
                    )
                  }
                />
                <Input
                  className="col-span-3"
                  type="number"
                  placeholder={ar ? "دائن" : "Credit"}
                  value={line.credit}
                  onChange={(e) =>
                    setLines(
                      lines.map((l, i) =>
                        i === index
                          ? { ...l, credit: e.target.value, debit: "" }
                          : l,
                      ),
                    )
                  }
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="col-span-1"
                  onClick={() => setLines(lines.filter((_, i) => i !== index))}
                >
                  ×
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLines([...lines, { ...emptyLine }])}
              >
                <Plus className="me-1 h-4 w-4" />
                {ar ? "سطر" : "Line"}
              </Button>
              <span
                className={
                  Math.abs(difference) < 0.01
                    ? "text-sm text-status-approved-text"
                    : "text-sm text-destructive"
                }
              >
                {ar ? "الفرق" : "Difference"}: {money(difference)}
              </span>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={
                createMutation.isPending || Math.abs(difference) >= 0.01
              }
            >
              {ar ? "حفظ كمسودة" : "Save as draft"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
