// Shown when a settings-backed panel cannot read its configuration.
// The rule for every settings card: if the load failed, say so in both
// languages, offer a retry, and keep every control disabled — never render
// defaults that look like the saved configuration.
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SettingsLoadError({
  ar,
  onRetry,
  whatAr,
  whatEn,
  compact = false,
  className,
}: {
  ar: boolean;
  onRetry?: () => void;
  whatAr?: string;
  whatEn?: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      dir={ar ? "rtl" : "ltr"}
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 text-center",
        compact ? "py-5" : "py-8",
        className,
      )}
      role="alert"
    >
      <AlertTriangle className="h-5 w-5 text-destructive" />
      <div className="space-y-1">
        <p className="text-sm font-semibold text-foreground">
          {ar
            ? `تعذّر تحميل ${whatAr ?? "الإعدادات"}`
            : `Couldn't load ${whatEn ?? "the settings"}`}
        </p>
        <p className="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">
          {ar
            ? "لم نتمكن من قراءة الإعدادات المحفوظة من السيرفر، لذلك لا نعرض أي قيم ولا يمكن التعديل الآن — حتى لا تحفظ إعداداً غير معروف. أعد المحاولة."
            : "We couldn't read the saved configuration from the server, so no values are shown and nothing can be changed right now — so you never save over a setting we couldn't see. Try again."}
        </p>
      </div>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="gap-2"
        >
          <RefreshCw className="h-4 w-4" />
          {ar ? "إعادة المحاولة" : "Try again"}
        </Button>
      )}
    </div>
  );
}
