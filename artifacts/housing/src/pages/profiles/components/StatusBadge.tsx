import { useLanguage } from "@/context/LanguageContext";
import { Badge } from "@/components/ui/badge";

const MAX_PROFILE_IMPORT_FILE_SIZE = 1024 * 1024;
const PROFILE_IMPORT_EXTENSIONS = [".xlsx", ".xls"];

export function StatusBadge({ status }: { status: string }) {
  const { language } = useLanguage();
  const ar = language === "ar";

  const map: Record<
    string,
    {
      label: string;
      className: string;
    }
  > = {
    ACTIVE: {
      label: ar ? "مقيم بالسكن" : "In-House",
      className:
        "bg-status-approved-bg text-status-approved-text border-status-approved-text/40",
    },
    LEFT: {
      label: ar ? "مغادر" : "Check-out",
      className:
        "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    },
    VACATION: {
      label: ar ? "في إجازة" : "Vacation",
      className:
        "bg-status-low-bg text-status-low-text border-status-low-text/40",
    },
    UNASSIGNED: {
      label: ar ? "غير مسكّن" : "Unassigned",
      className:
        "bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
    },
    SUSPENDED: {
      label: ar ? "موقوف" : "Suspended",
      className:
        "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40",
    },
    TRANSFERRED: {
      label: ar ? "منقول لفندق آخر" : "Transferred",
      className:
        "bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800",
    },
  };

  const cfg = map[status] ?? {
    label: status,
    className: "bg-muted text-muted-foreground border-border",
  };

  return (
    <Badge
      variant="outline"
      className={`font-semibold text-xs px-2.5 py-0.5 border ${cfg.className}`}
    >
      {cfg.label}
    </Badge>
  );
}

/* ── Profile Add Dialog ─────────────────────────────────────────────────── */
