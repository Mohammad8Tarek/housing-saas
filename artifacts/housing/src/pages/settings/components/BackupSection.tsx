import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Database,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import { ensureCsrfToken, resolveApiUrl } from "@/lib/api-origin";
import { t } from "@/lib/i18n-lite";

/**
 * Database backups, as the system administrator sees them.
 *
 * The list comes from the API, which takes the dumps inside the container (the
 * database has no public networking) and checks each one by restoring it into a
 * scratch database. This screen only shows the result and offers a run now and
 * a download; the permission is enforced on the API, this is the surface.
 */

type BackupSchedule = {
  cron: string;
  timezone: string;
  maxAgeHours: number;
};

type BackupRow = {
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  verified: boolean | null;
  tables: number | null;
  rowCounts: Record<string, number> | null;
  verificationError: string | null;
};

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function BackupSection({ ar }: { ar: boolean }) {
  const [rows, setRows] = useState<BackupRow[]>([]);
  const [schedule, setSchedule] = useState<BackupSchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(resolveApiUrl("/api/system/backups"), {
        credentials: "include",
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error(`${res.status}`);
      const body = (await res.json()) as {
        backups?: BackupRow[];
        schedule?: BackupSchedule;
      };
      setRows(body.backups ?? []);
      setSchedule(body.schedule ?? null);
    } catch (err: any) {
      setError(String(err?.message ?? err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runNow = async () => {
    setRunning(true);
    try {
      await ensureCsrfToken();
      const res = await fetch(resolveApiUrl("/api/system/backups/run"), {
        method: "POST",
        credentials: "include",
        headers: { accept: "application/json" },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.messageEn ?? `${res.status}`);
      const verified = body?.verification?.verified;
      toast.success(
        ar
          ? verified
            ? "تم أخذ نسخة احتياطية والتحقق منها"
            : "تم أخذ نسخة احتياطية لكن التحقق فشل"
          : verified
            ? "Backup taken and verified"
            : "Backup taken, but the check failed",
        {
          description: verified
            ? ar
              ? `${body.verification.tables} جدولاً تم استعادتها`
              : `${body.verification.tables} tables restored`
            : body?.verification?.error,
        },
      );
      await load();
    } catch (err: any) {
      toast.error(ar ? "تعذّر أخذ نسخة احتياطية" : "The backup failed", {
        description: String(err?.message ?? err),
      });
    } finally {
      setRunning(false);
    }
  };

  // The newest copy's age is the fact that matters: a container that slept
  // through 03:00 still catches up on the next start, and this is where a
  // person sees whether the newest copy is older than the schedule allows.
  const newest = rows[0];
  const newestAgeHours = newest
    ? (Date.now() - new Date(newest.modifiedAt).getTime()) / 3_600_000
    : null;
  const maxAgeHours = schedule?.maxAgeHours ?? 24;
  const stale = newestAgeHours === null || newestAgeHours > maxAgeHours;
  const nightly = (schedule?.cron ?? "0 3 * * *").split(" ")[1] ?? "3";

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Database className="h-4 w-4 text-primary" />
          {ar ? "النسخ الاحتياطي لقاعدة البيانات" : "Database backups"}
        </CardTitle>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            className="gap-1.5"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            {ar ? "تحديث" : "Refresh"}
          </Button>
          <Button
            size="sm"
            onClick={runNow}
            disabled={running}
            className="gap-1.5"
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Database className="h-3.5 w-3.5" />
            )}
            {ar ? "نسخة الآن" : "Back up now"}
          </Button>
          <a
            href={resolveApiUrl("/api/system/backups/latest/download")}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            <Download className="h-3.5 w-3.5" />
            {ar ? "تنزيل الأحدث" : "Download latest"}
          </a>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          {ar
            ? "تُؤخذ نسخة كل ليلة الساعة 3 صباحاً، وتُختبر باستعادتها في قاعدة مؤقتة قبل اعتمادها. تُحفظ آخر سبع نسخ."
            : "A dump is taken every night at 03:00 and checked by restoring it into a scratch database before it counts. The newest seven are kept."}
        </p>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge
            variant="outline"
            className={
              stale
                ? "gap-1 border-amber-300 text-amber-700"
                : "gap-1 border-emerald-300 text-emerald-700"
            }
          >
            {stale ? (
              <ShieldAlert className="h-3 w-3" />
            ) : (
              <ShieldCheck className="h-3 w-3" />
            )}
            {newestAgeHours === null
              ? ar
                ? "لا توجد نسخة بعد"
                : "No copy yet"
              : ar
                ? `عمر آخر نسخة ${Math.round(newestAgeHours)} ساعة`
                : `Newest copy is ${Math.round(newestAgeHours)}h old`}
          </Badge>
          <span className="text-muted-foreground">
            {ar
              ? `الموعد اليومي ${nightly}:00 (${schedule?.timezone ?? "Africa/Cairo"})، ويُعاد تلقائياً عند أي تشغيل إذا تجاوزت النسخة ${maxAgeHours} ساعة`
              : `Daily at ${nightly}:00 (${schedule?.timezone ?? "Africa/Cairo"}); taken again on any start once the newest copy passes ${maxAgeHours}h`}
          </span>
        </div>

        {error && (
          <p className="text-sm text-destructive">
            {ar ? "تعذّر تحميل القائمة: " : "Could not load the list: "}
            {error}
          </p>
        )}

        {!error && !loading && rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {ar ? "لا توجد نسخ احتياطية بعد." : "No backups yet."}
          </p>
        )}

        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 text-start font-medium">
                    {ar ? "الملف" : "File"}
                  </th>
                  <th className="py-2 text-start font-medium">
                    {ar ? "الحجم" : "Size"}
                  </th>
                  <th className="py-2 text-start font-medium">
                    {ar ? "التاريخ" : "Date"}
                  </th>
                  <th className="py-2 text-start font-medium">
                    {ar ? "التحقق" : "Check"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.fileName} className="border-b last:border-0">
                    <td className="py-2 font-mono text-xs" dir="ltr">
                      {row.fileName}
                    </td>
                    <td className="py-2 text-xs">
                      {formatSize(row.sizeBytes)}
                    </td>
                    <td className="py-2 text-xs" dir="ltr">
                      {new Date(row.modifiedAt).toLocaleString(
                        ar ? "ar-EG" : "en-GB",
                      )}
                    </td>
                    <td className="py-2">
                      {row.verified === true ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-emerald-300 text-emerald-700"
                          title={
                            row.rowCounts
                              ? Object.entries(row.rowCounts)
                                  .map(([k, v]) => `${k}=${v}`)
                                  .join(", ")
                              : undefined
                          }
                        >
                          <ShieldCheck className="h-3 w-3" />
                          {ar ? "تم التحقق" : "Verified"}
                          {row.tables != null && ` · ${row.tables}`}
                        </Badge>
                      ) : row.verified === false ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-red-300 text-red-600"
                          title={row.verificationError ?? undefined}
                        >
                          <ShieldAlert className="h-3 w-3" />
                          {ar ? "فشل التحقق" : "Check failed"}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {ar ? "غير معروف" : "Unknown"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="text-[11px] text-muted-foreground">
          {t(
            "Backups contain resident data. Keep them out of the repository and share them only with the system owner.",
            "النسخ الاحتياطية تحتوي بيانات ساكنين. لا تُرفع على المستودع ولا تُشارك إلا مع مالك النظام.",
          )}
        </p>
      </CardContent>
    </Card>
  );
}
