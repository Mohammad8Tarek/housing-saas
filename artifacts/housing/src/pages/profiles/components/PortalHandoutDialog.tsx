import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FileDown, KeyRound } from "lucide-react";
import { exportExcel } from "@/pages/reports/utils/export";

export type HandoutRow = {
  profileId: string;
  name: string;
  temporaryPassword: string;
};

/**
 * The one place a batch of temporary passwords is shown.
 *
 * The server generated them, hashed them and returned them once; closing this
 * dialog loses them for good, so the copy says so plainly and the export is the
 * way to keep them. Nothing here can fetch them again.
 */
export function PortalHandoutDialog({
  open,
  rows,
  ar,
  onClose,
}: {
  open: boolean;
  rows: HandoutRow[];
  ar: boolean;
  onClose: () => void;
}) {
  const download = () => {
    try {
      exportExcel(
        ar ? "كلمات_المرور_المؤقتة" : "temporary_passwords",
        rows.map((r) => ({
          [ar ? "كود الساكن" : "Profile code"]: r.profileId,
          [ar ? "الاسم" : "Name"]: r.name,
          [ar ? "كلمة المرور المؤقتة" : "Temporary password"]:
            r.temporaryPassword,
        })),
        { sheetName: ar ? "كلمات المرور" : "Passwords" },
      );
    } catch (err: any) {
      toast.error(ar ? "تعذّر التصدير" : "Export failed", {
        description: err?.message,
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-status-approved-text" />
            {ar
              ? "كلمات مرور مؤقتة صادرة الآن"
              : "Temporary passwords issued now"}
          </DialogTitle>
        </DialogHeader>

        <div className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 px-4 py-3">
          <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
            {ar
              ? "تُعرض مرة واحدة فقط. إن أغلقت هذه النافذة فلن يمكن استرجاعها، وسيحتاج كل ساكن إلى إعادة تعيين."
              : "Shown once only. If you close this, they cannot be retrieved; each resident would need another reset."}
          </p>
          <p className="text-xs text-amber-800 dark:text-amber-300 mt-1">
            {ar
              ? "كل حساب سيُطلب منه تغيير كلمة المرور عند أول دخول."
              : "Every account must change its password at first sign-in."}
          </p>
        </div>

        <div className="max-h-80 overflow-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs">
              <tr>
                <th className="text-start px-3 py-2">
                  {ar ? "كود الساكن" : "Code"}
                </th>
                <th className="text-start px-3 py-2">
                  {ar ? "الاسم" : "Name"}
                </th>
                <th className="text-start px-3 py-2">
                  {ar ? "كلمة المرور المؤقتة" : "Temporary password"}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.profileId} className="border-t border-border">
                  <td className="px-3 py-2 font-mono text-xs">{r.profileId}</td>
                  <td className="px-3 py-2">{r.name}</td>
                  <td className="px-3 py-2 font-mono text-xs" dir="ltr">
                    {r.temporaryPassword}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={download}>
            <FileDown className="w-4 h-4 mr-2 rtl:ml-2 rtl:mr-0" />
            {ar ? "تصدير Excel" : "Export Excel"}
          </Button>
          <Button onClick={onClose}>{ar ? "تم" : "Done"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
