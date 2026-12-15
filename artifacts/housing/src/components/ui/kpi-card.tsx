/**
 * KpiCard — one number with a label, and the small icon that says what it is.
 *
 * The value is the loudest thing on the card (that is the point of a KPI) and
 * carries the gold accent only when the number is the one that matters; the
 * rest stay in ink so a dashboard of six cards does not shout six times.
 */
import type { ElementType } from "react";
import { cn } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  icon: Icon,
  tone = "default",
  hint,
}: {
  label: string;
  value: string;
  icon?: ElementType;
  tone?: "default" | "gold" | "alert";
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        {Icon && (
          <span
            className={cn(
              "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
              tone === "alert"
                ? "bg-status-rejected-bg text-status-rejected-text"
                : tone === "gold"
                  ? "bg-[#F5EEDF] text-gold-muted"
                  : "bg-muted text-muted-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-[11px] uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p
            className={cn(
              "mt-1 truncate text-[20px] font-semibold tabular-nums",
              tone === "alert"
                ? "text-status-rejected-text"
                : "text-foreground",
            )}
          >
            {value}
          </p>
          {hint && (
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {hint}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default KpiCard;
