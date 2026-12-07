/**
 * Front desk list logic, kept free of the database so it can be tested.
 *
 * BedOps stores four reservation statuses (UPCOMING, CHECKED_IN, COMPLETED,
 * CANCELLED). The front desk works with the eight Opera states. The extra four
 * are derived from the stored status and the property's business date:
 *
 *   UPCOMING, arrival today or later  -> ARRIVAL
 *   UPCOMING, arrival before today    -> NO_SHOW (never arrived)
 *   CHECKED_IN, arrived today         -> CHECKED_IN
 *   CHECKED_IN, departs today or past -> DEPARTURE
 *   CHECKED_IN, otherwise             -> IN_HOUSE
 *   COMPLETED                         -> CHECKED_OUT
 *   CANCELLED                         -> CANCELLED
 *   WAITLIST                          -> WAITLIST (stored as-is)
 */
export const DESK_STATES = [
  "ARRIVAL",
  "DEPARTURE",
  "IN_HOUSE",
  "CHECKED_IN",
  "CHECKED_OUT",
  "CANCELLED",
  "NO_SHOW",
  "WAITLIST",
] as const;
export type DeskState = (typeof DESK_STATES)[number];

export type DeskList =
  | "arrivals"
  | "departures"
  | "in-house"
  | "unassigned"
  | "all";

export const DESK_LISTS: readonly DeskList[] = [
  "arrivals",
  "departures",
  "in-house",
  "unassigned",
  "all",
];

export type DeskRowLike = {
  status: string;
  checkInDate: string | null;
  checkOutDate: string | null;
  roomId: number | null;
};

export function dayOf(value: string | null | undefined): string {
  return String(value ?? "").slice(0, 10);
}

export function deriveDeskState(
  row: Pick<DeskRowLike, "status" | "checkInDate" | "checkOutDate">,
  businessDate: string,
): DeskState {
  const status = String(row.status ?? "").toUpperCase();
  const cin = dayOf(row.checkInDate);
  const cout = dayOf(row.checkOutDate);
  if (status === "CANCELLED") return "CANCELLED";
  if (status === "WAITLIST") return "WAITLIST";
  if (status === "COMPLETED") return "CHECKED_OUT";
  if (status === "CHECKED_IN") {
    if (cout && cout <= businessDate) return "DEPARTURE";
    if (cin === businessDate) return "CHECKED_IN";
    return "IN_HOUSE";
  }
  if (cin && cin < businessDate) return "NO_SHOW";
  return "ARRIVAL";
}

export type DeskFlags = {
  /** Arrivals: also show guests who already checked in today. */
  checkedIn?: boolean;
  /** Departures: also show guests who already checked out today. */
  checkedOut?: boolean;
};

export type DeskRange = { from?: string; to?: string };

export function inRange(day: string, range: DeskRange): boolean {
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

/**
 * Does a reservation belong on this list? Arrival and departure dates default
 * to the business date for the day lists; the caller passes explicit ranges to
 * widen them.
 */
export function belongsToList(
  list: DeskList,
  state: DeskState,
  row: DeskRowLike,
  businessDate: string,
  flags: DeskFlags = {},
  arrival: DeskRange = {},
  departure: DeskRange = {},
): boolean {
  const cin = dayOf(row.checkInDate);
  const cout = dayOf(row.checkOutDate);
  switch (list) {
    case "arrivals": {
      const range = {
        from: arrival.from ?? businessDate,
        to: arrival.to ?? businessDate,
      };
      if (!inRange(cin, range)) return false;
      if (state === "ARRIVAL") return true;
      return !!flags.checkedIn && state === "CHECKED_IN";
    }
    case "unassigned": {
      const range = {
        from: arrival.from ?? businessDate,
        to: arrival.to ?? businessDate,
      };
      return state === "ARRIVAL" && !row.roomId && inRange(cin, range);
    }
    case "departures": {
      const range = {
        from: departure.from ?? businessDate,
        to: departure.to ?? businessDate,
      };
      if (state === "DEPARTURE")
        return inRange(cout, range) || cout < businessDate;
      return (
        !!flags.checkedOut && state === "CHECKED_OUT" && inRange(cout, range)
      );
    }
    case "in-house":
      return (
        state === "IN_HOUSE" || state === "CHECKED_IN" || state === "DEPARTURE"
      );
    case "all":
    default:
      return inRange(cin, arrival) && (!cout || inRange(cout, departure));
  }
}

/** Rendered stay: "2026-12-06 Sun - 2026-12-07 Mon" plus the night count. */
export function nightsOf(cin: string, cout: string): number {
  if (!cin || !cout) return 0;
  const a = Date.parse(`${dayOf(cin)}T00:00:00Z`);
  const b = Date.parse(`${dayOf(cout)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}
