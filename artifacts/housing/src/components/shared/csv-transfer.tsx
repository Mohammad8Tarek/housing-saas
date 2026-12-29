import { useState } from "react";
import { customFetch } from "@workspace/api-client-react";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PermissionGate } from "@/components/ui/permission-gate";
import { showApiError } from "@/lib/api-error";
import { getApiBaseUrl } from "@/lib/api-origin";
import type { Action, Module } from "@/lib/permissions";

/**
 * Export and import for one screen's own records.
 *
 * The server owns the file: it knows the columns, the Arabic headers and which
 * records the caller may see, so the screen asks it for the CSV instead of
 * rebuilding the sheet in the browser. Import goes the same way round — the
 * first pass is a dry run that lists every bad row, and nothing is written
 * until the operator has seen that list and pressed the second button.
 *
 * Both buttons sit behind the permission the route itself checks, so a user who
 * cannot export does not see an export button that would be refused.
 */

type ImportIssue = {
  line?: number;
  column?: string;
  reason?: string;
  message?: string;
  messageAr?: string;
};

type ImportPlan = {
  total?: number;
  toCreate?: number;
  toUpdate?: number;
  issues?: ImportIssue[];
  written?: number;
};

export type CsvTransferProps = {
  ar: boolean;
  /** "all" means the screen is not on one hotel, and these routes need one. */
  propertyId: number | "all" | null;
  /** The permission module this screen belongs to. */
  module: Module;
  /** Action the import route checks; export uses `export`. */
  importAction?: Action;
  exportPath: string;
  exportFileName: string;
  /** Omit these three to render the export button alone. */
  templatePath?: string;
  templateFileName?: string;
  importPath?: string;
  entityAr?: string;
  entityEn?: string;
  onImported?: () => void;
};

export function CsvTransfer({
  ar,
  propertyId,
  module,
  importAction = "create",
  exportPath,
  exportFileName,
  templatePath,
  templateFileName,
  importPath,
  entityAr = "",
  entityEn = "",
  onImported,
}: CsvTransferProps) {
  const canImport = !!importPath && !!templatePath && !!templateFileName;
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const hasProperty = typeof propertyId === "number";
  const withProperty = (path: string) =>
    hasProperty
      ? `${path}${path.includes("?") ? "&" : "?"}propertyId=${propertyId}`
      : path;

  const download = async (path: string, name: string) => {
    setDownloading(true);
    try {
      const response = await fetch(`${getApiBaseUrl()}${withProperty(path)}`, {
        credentials: "include",
      });
      if (!response.ok) {
        toast.error(
          ar
            ? `تعذّر تنزيل الملف (${response.status})`
            : `Could not download the file (${response.status})`,
        );
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      showApiError(error, ar ? "تعذّر تنزيل الملف" : "Download failed");
    } finally {
      setDownloading(false);
    }
  };

  const runImport = async (dryRun: boolean) => {
    if (!importPath) return;
    setBusy(true);
    try {
      const result = await customFetch<
        ImportPlan & { success?: boolean; data?: ImportPlan }
      >(withProperty(importPath), {
        method: "POST",
        body: JSON.stringify({ csv, dryRun }),
      });
      // Some routes answer {success, data}, others the plan itself; take
      // whichever carries the plan rather than showing zeros for a good file.
      const next: ImportPlan = result?.data ?? result ?? {};
      if (dryRun) {
        setPlan(next);
        if (!(next.total ?? 0)) {
          toast.error(
            ar
              ? "الملف لا يحتوي على صفوف للاستيراد"
              : "The file has no rows to import",
          );
        }
        return;
      }
      const written =
        next.written ?? (next.toCreate ?? 0) + (next.toUpdate ?? 0);
      toast.success(
        ar ? `تم الاستيراد: ${written} صف` : `Imported: ${written} rows`,
        { duration: 8000 },
      );
      setOpen(false);
      setCsv("");
      setFileName("");
      setPlan(null);
      onImported?.();
    } catch (error) {
      showApiError(error, ar ? "فشل الاستيراد" : "Import failed");
    } finally {
      setBusy(false);
    }
  };

  const today = new Date().toISOString().slice(0, 10);
  const issueCount = plan?.issues?.length ?? 0;
  const canWrite =
    !!plan &&
    (plan.toCreate ?? 0) + (plan.toUpdate ?? 0) > 0 &&
    issueCount === 0;

  return (
    <>
      <PermissionGate module={module} action="export">
        <Button
          variant="outline"
          size="sm"
          className="gap-2"
          disabled={downloading || !hasProperty}
          onClick={() =>
            void download(exportPath, `${exportFileName}-${today}.csv`)
          }
        >
          {downloading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          {ar ? "تصدير" : "Export"}
        </Button>
      </PermissionGate>

      {canImport && (
        <PermissionGate module={module} action={importAction}>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={!hasProperty}
            onClick={() => setOpen(true)}
          >
            <FileSpreadsheet className="w-4 h-4" />
            {ar ? "استيراد" : "Import"}
          </Button>
        </PermissionGate>
      )}

      {canImport && (
        <Dialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setPlan(null);
          }}
        >
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>
                {ar ? `استيراد ${entityAr}` : `Import ${entityEn}`}
              </DialogTitle>
              <DialogDescription>
                {ar
                  ? "نزّل القالب، املأه، ثم ارفعه. المعاينة تعرض كل صف فيه مشكلة قبل أي حفظ."
                  : "Download the template, fill it in, then upload it. The preview lists every bad row before anything is written."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  disabled={downloading}
                  onClick={() =>
                    void download(templatePath ?? "", templateFileName ?? "")
                  }
                >
                  <Download className="w-4 h-4" />
                  {ar ? "تنزيل القالب" : "Download template"}
                </Button>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-[12.5px]">
                  <Upload className="w-4 h-4" />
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
                      {ar ? "صفوف الملف" : "Rows"}: <b>{plan.total ?? 0}</b>
                    </span>
                    <span>
                      {ar ? "جديد" : "New"}: <b>{plan.toCreate ?? 0}</b>
                    </span>
                    <span>
                      {ar ? "تحديث" : "Update"}: <b>{plan.toUpdate ?? 0}</b>
                    </span>
                    <span>
                      {ar ? "أخطاء" : "Errors"}: <b>{issueCount}</b>
                    </span>
                  </div>
                  {issueCount > 0 && (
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
                          {(plan.issues ?? []).map((row, index) => (
                            <tr key={index} className="border-t border-border">
                              <td className="p-1 tabular-nums">
                                {row.line ?? ""}
                              </td>
                              <td className="p-1">{row.column ?? ""}</td>
                              <td className="p-1">
                                {row.reason ?? row.message ?? ""}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={() => setOpen(false)}>
                  {ar ? "إلغاء" : "Cancel"}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!csv || busy}
                  onClick={() => void runImport(true)}
                >
                  {busy && !plan ? (
                    <Loader2 className="w-4 h-4 me-2 animate-spin" />
                  ) : null}
                  {ar ? "معاينة" : "Preview"}
                </Button>
                <Button
                  disabled={!canWrite || busy}
                  onClick={() => void runImport(false)}
                >
                  {busy && plan ? (
                    <Loader2 className="w-4 h-4 me-2 animate-spin" />
                  ) : null}
                  {ar ? "استيراد" : "Import"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
