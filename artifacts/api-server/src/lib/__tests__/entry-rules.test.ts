import { describe, expect, it } from "vitest";
import { bookedBed, clashAmong, nightsOverlap } from "../booking-clash.js";
import { badInput } from "../../utils/error-response.js";
import {
  BuildingEntry,
  HostingEdit,
  ProfileEntry,
  ReservationEdit,
  ReservationEntry,
  RoomEdit,
  RoomEntry,
  StayEntry,
  TicketEntry,
  endsBeforeItStarts,
} from "../../validation/entry-forms.js";

const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }) => {
  return (v: unknown) => schema.safeParse(v).success;
};

describe("what the forms accept", () => {
  it("wants a name and a sensible number of beds", () => {
    expect(ok(BuildingEntry)({ name: "A", capacity: 0 })).toBe(true);
    expect(ok(BuildingEntry)({ name: "  ", capacity: 10 })).toBe(false);
    expect(ok(BuildingEntry)({ name: "A", capacity: -5 })).toBe(false);
    const room = { roomNumber: "101", roomType: "Standard", capacity: 2 };
    expect(ok(RoomEntry)(room)).toBe(true);
    expect(ok(RoomEntry)({ ...room, capacity: 0 })).toBe(false);
    expect(ok(RoomEntry)({ ...room, capacity: 1.5 })).toBe(false);
    expect(ok(RoomEntry)({ ...room, status: "banana" })).toBe(false);
    expect(ok(RoomEdit)({ notes: "x" })).toBe(true);
  });

  it("stores 05/12/2026 as the fifth of December and refuses 31 February", () => {
    const stay = { checkInDate: "05/12/2026", expectedCheckOutDate: "" };
    expect(StayEntry.parse(stay)).toEqual({
      checkInDate: "2026-12-05",
      expectedCheckOutDate: null,
    });
    expect(ok(StayEntry)({ checkInDate: "31/02/2026" })).toBe(false);
    expect(ok(StayEntry)({ checkInDate: "soon" })).toBe(false);
  });

  it("refuses a departure before the arrival, whichever way it is written", () => {
    const booking = { firstName: "Mona", checkInDate: "2026-12-25" };
    expect(ok(ReservationEntry)(booking)).toBe(true);
    expect(
      ok(ReservationEntry)({ ...booking, checkOutDate: "2026-12-25" }),
    ).toBe(true);
    expect(
      ok(ReservationEntry)({ ...booking, checkOutDate: "20/12/2026" }),
    ).toBe(false);
    expect(endsBeforeItStarts("2026-12-25T22:00:00Z", "2026-12-25")).toBe(
      false,
    );
  });

  it("cannot check in or approve by editing", () => {
    expect(ok(ReservationEdit)({ status: "CANCELLED" })).toBe(true);
    expect(ok(ReservationEdit)({ status: "CHECKED_IN" })).toBe(false);
    expect(ok(HostingEdit)({ status: "APPROVED" })).toBe(false);
  });

  it("knows a resident by a code and a name in either language", () => {
    const person = { profileId: "E1", firstName: "Ali", gender: "M" };
    expect(ok(ProfileEntry)(person)).toBe(true);
    expect(
      ok(ProfileEntry)({ ...person, firstName: "", firstNameAr: "علي" }),
    ).toBe(true);
    expect(ok(ProfileEntry)({ ...person, firstName: " " })).toBe(false);
    expect(ok(ProfileEntry)({ ...person, profileId: "" })).toBe(false);
    expect(ok(ProfileEntry)({ ...person, dateOfBirth: "2090-01-01" })).toBe(
      false,
    );
    expect(ok(ProfileEntry)({ ...person, email: "not a mail" })).toBe(false);
    expect(ok(ProfileEntry)({ ...person, email: "" })).toBe(true);
  });

  it("says what is wrong in both languages", () => {
    const r = TicketEntry.safeParse({
      problemType: "",
      description: "x",
      priority: "low",
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(badInput(r.error)).toMatchObject({
        messageAr: "لازم تملا خانة «نوع المشكلة»",
        messageEn: "Problem type is required",
      });
    }
  });
});

describe("two bookings for one bed", () => {
  const n = (from: string, to: string | null) => ({ from, to });
  it("overlap by nights, not by arrival day", () => {
    expect(
      nightsOverlap(
        n("2026-12-01", "2026-12-05"),
        n("2026-12-03", "2026-12-09"),
      ),
    ).toBe(true);
    expect(
      nightsOverlap(
        n("2026-12-01", "2026-12-05"),
        n("2026-12-05", "2026-12-09"),
      ),
    ).toBe(false);
    expect(
      nightsOverlap(n("2026-12-01", null), n("2027-05-01", "2027-05-02")),
    ).toBe(true);
    expect(
      nightsOverlap(
        n("2026-12-05", "2026-12-05"),
        n("2026-12-05", "2026-12-06"),
      ),
    ).toBe(true);
    expect(
      nightsOverlap(
        n("2026-12-05T10:00:00Z", "2026-12-07"),
        n("2026-12-06", null),
      ),
    ).toBe(true);
  });

  it("reads the bed from the column, or from the notes of an older row", () => {
    expect(bookedBed({ bedNumber: "3", notes: "[سرير رقم: 1]" })).toBe(3);
    expect(bookedBed({ bedNumber: "", notes: "[سرير رقم: 1] x" })).toBe(1);
    expect(bookedBed({ bedNumber: "", notes: "[حجز الغرفة بالكامل]" })).toBe(
      "ALL",
    );
    expect(bookedBed({ bedNumber: "", notes: "" })).toBeNull();
  });

  it("refuses the same bed, a full room and a room taken whole", () => {
    const by = (bed: number | "ALL" | null) =>
      ({ bed, name: "X", source: "reservation" }) as const;
    expect(clashAmong(1, 2, [by(1)])?.kind).toBe("bed");
    expect(clashAmong(2, 2, [by(1)])).toBeNull();
    expect(clashAmong(null, 2, [by(1), by(null)])?.kind).toBe("room");
    expect(clashAmong(2, 4, [by("ALL")])?.kind).toBe("room");
    expect(clashAmong("ALL", 4, [by(1)])?.kind).toBe("room");
    expect(clashAmong("ALL", 4, [])).toBeNull();
  });
});
