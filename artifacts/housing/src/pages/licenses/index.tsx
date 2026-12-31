/**
 * Licensing & activation (super admin only).
 *
 * One row per property: plan, validity, licensed beds, beds in use, and the
 * actions the platform owner needs — issue / extend a license, suspend a
 * property's operation (full lock, manual), resume it, and read the history.
 *
 * Nothing here talks to an external license server: the API validates against
 * the app's own database.
 */
import { pageName } from "@/config/page-names";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { TableSkeleton } from "@/components/ui/page-states";
import {
  BedDouble,
  CalendarClock,
  Download,
  History,
  KeyRound,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/context/LanguageContext";
import { usePermission } from "@/hooks/use-permission";
import { formatDate } from "@/lib/date-utils";
import type { LicenseStateLite } from "@/components/layout/LicenseBanner";

import { showApiError } from "@/lib/api-error";
import { PermissionGate } from "@/components/ui/permission-gate";
interface LicenseRow extends LicenseStateLite {
  name: string;
  code: string;
  schemaName: string | null;
  propertyStatus: string;
}

interface OverviewResponse {
  properties: LicenseRow[];
  generatedAt: string;
}

interface LicenseEvent {
  id: number;
  action: string;
  plan: string | null;
  starts_at: string | null;
  ends_at: string | null;
  bed_cap: number | null;
  previous_ends_at: string | null;
  previous_bed_cap: number | null;
  actor_username: string | null;
  note: string | null;
  created_at: string;
}

const overviewKey = ["/api/licensing/overview"];

const STATUS_STYLES: Record<string, string> = {
  active:
    "bg-status-approved-bg text-status-approved-text border-status-approved-text/40",
  expired:
    "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40",
  suspended:
    "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40",
  missing:
    "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-900 dark:text-slate-300",
  not_started:
    "bg-status-low-bg text-status-low-text border-status-low-text/40",
};

export default function LicensesPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { isSuperAdmin } = usePermission();
  const queryClient = useQueryClient();

  const [issueFor, setIssueFor] = useState<LicenseRow | null>(null);
  const [suspendFor, setSuspendFor] = useState<LicenseRow | null>(null);
  const [historyFor, setHistoryFor] = useState<LicenseRow | null>(null);
  const [plan, setPlan] = useState<"monthly" | "annual" | "custom">("annual");
  const [months, setMonths] = useState<string>("12");
  const [endDate, setEndDate] = useState<string>("");
  const [bedCap, setBedCap] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [reason, setReason] = useState<string>("");

  const overview = useQuery({
    queryKey: overviewKey,
    queryFn: () => customFetch<OverviewResponse>("/api/licensing/overview"),
    enabled: isSuperAdmin,
    staleTime: 30_000,
    retry: false,
  });

  const history = useQuery({
    queryKey: ["/api/licensing/history", historyFor?.propertyId],
    queryFn: () =>
      customFetch<{ events: LicenseEvent[] }>(
        `/api/licensing/properties/${historyFor!.propertyId}/history`,
      ),
    enabled: !!historyFor && isSuperAdmin,
    retry: false,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: overviewKey });
    queryClient.invalidateQueries({ queryKey: ["license-status"] });
  };

  const issueMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      customFetch(`/api/licensing/properties/${issueFor!.propertyId}/license`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      toast.success(ar ? "تم حفظ الرخصة" : "License saved");
      setIssueFor(null);
      refresh();
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل حفظ الرخصة" : "Failed to save"),
  });

  const suspendMutation = useMutation({
    mutationFn: () =>
      customFetch(
        `/api/licensing/properties/${suspendFor!.propertyId}/suspend`,
        {
          method: "POST",
          body: JSON.stringify({ reason: reason || null }),
        },
      ),
    onSuccess: () => {
      toast.success(ar ? "تم إيقاف تشغيل الفندق" : "Property suspended");
      setSuspendFor(null);
      setReason("");
      refresh();
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل الإيقاف" : "Failed to suspend"),
  });

  const resumeMutation = useMutation({
    mutationFn: (propertyId: number) =>
      customFetch(`/api/licensing/properties/${propertyId}/resume`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      toast.success(ar ? "تم إعادة التفعيل" : "Property resumed");
      refresh();
    },
    onError: (err: any) =>
      showApiError(err, ar ? "فشل إعادة التفعيل" : "Failed to resume"),
  });

  const rows = overview.data?.properties ?? [];

  const exportLicenses = async () => {
    try {
      const response = await fetch("/api/licensing/overview/export.csv", {
        credentials: "include",
      });
      if (!response.ok) {
        toast.error(ar ? "فشل التصدير" : "Export failed");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `licenses-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(ar ? "فشل التصدير" : "Export failed");
    }
  };
  const totals = useMemo(() => {
    const active = rows.filter((r) => r.status === "active").length;
    const expiring = rows.filter(
      (r) => r.status === "active" && (r.daysLeft ?? 999) <= 30,
    ).length;
    const blocked = rows.filter(
      (r) =>
        r.status === "expired" ||
        r.status === "suspended" ||
        r.status === "missing",
    ).length;
    return { active, expiring, blocked };
  }, [rows]);

  if (!isSuperAdmin) {
    return (
      <div className="rounded-xl border bg-card p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 mx-auto text-muted-foreground" />
        <h1 className="text-xl font-bold">
          {ar
            ? "التراخيص لمالك النظام فقط"
            : "Licenses are for the system owner only"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {ar
            ? "إصدار التراخيص وتعديلها متاح لحساب السوبر أدمن فقط."
            : "Issuing and changing licenses is restricted to the super admin account."}
        </p>
      </div>
    );
  }

  const openIssue = (row: LicenseRow) => {
    setIssueFor(row);
    setPlan("annual");
    setMonths("12");
    setEndDate("");
    setBedCap(String(row.bedCap ?? row.bedCount ?? 0));
    setNote("");
  };

  const submitIssue = () => {
    const body: Record<string, unknown> = {
      plan,
      bedCap: bedCap === "" ? undefined : Number(bedCap),
      note: note || undefined,
    };
    if (plan === "custom" && endDate) body.endsAt = endDate;
    else body.months = Number(months) || 12;
    issueMutation.mutate(body);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <KeyRound className="w-6 h-6 text-primary" />
            {pageName("licenses", ar)}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {ar
              ? "رخصة لكل فندق: مدة التفعيل وسقف الأسرّة. أي سرير زيادة يحتاج رخصة جديدة منك."
              : "One license per property: an activation period and a bed cap. Any extra bed needs a license from you."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PermissionGate module="properties" action="export">
            <Button
              variant="outline"
              onClick={exportLicenses}
              disabled={!rows.length}
              title={ar ? "تصدير سجل التراخيص" : "Export the license register"}
            >
              <Download className="w-4 h-4 me-2" />
              {ar ? "تصدير" : "Export"}
            </Button>
          </PermissionGate>
          <Button
            variant="outline"
            onClick={refresh}
            disabled={overview.isFetching}
          >
            <RefreshCw
              className={`w-4 h-4 me-2 ${overview.isFetching ? "animate-spin" : ""}`}
            />
            {ar ? "تحديث" : "Refresh"}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">
            {ar ? "فنادق مفعّلة" : "Active licenses"}
          </p>
          <p className="text-2xl font-bold">{totals.active}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">
            {ar ? "تنتهي خلال ٣٠ يوم" : "Ending within 30 days"}
          </p>
          <p className="text-2xl font-bold text-status-low-text">
            {totals.expiring}
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">
            {ar ? "مقفولة أو منتهية" : "Locked or expired"}
          </p>
          <p className="text-2xl font-bold text-status-rejected-text">
            {totals.blocked}
          </p>
        </div>
      </div>

      {overview.isLoading ? (
        <TableSkeleton rows={4} columns={6} />
      ) : overview.isError ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          {ar ? "تعذر قراءة التراخيص." : "Could not load licenses."}
        </div>
      ) : (
        <div className="rounded-xl border bg-card overflow-hidden">
          <table className="w-full text-sm table-fixed">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-start px-4 py-3">
                  {ar ? "الفندق" : "Property"}
                </th>
                <th className="text-start px-3 py-3">
                  {ar ? "الحالة" : "Status"}
                </th>
                <th className="text-start px-3 py-3">
                  {ar ? "تنتهي" : "Ends"}
                </th>
                <th className="text-start px-3 py-3">
                  {ar ? "المتبقي" : "Days left"}
                </th>
                <th className="text-start px-3 py-3">
                  {ar ? "الأسرّة" : "Beds"}
                </th>
                <th className="text-end px-4 py-3 w-[280px]">
                  {ar ? "إجراءات" : "Actions"}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.propertyId} className="border-t align-middle">
                  <td className="px-4 py-3">
                    <p className="font-semibold truncate">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{r.code}</p>
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[r.status] ?? ""}`}
                    >
                      {r.status === "active"
                        ? ar
                          ? "سارية"
                          : "Active"
                        : r.status === "expired"
                          ? ar
                            ? "منتهية"
                            : "Expired"
                          : r.status === "suspended"
                            ? ar
                              ? "موقوفة"
                              : "Suspended"
                            : r.status === "not_started"
                              ? ar
                                ? "لم تبدأ"
                                : "Not started"
                              : ar
                                ? "بدون رخصة"
                                : "No license"}
                    </span>
                    {r.plan && (
                      <span className="ms-2 text-xs text-muted-foreground">
                        {r.plan}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {r.endsAt ? formatDate(r.endsAt) : "—"}
                  </td>
                  <td className="px-3 py-3">
                    {r.daysLeft === null ? (
                      "—"
                    ) : (
                      <span
                        className={
                          (r.daysLeft ?? 0) <= 7
                            ? "text-status-rejected-text font-semibold"
                            : (r.daysLeft ?? 0) <= 30
                              ? "text-status-low-text font-semibold"
                              : ""
                        }
                      >
                        {r.daysLeft}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <span className="inline-flex items-center gap-1">
                      <BedDouble className="w-4 h-4 text-muted-foreground" />
                      {r.bedCount ?? 0}
                      <span className="text-muted-foreground">
                        / {r.bedCap ?? "—"}
                      </span>
                    </span>
                    {r.bedsRemaining !== null && r.bedsRemaining < 0 && (
                      <p className="text-xs text-status-rejected-text">
                        {ar
                          ? `${Math.abs(r.bedsRemaining)} فوق السقف`
                          : `${Math.abs(r.bedsRemaining)} over cap`}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openIssue(r)}
                      >
                        <CalendarClock className="w-3.5 h-3.5 me-1.5" />
                        {ar ? "إصدار / تجديد" : "Issue / extend"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setHistoryFor(r)}
                        title={ar ? "السجل" : "History"}
                      >
                        <History className="w-4 h-4" />
                      </Button>
                      {r.status === "suspended" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => resumeMutation.mutate(r.propertyId)}
                          disabled={resumeMutation.isPending}
                        >
                          <LockOpen className="w-3.5 h-3.5 me-1.5" />
                          {ar ? "إعادة تفعيل" : "Resume"}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            setSuspendFor(r);
                            setReason("");
                          }}
                        >
                          <Lock className="w-3.5 h-3.5 me-1.5" />
                          {ar ? "إيقاف" : "Suspend"}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-muted-foreground"
                  >
                    {ar ? "لا توجد فنادق" : "No properties"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Issue / extend ── */}
      <Dialog open={!!issueFor} onOpenChange={(v) => !v && setIssueFor(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {ar ? "إصدار / تجديد رخصة" : "Issue / extend a license"}
            </DialogTitle>
            <DialogDescription>
              {issueFor?.name} —{" "}
              {ar
                ? `الأسرّة الحالية ${issueFor?.bedCount ?? 0}`
                : `current beds ${issueFor?.bedCount ?? 0}`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label>{ar ? "نوع الرخصة" : "Plan"}</Label>
              <div className="grid grid-cols-3 gap-2 mt-1.5">
                {(["monthly", "annual", "custom"] as const).map((p) => (
                  <Button
                    key={p}
                    type="button"
                    variant={plan === p ? "default" : "outline"}
                    onClick={() => {
                      setPlan(p);
                      if (p === "monthly") setMonths("1");
                      if (p === "annual") setMonths("12");
                    }}
                  >
                    {p === "monthly"
                      ? ar
                        ? "شهري"
                        : "Monthly"
                      : p === "annual"
                        ? ar
                          ? "سنوي"
                          : "Annual"
                        : ar
                          ? "مخصص"
                          : "Custom"}
                  </Button>
                ))}
              </div>
            </div>

            <div>
              <Label>{ar ? "المدة بالأشهر" : "Duration (months)"}</Label>
              <Input
                type="number"
                min={1}
                max={120}
                value={months}
                onChange={(e) => setMonths(e.target.value)}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {ar
                  ? "التجديد يضاف على تاريخ الانتهاء الحالي، مش من النهارده."
                  : "An extension is added to the current end date, not to today."}
              </p>
            </div>

            {plan === "custom" && (
              <div>
                <Label>
                  {ar
                    ? "أو تاريخ انتهاء محدد (يتغلب على المدة)"
                    : "Or an exact end date (overrides the months)"}
                </Label>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            )}

            <div>
              <Label>{ar ? "سقف الأسرّة" : "Bed cap"}</Label>
              <Input
                type="number"
                min={0}
                value={bedCap}
                onChange={(e) => setBedCap(e.target.value)}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {ar
                  ? "أي سرير فوق السقف مش هيتضاف غير برخصة جديدة. تقليل السقف مسموح ومش بيطرد حد."
                  : "Beds above the cap cannot be added without a new license. Lowering the cap is allowed and never evicts anyone."}
              </p>
            </div>

            <div>
              <Label>{ar ? "ملاحظة (اختياري)" : "Note (optional)"}</Label>
              <Input value={note} onChange={(e) => setNote(e.target.value)} />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setIssueFor(null)}>
                {ar ? "إلغاء" : "Cancel"}
              </Button>
              <Button onClick={submitIssue} disabled={issueMutation.isPending}>
                {issueMutation.isPending
                  ? ar
                    ? "جاري الحفظ..."
                    : "Saving..."
                  : ar
                    ? "حفظ الرخصة"
                    : "Save license"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Suspend ── */}
      <Dialog
        open={!!suspendFor}
        onOpenChange={(v) => !v && setSuspendFor(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-status-rejected-text">
              {ar ? "إيقاف تشغيل العقار؟" : "Suspend this property?"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? `${suspendFor?.name}: هيقفل خالص — مفيش دخول ولا شغل لحد ما ترجّعه.`
                : `${suspendFor?.name}: full lock — nobody can sign in or work until you resume it.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label>{ar ? "السبب (اختياري)" : "Reason (optional)"}</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setSuspendFor(null)}>
                {ar ? "إلغاء" : "Cancel"}
              </Button>
              <Button
                variant="destructive"
                onClick={() => suspendMutation.mutate()}
                disabled={suspendMutation.isPending}
              >
                {ar ? "إيقاف" : "Suspend"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── History ── */}
      <Dialog
        open={!!historyFor}
        onOpenChange={(v) => !v && setHistoryFor(null)}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar ? "سجل الرخصة" : "License history"} — {historyFor?.name}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-auto">
            {history.isLoading ? (
              <p className="text-sm text-muted-foreground p-3">
                {ar ? "جاري التحميل..." : "Loading..."}
              </p>
            ) : (history.data?.events?.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground p-3">
                {ar ? "لا يوجد سجل" : "No history yet"}
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="text-start px-2 py-2">
                      {ar ? "التاريخ" : "When"}
                    </th>
                    <th className="text-start px-2 py-2">
                      {ar ? "الإجراء" : "Action"}
                    </th>
                    <th className="text-start px-2 py-2">
                      {ar ? "تنتهي" : "Ends"}
                    </th>
                    <th className="text-start px-2 py-2">
                      {ar ? "الأسرّة" : "Beds"}
                    </th>
                    <th className="text-start px-2 py-2">
                      {ar ? "بواسطة" : "By"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {history.data!.events.map((e) => (
                    <tr key={e.id} className="border-t">
                      <td className="px-2 py-2">{formatDate(e.created_at)}</td>
                      <td className="px-2 py-2">
                        <Badge variant="secondary">{e.action}</Badge>
                      </td>
                      <td className="px-2 py-2">
                        {e.ends_at ? formatDate(e.ends_at) : "—"}
                      </td>
                      <td className="px-2 py-2">
                        {e.bed_cap ?? "—"}
                        {e.previous_bed_cap !== null &&
                          e.previous_bed_cap !== undefined && (
                            <span className="text-xs text-muted-foreground">
                              {" "}
                              (was {e.previous_bed_cap})
                            </span>
                          )}
                      </td>
                      <td className="px-2 py-2">{e.actor_username ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
