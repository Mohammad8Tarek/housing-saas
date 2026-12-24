import { pageName } from "@/config/page-names";
import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PermissionGate } from "@/components/ui/permission-gate";
import { FormSkeleton, TableSkeleton } from "@/components/ui/page-states";
import { useProperty } from "@/context/PropertyContext";
import { usePermission } from "@/hooks/use-permission";
import { toast } from "sonner";
import { formatDate, formatDateTime } from "@/lib/date-utils";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  SunMedium,
} from "lucide-react";
import {
  deskWord,
  NoPropertyCard,
  ScreenHeader,
  money,
  refusalText,
  useFrontOffice,
} from "./shared";
import type { BusinessDateState, CloseException, EndOfDayRun } from "./shared";

/**
 * Business Date & End of Day — the Opera night audit screen.
 *
 * The current business date and today's totals, the exceptions the desk has to
 * clear, the close itself behind a confirmation dialog, and the run history
 * underneath so a closed day can be audited later.
 */

function isDayBefore(date: string, day: BusinessDateState | null): boolean {
  if (!day) return false;
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10) === day.businessDate;
}

export default function BusinessDateScreen() {
  const { ar, propertyId, api } = useFrontOffice();
  const { propertySlug } = useProperty();
  const { can } = usePermission();
  const canCloseDay = can("front_office", "close_day");

  const [day, setDay] = useState<BusinessDateState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [runs, setRuns] = useState<EndOfDayRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(true);

  const [closing, setClosing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [reopening, setReopening] = useState(false);
  const [lastClose, setLastClose] = useState<{
    closedDate: string;
    businessDate: string;
    exceptions: CloseException[];
    nightsPosted: number;
  } | null>(null);

  const loadDay = useCallback(async () => {
    if (!propertyId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api("/api/front-office/business-date");
      if (!res.ok)
        throw new Error(`Failed to load the business date (${res.status})`);
      setDay(await res.json());
    } catch (err: any) {
      setError(err?.message || "Failed to load the business date");
    } finally {
      setLoading(false);
    }
  }, [api, propertyId]);

  const loadRuns = useCallback(async () => {
    if (!propertyId) return;
    setRunsLoading(true);
    try {
      const res = await api("/api/front-office/end-of-day/runs");
      if (!res.ok) throw new Error("Failed to load the end-of-day history");
      const data = await res.json();
      setRuns(data.runs ?? []);
    } catch {
      setRuns([]);
    } finally {
      setRunsLoading(false);
    }
  }, [api, propertyId]);

  useEffect(() => {
    void loadDay();
  }, [loadDay]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  // Only the day before the current one can come back, and only once.
  const reopenable = runs.find(
    (run) => run.status !== "reopened" && isDayBefore(run.businessDate, day),
  );

  const reopenDay = async () => {
    setReopening(true);
    try {
      const res = await api("/api/front-office/end-of-day/reopen", {
        method: "POST",
        body: JSON.stringify({ reason: reopenReason.trim() }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(
          refusalText(
            data,
            ar,
            ar ? "تعذر إعادة فتح اليوم" : "Could not reopen the day",
          ),
        );
      toast.success(
        ar
          ? `أُعيد فتح ${formatDate(data.businessDate)} وأصبح يوم العمل`
          : `${formatDate(data.businessDate)} is open again and is the business date`,
      );
      setReopenOpen(false);
      setReopenReason("");
      setLastClose(null);
      await Promise.all([loadDay(), loadRuns()]);
    } catch (err: any) {
      toast.error(err?.message);
    } finally {
      setReopening(false);
    }
  };

  const closeDay = async () => {
    setClosing(true);
    try {
      // The server closes a day only after its room charges are posted. Posting
      // is safe to repeat: a night already charged is left alone.
      const audit = await api("/api/front-office/night-audit/post", {
        method: "POST",
        body: "{}",
      });
      const posted = await audit.json();
      if (!audit.ok)
        throw new Error(
          refusalText(posted, ar, "Failed to post the room charges"),
        );
      const res = await api("/api/front-office/end-of-day/close", {
        method: "POST",
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(refusalText(data, ar, "Failed to close the day"));
      setLastClose({
        closedDate: data.closedDate,
        businessDate: data.businessDate,
        exceptions: data.exceptions ?? [],
        nightsPosted: posted.linesPosted ?? 0,
      });
      toast.success(
        ar
          ? `تم إغلاق ${formatDate(data.closedDate)} — يوم العمل الآن ${formatDate(data.businessDate)}`
          : `Closed ${formatDate(data.closedDate)} — business date is now ${formatDate(data.businessDate)}`,
      );
      setConfirmOpen(false);
      await Promise.all([loadDay(), loadRuns()]);
    } catch (err: any) {
      toast.error(err?.message || "Failed to close the day");
    } finally {
      setClosing(false);
    }
  };

  if (!propertyId) return <NoPropertyCard ar={ar} />;

  const errorCount = day?.exceptions.filter(
    (e) => e.severity === "error",
  ).length;
  const warningCount = day?.exceptions.filter(
    (e) => e.severity === "warning",
  ).length;

  return (
    <div className="p-4 md:p-6 space-y-4" dir={ar ? "rtl" : "ltr"}>
      <ScreenHeader
        icon={<CalendarClock className="w-6 h-6 text-primary" />}
        eyebrow={
          ar ? "المكتب الأمامي › يوم العمل" : "Front Office › End of Day"
        }
        title={pageName("businessDate", ar)}
        description={
          ar
            ? "يوم العمل الحالي، إجماليات اليوم، استثناءات الإغلاق، وتاريخ الإغلاقات."
            : "The current business date, today's totals, close exceptions, and the close history."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => {
                void loadDay();
                void loadRuns();
              }}
              disabled={loading}
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? "animate-spin" : ""}`}
              />
              {ar ? "تحديث" : "Refresh"}
            </Button>
            {canCloseDay && reopenable && (
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() => setReopenOpen(true)}
              >
                <RotateCcw className="w-4 h-4" />
                {ar
                  ? `إعادة فتح ${formatDate(reopenable.businessDate)}`
                  : `Reopen ${formatDate(reopenable.businessDate)}`}
              </Button>
            )}
            <PermissionGate anyPermission={[["front_office", "close_day"]]}>
              <Button
                size="sm"
                className="gap-2"
                onClick={() => setConfirmOpen(true)}
                disabled={!canCloseDay || !day || closing}
              >
                <CalendarClock className="w-4 h-4" />
                {ar ? "إغلاق اليوم" : "Close the day"}
              </Button>
            </PermissionGate>
          </>
        }
      />

      {loading ? (
        <FormSkeleton fields={4} />
      ) : error ? (
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-destructive mx-auto" />
            <p className="text-sm">{error}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadDay()}
              className="gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              {ar ? "إعادة المحاولة" : "Retry"}
            </Button>
          </CardContent>
        </Card>
      ) : day ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="border-primary/30 bg-primary/5">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs uppercase tracking-wide">
                  {ar ? "يوم العمل الحالي" : "Current business date"}
                </CardDescription>
                <CardTitle className="text-3xl font-bold tabular-nums">
                  {formatDate(day.businessDate)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-muted-foreground">
                <Badge variant="outline" className="text-xs">
                  {deskWord(day.status, ar)}
                </Badge>
                <p>
                  {day.lastClosedAt
                    ? `${ar ? "آخر إغلاق" : "Last closed"}: ${formatDateTime(day.lastClosedAt)} ${day.lastClosedBy ? `· ${day.lastClosedBy}` : ""}`
                    : ar
                      ? "لم يتم إغلاق يوم بعد"
                      : "No day closed yet"}
                </p>
                <p>
                  {ar
                    ? `${day.openFolios.length} حساب مفتوح`
                    : `${day.openFolios.length} open folio(s)`}
                </p>
              </CardContent>
            </Card>

            <Card className="md:col-span-2">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <SunMedium className="w-4 h-4 text-primary" />
                  {ar ? "إجماليات اليوم" : "Today's totals"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                  {[
                    {
                      label: ar ? "الإيراد" : "Revenue",
                      value: day.totals.revenue,
                    },
                    { label: ar ? "الضريبة" : "Tax", value: day.totals.tax },
                    {
                      label: ar ? "المدفوعات" : "Payments",
                      value: day.totals.payments,
                    },
                    {
                      label: ar ? "التسويات" : "Adjustments",
                      value: day.totals.adjustments,
                    },
                  ].map((t) => (
                    <div key={t.label} className="rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">
                        {t.label}
                      </div>
                      <div className="font-semibold tabular-nums mt-1">
                        {money(t.value)}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2 mt-3 text-xs text-muted-foreground">
                  {Object.entries(day.totals.byMethod ?? {}).map(([m, v]) => (
                    <Badge key={m} variant="secondary" className="text-xs">
                      {deskWord(m.toLowerCase(), ar)}: {money(Number(v))}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {lastClose && (
            <Card className="border-status-approved-text/40 bg-emerald-50/60">
              <CardContent className="py-3 text-xs space-y-1">
                <p className="font-semibold text-status-approved-text">
                  {ar
                    ? `تم إغلاق ${formatDate(lastClose.closedDate)} — يوم العمل الآن ${formatDate(lastClose.businessDate)}`
                    : `Closed ${formatDate(lastClose.closedDate)} — business date is now ${formatDate(lastClose.businessDate)}`}
                </p>
                <p className="text-muted-foreground">
                  {ar
                    ? `تم ترحيل ${lastClose.nightsPosted} حركة ليلة · ${lastClose.exceptions.length} استثناء مسجّل`
                    : `${lastClose.nightsPosted} night charge(s) posted · ${lastClose.exceptions.length} exception(s) recorded`}
                </p>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">
                    {ar ? "استثناءات الإغلاق" : "Close exceptions"}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {ar
                      ? "ما يجب أن يراه المكتب قبل ترحيل اليوم"
                      : "What the desk must see before rolling the day"}
                  </CardDescription>
                </div>
                <Badge
                  variant={day.exceptions.length ? "destructive" : "outline"}
                >
                  {day.exceptions.length}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-2">
                {day.exceptions.length === 0 ? (
                  <div className="flex items-center gap-2 text-sm text-status-approved-text">
                    <CheckCircle2 className="w-4 h-4" />
                    {ar
                      ? "لا توجد استثناءات — اليوم نظيف"
                      : "No exceptions — the day is clean"}
                  </div>
                ) : (
                  day.exceptions.map((e, i) => (
                    <div
                      key={`${e.code}-${i}`}
                      className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                        e.severity === "error"
                          ? "border-status-rejected-text/40 bg-status-rejected-bg text-status-rejected-text"
                          : "border-status-low-text/40 bg-status-low-bg text-amber-900"
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>{ar ? (e.messageAr ?? e.message) : e.message}</span>
                    </div>
                  ))
                )}
                <p className="text-xs text-muted-foreground pt-2 border-t">
                  {ar
                    ? "الإغلاق يرحّل ليلة جديدة لكل حساب مفتوح ويزيد يوم العمل يوماً واحداً."
                    : "Closing posts the next night to every open folio and moves the business date one day forward."}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base">
                    {ar ? "الحسابات المفتوحة" : "Open folios"}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {ar
                      ? "الحسابات التي سيُرحّل لها الإغلاق ليلة"
                      : "Folios the close will post a night to"}
                  </CardDescription>
                </div>
                <Link
                  href={`/${propertySlug || "all"}/front-office/billing`}
                  className="text-xs text-primary underline"
                >
                  {ar ? "فتح الحسابات" : "Open Billing"}
                </Link>
              </CardHeader>
              <CardContent>
                {day.openFolios.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">
                    {ar ? "لا حسابات مفتوحة" : "No open folios"}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto">
                    {day.openFolios.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between rounded-lg border p-2 text-xs"
                      >
                        <span>
                          <span className="font-mono text-xs text-muted-foreground me-1.5">
                            #{f.id}
                          </span>
                          {f.guestName}
                        </span>
                        <span className="tabular-nums">{money(f.balance)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                {ar ? "تاريخ إغلاق الأيام" : "End of day history"}
              </CardTitle>
              <CardDescription className="text-xs">
                {ar ? "آخر 30 عملية إغلاق" : "The last 30 end-of-day runs"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {runsLoading ? (
                <TableSkeleton rows={4} columns={7} />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        {ar ? "يوم العمل" : "Business date"}
                      </TableHead>
                      <TableHead>{ar ? "أُغلق في" : "Closed at"}</TableHead>
                      <TableHead>{ar ? "بواسطة" : "By"}</TableHead>
                      <TableHead className="text-end">
                        {ar ? "الإيراد" : "Revenue"}
                      </TableHead>
                      <TableHead className="text-end">
                        {ar ? "الضريبة" : "Tax"}
                      </TableHead>
                      <TableHead className="text-end">
                        {ar ? "المدفوعات" : "Payments"}
                      </TableHead>
                      <TableHead className="text-center">
                        {ar ? "استثناءات" : "Exceptions"}
                      </TableHead>
                      <TableHead>{ar ? "الحالة" : "Status"}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runs.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={8}
                          className="py-8 text-center text-sm text-muted-foreground"
                        >
                          {ar ? "لم يُغلق يوم بعد" : "No day closed yet"}
                        </TableCell>
                      </TableRow>
                    ) : (
                      runs.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="tabular-nums">
                            {formatDate(r.businessDate)}
                          </TableCell>
                          <TableCell className="tabular-nums whitespace-nowrap">
                            {formatDateTime(r.closedAt)}
                          </TableCell>
                          <TableCell>{r.closedBy || "—"}</TableCell>
                          <TableCell className="text-end tabular-nums">
                            {money(r.revenue)}
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            {money(r.tax)}
                          </TableCell>
                          <TableCell className="text-end tabular-nums">
                            {money(r.payments)}
                          </TableCell>
                          <TableCell className="text-center tabular-nums">
                            {r.exceptionCount}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-xs">
                              {deskWord(r.status, ar)}
                            </Badge>
                            {r.reopenedBy && (
                              <div className="mt-1 text-xs text-muted-foreground">
                                {r.reopenedBy}: {r.reopenReason}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      <Dialog open={reopenOpen} onOpenChange={setReopenOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {ar ? "إعادة فتح يوم" : "Reopen a day"}{" "}
              {formatDate(reopenable?.businessDate)}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? `يرجع يوم العمل من ${formatDate(day?.businessDate)} إلى ${formatDate(reopenable?.businessDate)}. يُرفض لو تم الترحيل على اليوم الجديد، ويُحفظ السبب مع اسمك.`
                : `The business date goes back from ${formatDate(day?.businessDate)} to ${formatDate(reopenable?.businessDate)}. It is refused once anything is posted on the new day, and the reason is kept with your name.`}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="reopen-reason">
              {ar ? "السبب (5 أحرف على الأقل)" : "Reason (at least 5 letters)"}
            </Label>
            <Input
              id="reopen-reason"
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReopenOpen(false)}
              disabled={reopening}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              size="sm"
              onClick={() => void reopenDay()}
              disabled={reopening || reopenReason.trim().length < 5}
            >
              {ar ? "إعادة الفتح" : "Reopen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {ar ? "إغلاق اليوم" : "Close the business day"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? `سيتم إغلاق ${formatDate(day?.businessDate)} وترحيل ليلة جديدة لكل حساب مفتوح.`
                : `${formatDate(day?.businessDate)} will be closed and the next night posted to every open folio.`}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 space-y-1.5 rounded-lg border p-3 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {ar ? "الحسابات المفتوحة" : "Open folios"}
              </span>
              <span className="tabular-nums">
                {day?.openFolios.length ?? 0}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {ar ? "أخطاء" : "Errors"}
              </span>
              <span className="tabular-nums">{errorCount ?? 0}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {ar ? "تحذيرات" : "Warnings"}
              </span>
              <span className="tabular-nums">{warningCount ?? 0}</span>
            </div>
            {!!errorCount && (
              <p className="rounded-lg border border-status-rejected-text/40 bg-status-rejected-bg p-2 text-status-rejected-text">
                {ar
                  ? "توجد أخطاء مفتوحة — الإغلاق سيسجّلها مع اليوم المغلق."
                  : "Open errors exist — the close records them against the closed day."}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmOpen(false)}
              disabled={closing}
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              size="sm"
              className="gap-2"
              onClick={() => void closeDay()}
              disabled={closing || !canCloseDay}
            >
              {closing ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <CalendarClock className="w-4 h-4" />
              )}
              {ar ? "تأكيد الإغلاق" : "Close the day"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
