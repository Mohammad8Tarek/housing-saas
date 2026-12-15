/**
 * StatusChip — the one place a status colour is decided.
 *
 * Four states, one meaning each, used on every page: approved (green), low or
 * partial (amber), pending or neutral (slate), rejected (red). A screen that
 * invents its own colours is how a hotel ends up with three different greens
 * that mean three different things.
 *
 * Colours come from the design tokens in index.css, so re-theming is one edit
 * rather than a hunt through pages.
 */
import { cn } from "@/lib/utils";

export type StatusTone = "approved" | "low" | "pending" | "rejected";

const TONES: Record<StatusTone, string> = {
  approved:
    "border-status-approved-text/20 bg-status-approved-bg text-status-approved-text",
  low: "border-status-low-text/20 bg-status-low-bg text-status-low-text",
  pending:
    "border-status-pending-text/20 bg-status-pending-bg text-status-pending-text",
  rejected:
    "border-status-rejected-text/20 bg-status-rejected-bg text-status-rejected-text",
};

/** Domain status → tone. Anything unknown reads as pending, never as success. */
export const STATUS_TONES: Record<string, StatusTone> = {
  approved: "approved",
  received: "approved",
  paid: "approved",
  active: "approved",
  matched: "approved",
  converted: "approved",
  submitted: "pending",
  partially_received: "low",
  partially_paid: "low",
  low: "low",
  variance: "rejected",
  over_invoiced: "rejected",
  over_received: "low",
  rejected: "rejected",
  draft: "pending",
  issued: "pending",
  recorded: "pending",
  awaiting_receipt: "pending",
  awaiting_invoice: "pending",
  cancelled: "pending",
  inactive: "pending",
};

export function StatusChip({
  status,
  label,
  tone,
  className,
}: {
  status?: string;
  label: string;
  tone?: StatusTone;
  className?: string;
}) {
  const resolved =
    tone ?? (status ? (STATUS_TONES[status] ?? "pending") : "pending");
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium",
        TONES[resolved],
        className,
      )}
    >
      {label}
    </span>
  );
}

export default StatusChip;
