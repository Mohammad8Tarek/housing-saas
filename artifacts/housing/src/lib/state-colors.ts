/**
 * Operational state colours.
 *
 * Every place that colours a room state, a readiness value or a ticket uses
 * these tones, so one colour always means exactly one thing:
 *
 *   ready     green   the room can be sold right now
 *   occupied  navy    in use, nothing to act on
 *   needsWork amber   work is waiting (dirty room, open ticket)
 *   blocked   rose    out of service or overdue
 *
 * Anything that is not a state (KPI chrome, sparklines, department bars,
 * capacity icons) uses the brand neutrals instead, so colour is never
 * decoration.
 */

export type StateKey = "ready" | "occupied" | "needsWork" | "blocked";

type StateTone = {
  /** Raw value for charts, SVG strokes and gradient stops. */
  hex: string;
  /** Filled bar segment. */
  bar: string;
  /** Legend dot. */
  dot: string;
  /** Foreground for a number or label carrying this state. */
  text: string;
  /** Soft tinted background. */
  soft: string;
  /** Border for a tinted surface. */
  border: string;
  /** Tinted background + text + border, for pills. */
  chip: string;
};

export const STATE_TONES: Record<StateKey, StateTone> = {
  ready: {
    hex: "#10b981",
    bar: "bg-emerald-500",
    dot: "bg-emerald-500",
    text: "text-emerald-600 dark:text-emerald-400",
    soft: "bg-emerald-500/10",
    border: "border-emerald-500/25",
    chip: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  },
  occupied: {
    hex: "#1F4E79",
    bar: "bg-[#1F4E79]",
    dot: "bg-[#1F4E79]",
    text: "text-[#1F4E79] dark:text-[#8FB4D6]",
    soft: "bg-[#1F4E79]/10",
    border: "border-[#1F4E79]/25",
    chip: "bg-[#1F4E79]/10 text-[#1F4E79] dark:text-[#8FB4D6] border-[#1F4E79]/25",
  },
  needsWork: {
    hex: "#f59e0b",
    bar: "bg-amber-500",
    dot: "bg-amber-500",
    text: "text-amber-600 dark:text-amber-400",
    soft: "bg-amber-500/10",
    border: "border-amber-500/25",
    chip: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
  },
  blocked: {
    hex: "#e11d48",
    bar: "bg-rose-500",
    dot: "bg-rose-500",
    text: "text-rose-600 dark:text-rose-400",
    soft: "bg-rose-500/10",
    border: "border-rose-500/25",
    chip: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25",
  },
};

/**
 * Readiness band for a percentage. The pill and its icon take this colour, so
 * they can never say "fine" while the bar shows a backlog.
 */
export function readinessState(rate: number): StateKey {
  if (!Number.isFinite(rate)) return "blocked";
  if (rate >= 80) return "ready";
  if (rate >= 50) return "needsWork";
  return "blocked";
}

/** Brand neutral used for chrome that carries no state. */
export const NEUTRAL = {
  hex: "#0F2A44",
  goldHex: "#C9A24D",
  chip: "bg-[#0F2A44]/8 text-[#0F2A44] dark:bg-white/10 dark:text-slate-200",
} as const;
