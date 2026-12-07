import { describe, it, expect } from "vitest";
import {
  belongsToList,
  deriveDeskState,
  nightsOf,
  type DeskRowLike,
} from "../desk-state";

const BD = "2026-12-06";
const row = (o: Partial<DeskRowLike>): DeskRowLike => ({
  status: "UPCOMING",
  checkInDate: BD,
  checkOutDate: "2026-12-08",
  roomId: null,
  ...o,
});

describe("deriveDeskState", () => {
  it("maps stored statuses onto the eight desk states", () => {
    expect(deriveDeskState(row({}), BD)).toBe("ARRIVAL");
    expect(deriveDeskState(row({ checkInDate: "2026-12-09" }), BD)).toBe(
      "ARRIVAL",
    );
    expect(deriveDeskState(row({ checkInDate: "2026-12-04" }), BD)).toBe(
      "NO_SHOW",
    );
    expect(deriveDeskState(row({ status: "CANCELLED" }), BD)).toBe("CANCELLED");
    expect(deriveDeskState(row({ status: "WAITLIST" }), BD)).toBe("WAITLIST");
    expect(deriveDeskState(row({ status: "COMPLETED" }), BD)).toBe(
      "CHECKED_OUT",
    );
    expect(
      deriveDeskState(row({ status: "CHECKED_IN", checkInDate: BD }), BD),
    ).toBe("CHECKED_IN");
    expect(
      deriveDeskState(
        row({ status: "CHECKED_IN", checkInDate: "2026-12-02" }),
        BD,
      ),
    ).toBe("IN_HOUSE");
    expect(
      deriveDeskState(
        row({
          status: "CHECKED_IN",
          checkInDate: "2026-12-02",
          checkOutDate: "2026-12-06T10:00:00Z",
        }),
        BD,
      ),
    ).toBe("DEPARTURE");
  });
});

describe("belongsToList", () => {
  const state = (r: DeskRowLike) => deriveDeskState(r, BD);
  it("arrivals default to today and need the flag for checked-in guests", () => {
    const due = row({});
    const done = row({ status: "CHECKED_IN" });
    expect(belongsToList("arrivals", state(due), due, BD)).toBe(true);
    expect(belongsToList("arrivals", state(done), done, BD)).toBe(false);
    expect(
      belongsToList("arrivals", state(done), done, BD, { checkedIn: true }),
    ).toBe(true);
    const later = row({ checkInDate: "2026-12-07" });
    expect(belongsToList("arrivals", state(later), later, BD)).toBe(false);
  });
  it("unassigned lists only arrivals without a room", () => {
    const a = row({});
    const b = row({ roomId: 4 });
    expect(belongsToList("unassigned", state(a), a, BD)).toBe(true);
    expect(belongsToList("unassigned", state(b), b, BD)).toBe(false);
  });
  it("departures include overdue departures; checked-out only with the flag", () => {
    const dep = row({
      status: "CHECKED_IN",
      checkInDate: "2026-12-01",
      checkOutDate: "2026-12-06",
    });
    const over = row({
      status: "CHECKED_IN",
      checkInDate: "2026-12-01",
      checkOutDate: "2026-12-05",
    });
    const out = row({
      status: "COMPLETED",
      checkInDate: "2026-12-01",
      checkOutDate: "2026-12-06T08:00:00Z",
    });
    expect(belongsToList("departures", state(dep), dep, BD)).toBe(true);
    expect(belongsToList("departures", state(over), over, BD)).toBe(true);
    expect(belongsToList("departures", state(out), out, BD)).toBe(false);
    expect(
      belongsToList("departures", state(out), out, BD, { checkedOut: true }),
    ).toBe(true);
  });
  it("in-house excludes arrivals, cancelled and checked-out", () => {
    const ih = row({ status: "CHECKED_IN", checkInDate: "2026-12-03" });
    const arr = row({});
    expect(belongsToList("in-house", state(ih), ih, BD)).toBe(true);
    expect(belongsToList("in-house", state(arr), arr, BD)).toBe(false);
  });
});

describe("nightsOf", () => {
  it("counts nights between two days", () => {
    expect(nightsOf("2026-12-06", "2026-12-08")).toBe(2);
    expect(nightsOf("2026-12-06", "")).toBe(0);
  });
});
