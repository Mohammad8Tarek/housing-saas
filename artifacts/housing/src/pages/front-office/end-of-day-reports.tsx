import { pageName } from "@/config/page-names";
import { useCallback, useState } from "react";
import { Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TableSkeleton } from "@/components/ui/page-states";
import { PermissionGate } from "@/components/ui/permission-gate";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { toast } from "sonner";
import {
  Breadcrumb,
  ChipsBar,
  EmptySearch,
  Field,
  SearchPanel,
  TitleBar,
  formatDay,
} from "@/components/opera/OperaShell";
import { NoPropertyCard, money, useFrontOffice } from "./shared";

import { showApiError } from "@/lib/api-error";
/**
 * End of Day Reports: the reports each close leaves behind, with Opera's
 * lifecycle (Not Processed, Filed, Sent). Trial Balance and Guest Balance
 * Snapshot describe the day as it closed, so they cannot be regenerated.
 */

type Report = {
  id: number;
  businessDate: string;
  kind: string;
  name: string;
  status: "not_processed" | "filed" | "sent";
  generatedAt: string;
  generatedBy: string | null;
  filedAt: string | null;
  filedBy: string | null;
  sentAt: string | null;
};

const STATUSES: Array<{ value: Report["status"]; en: string; ar: string }> = [
  { value: "filed", en: "Filed", ar: "مؤرشف" },
  { value: "sent", en: "Sent", ar: "مُرسل" },
  { value: "not_processed", en: "Not Processed", ar: "لم يُعالج" },
];

export default function EndOfDayReports() {
  const { ar, propertyId, api } = useFrontOffice();
  const { propertySlug, activeProperty } = useProperty();
  const { can } = usePermission();
  const canEdit = can("front_office", "edit");
  const base = `/${propertySlug || "all"}`;

  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState<Record<string, boolean>>({});
  const [applied, setApplied] = useState<{
    date: string;
    name: string;
    status: string[];
  } | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    date: string;
    reports: Report[];
  } | null>(null);
  const [open, setOpen] = useState<{ report: Report; data: any } | null>(null);

  const run = useCallback(
    async (f: { date: string; name: string; status: string[] }) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams();
        if (f.date) qs.set("date", f.date);
        if (f.name) qs.set("name", f.name);
        if (f.status.length) qs.set("status", f.status.join(","));
        const res = await api(
          `/api/front-office/end-of-day/reports?${qs.toString()}`,
        );
        const body = await res.json();
        if (!res.ok)
          throw new Error(body?.error || "Failed to load the reports");
        setResult(body);
      } catch (err: any) {
        setResult(null);
        showApiError(err, "Failed to load the reports");
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const search = () => {
    const f = {
      date,
      name,
      status: STATUSES.filter((s) => status[s.value]).map((s) => s.value),
    };
    setApplied(f);
    setCollapsed(true);
    void run(f);
  };

  const view = async (r: Report) => {
    try {
      const res = await api(`/api/front-office/end-of-day/reports/${r.id}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Failed to load the report");
      setOpen({ report: r, data: body.data });
    } catch (err: any) {
      showApiError(err, "Failed to load the report");
    }
  };

  const file = async (r: Report) => {
    try {
      const res = await api(
        `/api/front-office/end-of-day/reports/${r.id}/file`,
        { method: "POST", body: "{}" },
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Failed to file the report");
      toast.success(ar ? "تمت أرشفة التقرير" : "Report filed");
      if (applied) await run(applied);
    } catch (err: any) {
      showApiError(err, "Failed to file the report");
    }
  };

  if (!propertyId) return <NoPropertyCard ar={ar} />;
  const label =
    (activeProperty as any)?.code || (activeProperty as any)?.name || "—";
  const statusLabel = (s: Report["status"]) => {
    const x = STATUSES.find((v) => v.value === s);
    return x ? (ar ? x.ar : x.en) : s;
  };

  const chips = applied
    ? [
        { label: ar ? "الفندق" : "Property", value: label },
        {
          label: ar ? "التاريخ" : "Date",
          value: result
            ? formatDay(result.date, ar)
            : applied.date
              ? formatDay(applied.date, ar)
              : "—",
        },
        ...(applied.name
          ? [{ label: ar ? "الاسم" : "Name", value: applied.name }]
          : []),
        ...(applied.status.length
          ? [
              {
                label: ar ? "الحالة" : "Status",
                value: applied.status
                  .map((s) => statusLabel(s as Report["status"]))
                  .join(", "),
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="space-y-4 p-4 md:p-6" dir={ar ? "rtl" : "ltr"}>
      <Breadcrumb
        items={[
          {
            label: ar ? "لوحة القيادة" : "Dashboard",
            href: `${base}/dashboard`,
          },
          { label: ar ? "المالية" : "Financials" },
          { label: pageName("endOfDayReports", ar) },
        ]}
      />
      <TitleBar
        title={pageName("endOfDayReports", ar)}
        ar={ar}
        helpText={
          ar
            ? "كل إغلاق يوم ينتج تقريرين: ميزان المراجعة ولقطة أرصدة المقيمين. الحالة: لم يُعالج، مؤرشف، مُرسل."
            : "Every day close produces two reports: Trial Balance and Guest Balance Snapshot. Status is Not Processed, Filed or Sent."
        }
        iWantTo={[
          {
            label: pageName("endOfDay", ar),
            href: `${base}/front-office/end-of-day`,
          },
        ]}
      />

      <div className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          {ar
            ? "ميزان المراجعة ولقطة أرصدة المقيمين لا يمكن إعادة إنشائهما. يصفان اليوم كما أُغلق."
            : "Trial Balance and Guest Balance Snapshot cannot be regenerated. They describe the day as it closed."}
        </span>
      </div>

      {applied && collapsed ? (
        <ChipsBar
          chips={chips}
          ar={ar}
          onModify={() => setCollapsed(false)}
          onSearch={search}
        />
      ) : (
        <SearchPanel
          title={ar ? "بحث" : "Search"}
          ar={ar}
          collapsed={false}
          onToggle={() => applied && setCollapsed(true)}
          columns={[
            <>
              <Field label={ar ? "الفندق" : "Property"} required>
                <select
                  disabled
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                >
                  <option>{label}</option>
                </select>
              </Field>
              <Field
                label={
                  ar
                    ? "التاريخ (الافتراضي: اليوم السابق)"
                    : "Date (defaults to the previous day)"
                }
                required
              >
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-8 text-xs"
                />
              </Field>
            </>,
            <Field key="n" label={ar ? "الاسم" : "Name"}>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={ar ? "اسم التقرير" : "Report"}
                className="h-8 text-xs"
              />
            </Field>,
            <div key="s" className="space-y-1.5 pt-1">
              <span className="text-xs text-muted-foreground">
                {ar ? "الحالة" : "Status"}
              </span>
              {STATUSES.map((s) => (
                <label
                  key={s.value}
                  className="flex items-center gap-2 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={!!status[s.value]}
                    onChange={(e) =>
                      setStatus((v) => ({ ...v, [s.value]: e.target.checked }))
                    }
                  />
                  {ar ? s.ar : s.en}
                </label>
              ))}
            </div>,
          ]}
          onReset={() => {
            setDate("");
            setName("");
            setStatus({});
            setApplied(null);
            setResult(null);
          }}
          onSearch={search}
          searching={loading}
        />
      )}

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-4">
              <TableSkeleton rows={3} columns={5} />
            </div>
          ) : !result ? (
            <EmptySearch
              title={
                ar ? "لا توجد نتائج بحث بعد" : "You have no search results yet"
              }
              hint={
                ar
                  ? "اضغط بحث لعرض تقارير اليوم السابق، أو اختر تاريخاً."
                  : "Press Search to list the previous day's reports, or pick a date."
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{ar ? "اسم التقرير" : "Report"}</TableHead>
                  <TableHead>{ar ? "يوم العمل" : "Business Date"}</TableHead>
                  <TableHead>{ar ? "أُنشئ في" : "Generated"}</TableHead>
                  <TableHead>{ar ? "الحالة" : "Status"}</TableHead>
                  <TableHead>{ar ? "أريد أن…" : "I Want To…"}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.reports.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      {ar
                        ? "لا توجد تقارير لهذا اليوم. تُنشأ التقارير عند إغلاق اليوم."
                        : "No reports for this day. Reports are created when a day is closed."}
                    </TableCell>
                  </TableRow>
                ) : (
                  result.reports.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.name}</TableCell>
                      <TableCell className="tabular-nums">
                        {formatDay(r.businessDate, ar)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs tabular-nums">
                        {String(r.generatedAt).slice(0, 16).replace("T", " ")}
                        {r.generatedBy ? ` · ${r.generatedBy}` : ""}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs">
                          {statusLabel(r.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="space-x-3 rtl:space-x-reverse">
                        <button
                          type="button"
                          className="text-xs text-primary underline"
                          onClick={() => void view(r)}
                        >
                          {ar ? "عرض" : "View"}
                        </button>
                        {r.status === "not_processed" && (
                          <PermissionGate
                            anyPermission={[["front_office", "edit"]]}
                          >
                            <button
                              type="button"
                              disabled={!canEdit}
                              className="text-xs text-primary underline"
                              onClick={() => void file(r)}
                            >
                              {ar ? "أرشفة" : "File"}
                            </button>
                          </PermissionGate>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
        {result && (
          <div className="border-t p-3 text-xs text-muted-foreground">
            {result.reports.length === 1
              ? ar
                ? "نتيجة واحدة فقط"
                : "Only 1 result"
              : `${result.reports.length} ${ar ? "نتيجة" : "results"}`}
          </div>
        )}
      </Card>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-w-lg" dir={ar ? "rtl" : "ltr"}>
          <DialogHeader>
            <DialogTitle>{open?.report.name}</DialogTitle>
            <DialogDescription>
              {open ? formatDay(open.report.businessDate, ar) : ""}
            </DialogDescription>
          </DialogHeader>
          {open?.report.kind === "trial_balance" && open.data && (
            <div className="space-y-3 text-xs">
              {open.data.trialBalance ? (
                <div>
                  <p className="font-semibold mb-1">
                    {ar
                      ? "ميزان المراجعة من الدفاتر"
                      : "Trial balance from the ledger"}
                  </p>
                  {(open.data.trialBalance.rows ?? []).length === 0 ? (
                    <p className="py-2 text-muted-foreground">
                      {ar
                        ? "لا توجد قيود مرحّلة في هذا اليوم"
                        : "No posted entries on this day"}
                    </p>
                  ) : (
                    <div className="max-h-64 overflow-y-auto">
                      <table className="w-full">
                        <thead className="text-muted-foreground">
                          <tr>
                            <th className="text-start font-medium">
                              {ar ? "الحساب" : "Account"}
                            </th>
                            <th className="text-end font-medium">
                              {ar ? "مدين" : "Debit"}
                            </th>
                            <th className="text-end font-medium">
                              {ar ? "دائن" : "Credit"}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(
                            open.data.trialBalance.rows as Array<{
                              accountCode: string;
                              accountName: string;
                              debit: number;
                              credit: number;
                            }>
                          ).map((row) => (
                            <tr key={row.accountCode} className="border-b">
                              <td className="py-1">
                                <span className="font-mono">
                                  {row.accountCode}
                                </span>
                                {row.accountName ? ` · ${row.accountName}` : ""}
                              </td>
                              <td className="py-1 text-end tabular-nums">
                                {row.debit ? money(row.debit) : "—"}
                              </td>
                              <td className="py-1 text-end tabular-nums">
                                {row.credit ? money(row.credit) : "—"}
                              </td>
                            </tr>
                          ))}
                          <tr className="font-semibold">
                            <td className="py-1">
                              {ar ? "الإجمالي" : "Total"}
                            </td>
                            <td className="py-1 text-end tabular-nums">
                              {money(open.data.trialBalance.totalDebit)}
                            </td>
                            <td className="py-1 text-end tabular-nums">
                              {money(open.data.trialBalance.totalCredit)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                      {!open.data.trialBalance.balanced && (
                        <p className="mt-1 text-amber-600">
                          {ar
                            ? "الميزان غير متوازن — راجع القيود"
                            : "The balance does not balance - check the entries"}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
              {(open.data.folioTotals ?? open.data.totals) && (
                <div>
                  <p className="font-semibold mb-1">
                    {ar ? "حركة الاستقبال" : "Front office movement"}
                  </p>
                  {[
                    [
                      ar ? "الإيراد" : "Revenue",
                      (open.data.folioTotals ?? open.data.totals).revenue,
                    ],
                    [
                      ar ? "الضريبة" : "Tax",
                      (open.data.folioTotals ?? open.data.totals).tax,
                    ],
                    [
                      ar ? "المدفوعات" : "Payments",
                      (open.data.folioTotals ?? open.data.totals).payments,
                    ],
                    [
                      ar ? "التسويات" : "Adjustments",
                      (open.data.folioTotals ?? open.data.totals).adjustments,
                    ],
                  ].map(([l, v]) => (
                    <div
                      key={String(l)}
                      className="flex justify-between border-b py-1"
                    >
                      <span>{l}</span>
                      <span className="tabular-nums">{money(Number(v))}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {open?.report.kind === "guest_balance_snapshot" && (
            <div className="max-h-72 space-y-1 overflow-y-auto text-xs">
              {(open.data?.folios ?? []).length === 0 ? (
                <p className="py-4 text-center text-muted-foreground">
                  {ar ? "لا حسابات مفتوحة" : "No open folios"}
                </p>
              ) : (
                (
                  open.data.folios as Array<{
                    id: number;
                    guestName: string;
                    balance: number;
                  }>
                ).map((f) => (
                  <div
                    key={f.id}
                    className="flex justify-between border-b py-1"
                  >
                    <span>
                      <span className="font-mono text-xs text-muted-foreground">
                        #{f.id}
                      </span>{" "}
                      {f.guestName}
                    </span>
                    <span className="tabular-nums">{money(f.balance)}</span>
                  </div>
                ))
              )}
            </div>
          )}
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setOpen(null)}>
              {ar ? "إغلاق" : "Close"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
