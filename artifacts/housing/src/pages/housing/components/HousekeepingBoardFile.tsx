/**
 * Housekeeping board as a file: export the sheet, hand it back marked up.
 *
 * The export is the same board the screen shows, one row per room. The import
 * only moves the three cleaning states the bulk buttons move, so a sheet can
 * never change a room's type, capacity or occupancy by accident.
 */
import { useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Download, Loader2, Upload } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ensureOk, errorMessage } from "@/lib/api-response";

type Plan = {
  total: number;
  toUpdate: number;
  unchanged: number;
  issues: {
    line: number;
    column: string;
    message: string;
    messageAr: string;
  }[];
  dryRun: boolean;
};

export function HousekeepingBoardFile({
  propertyId,
  canExport,
  canImport,
  ar,
  onImported,
}: {
  propertyId: number;
  canExport: boolean;
  canImport: boolean;
  ar: boolean;
  onImported: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);

  const withProperty = (path: string) =>
    `${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`;

  const download = async (path: string, name: string) => {
    const res = await fetch(withProperty(path), { credentials: "include" });
    if (!res.ok) {
      toast.error(ar ? "فشل التنزيل" : "Download failed");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  };

  const run = async (dryRun: boolean) => {
    setBusy(dryRun ? "preview" : "commit");
    try {
      const res = await fetch(withProperty("/api/housekeeping/board/import"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv, dryRun }),
      });
      await ensureOk(res, ar ? "تعذّر قراءة الملف" : "Could not read the file");
      const body = await res.json();
      const data: Plan = body.data ?? body;
      setPlan(data);
      if (!dryRun) {
        toast.success(
          ar
            ? `تم تحديث ${data.toUpdate} غرفة`
            : `Updated ${data.toUpdate} room(s)`,
        );
        setOpen(false);
        setCsv("");
        setFileName("");
        setPlan(null);
        onImported();
      }
    } catch (err) {
      toast.error(
        errorMessage(err) || (ar ? "فشل الاستيراد" : "Import failed"),
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canExport && (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            download(
              "/api/housekeeping/board/export.csv",
              `housekeeping-board-${new Date().toISOString().slice(0, 10)}.csv`,
            )
          }
        >
          <Download className="h-4 w-4 me-2" />
          {ar ? "تصدير اللوحة" : "Export board"}
        </Button>
      )}
      {canImport && (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Upload className="h-4 w-4 me-2" />
          {ar ? "استيراد اللوحة" : "Import board"}
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {ar
                ? "استيراد لوحة التدبير المنزلي"
                : "Import housekeeping board"}
            </DialogTitle>
            <DialogDescription>
              {ar
                ? "نزّل اللوحة، عدّل الحالة لكل غرفة، ثم ارفعها. المعاينة تعرض كل صف فيه مشكلة قبل أي حفظ، والحالة تُقبل: متسخ أو نظيف أو صيانة."
                : "Download the board, set each room's state, then upload it. The preview lists every bad row before anything is written; accepted states are متسخ, نظيف or صيانة."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  download(
                    "/api/housekeeping/board/template.csv",
                    "housekeeping-board-template.csv",
                  )
                }
              >
                <Download className="h-4 w-4 me-2" />
                {ar ? "تنزيل القالب" : "Download template"}
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-[12.5px]">
                <Upload className="h-4 w-4" />
                {fileName || (ar ? "اختر ملف CSV" : "Choose a CSV file")}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setFileName(file.name);
                    setCsv(await file.text());
                    setPlan(null);
                  }}
                />
              </label>
            </div>

            {plan && (
              <div className="rounded-md border border-border p-3 text-[12.5px]">
                <div className="flex flex-wrap gap-4">
                  <span>
                    {ar ? "صفوف الملف" : "Rows"}: <b>{plan.total}</b>
                  </span>
                  <span>
                    {ar ? "سيتغير" : "To update"}: <b>{plan.toUpdate}</b>
                  </span>
                  <span>
                    {ar ? "بلا تغيير" : "Unchanged"}: <b>{plan.unchanged}</b>
                  </span>
                  <span>
                    {ar ? "أخطاء" : "Errors"}: <b>{plan.issues.length}</b>
                  </span>
                </div>
                {plan.issues.length > 0 && (
                  <div className="mt-2 max-h-48 overflow-y-auto">
                    <table className="w-full text-[12px]">
                      <thead className="text-muted-foreground">
                        <tr>
                          <th className="w-12 p-1 text-start">
                            {ar ? "سطر" : "Line"}
                          </th>
                          <th className="w-32 p-1 text-start">
                            {ar ? "العمود" : "Column"}
                          </th>
                          <th className="p-1 text-start">
                            {ar ? "السبب" : "Reason"}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {plan.issues.map((row, index) => (
                          <tr key={index} className="border-t border-border">
                            <td className="p-1 tabular-nums">{row.line}</td>
                            <td className="p-1">{row.column}</td>
                            <td className="p-1">
                              {ar ? row.messageAr : row.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {ar ? "إغلاق" : "Close"}
            </Button>
            <Button
              variant="outline"
              onClick={() => run(true)}
              disabled={!csv || busy !== null}
            >
              {busy === "preview" ? (
                <Loader2 className="h-4 w-4 me-2 animate-spin" />
              ) : null}
              {ar ? "معاينة" : "Preview"}
            </Button>
            <Button
              onClick={() => run(false)}
              disabled={
                !csv || busy !== null || !plan || plan.issues.length > 0
              }
            >
              {busy === "commit" ? (
                <Loader2 className="h-4 w-4 me-2 animate-spin" />
              ) : null}
              {ar ? "تنفيذ الاستيراد" : "Commit import"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
