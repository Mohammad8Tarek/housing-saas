/**
 * Is this room (or this bed) free for these nights?
 *
 * Every door into a booking asks here: a new reservation, an edited one, and
 * the front desk giving a reservation its room. Two stays clash when their
 * nights overlap, whichever day each one arrives on.
 */
import { and, eq, ne, sql } from "drizzle-orm";
import {
  assignmentsTable,
  profilesTable,
  reservationsTable,
  roomsTable,
  withTenant,
} from "@workspace/db";

const ENTIRE = /\[(حجز|تسكين) الغرفة بالكامل\]/;
const BED_TAG = /\[سرير رقم:?\s*(\d+)\]/;

type TenantDb = Parameters<Parameters<typeof withTenant>[1]>[0];

export type Bed = number | "ALL" | null;

/** The bed of a stored reservation; older rows only carry it in the notes. */
export function bookedBed(row: {
  bedNumber?: string | number | null;
  notes?: string | null;
}): Bed {
  const notes = row.notes ?? "";
  if (row.bedNumber === "ALL" || ENTIRE.test(notes)) return "ALL";
  const bed = parseInt(String(row.bedNumber || ""), 10);
  if (bed > 0) return bed;
  const tag = BED_TAG.exec(notes);
  return tag ? Number(tag[1]) : null;
}

const FOREVER = "9999-12-31";
const day = (v: unknown) =>
  v instanceof Date
    ? v.toISOString().slice(0, 10)
    : typeof v === "string"
      ? v.slice(0, 10)
      : "";

/**
 * Nights are half open: leaving on the 5th frees the bed for an arrival on the
 * 5th. A stay with no end date never frees it; a same-day stay holds its day.
 */
export function nightsOverlap(
  a: { from: unknown; to: unknown },
  b: { from: unknown; to: unknown },
): boolean {
  const end = (s: { from: unknown; to: unknown }) => {
    const to = day(s.to) || FOREVER;
    return to <= day(s.from) ? `${day(s.from)}~` : to;
  };
  return day(a.from) < end(b) && day(b.from) < end(a);
}

export interface Taken {
  bed: Bed;
  name: string;
  source: "reservation" | "stay";
}

/** The booking that stands in the way, or null. `taken` already overlaps. */
export function clashAmong(
  wanted: Bed,
  capacity: number,
  taken: Taken[],
): { kind: "bed" | "room"; by: Taken } | null {
  const whole = taken.find((t) => t.bed === "ALL");
  if (whole) return { kind: "room", by: whole };
  if (wanted === "ALL" && taken[0]) return { kind: "room", by: taken[0] };
  const same = wanted !== null && taken.find((t) => t.bed === wanted);
  if (same) return { kind: "bed", by: same };
  if (taken.length >= Math.max(1, capacity) && taken[0]) {
    return { kind: "room", by: taken[0] };
  }
  return null;
}

export interface BookingClash {
  status: number;
  code: string;
  error: string;
  messageAr: string;
}

/**
 * Checks inside the caller's transaction, with the room row locked, so two
 * desks cannot take the last bed at the same moment.
 */
export async function findBookingClash(
  tenantDb: TenantDb,
  want: {
    roomId: number;
    bed: Bed;
    from: string;
    to: string | null;
    exceptReservationId?: number;
  },
): Promise<BookingClash | null> {
  const [room] = await tenantDb
    .select({
      roomNumber: roomsTable.roomNumber,
      capacity: roomsTable.capacity,
      status: roomsTable.status,
    })
    .from(roomsTable)
    .where(eq(roomsTable.id, want.roomId))
    .for("update");
  if (!room) {
    return {
      status: 404,
      code: "ROOM_NOT_FOUND",
      error: "This room does not exist in the hotel.",
      messageAr: "الغرفة دي مش موجودة في الفندق.",
    };
  }
  if (typeof want.bed === "number" && want.bed > room.capacity) {
    return {
      status: 400,
      code: "INVALID_BED",
      error: `Bed ${want.bed} does not exist in room ${room.roomNumber} (${room.capacity} beds).`,
      messageAr: `السرير ${want.bed} مش موجود في الغرفة ${room.roomNumber} (${room.capacity} سرير).`,
    };
  }

  const reservations = await tenantDb
    .select({
      from: reservationsTable.checkInDate,
      to: reservationsTable.checkOutDate,
      bedNumber: reservationsTable.bedNumber,
      notes: reservationsTable.notes,
      firstName: reservationsTable.firstName,
      lastName: reservationsTable.lastName,
    })
    .from(reservationsTable)
    .where(
      and(
        eq(reservationsTable.roomId, want.roomId),
        eq(reservationsTable.status, "UPCOMING"),
        want.exceptReservationId
          ? ne(reservationsTable.id, want.exceptReservationId)
          : sql`true`,
      ),
    );
  const stays = await tenantDb
    .select({
      from: assignmentsTable.checkInDate,
      to: assignmentsTable.expectedCheckOutDate,
      bedNumber: assignmentsTable.bedNumber,
      isEntireRoom: assignmentsTable.isEntireRoom,
      firstName: profilesTable.firstName,
      lastName: profilesTable.lastName,
    })
    .from(assignmentsTable)
    .leftJoin(profilesTable, eq(assignmentsTable.profileId, profilesTable.id))
    .where(
      and(
        eq(assignmentsTable.roomId, want.roomId),
        eq(assignmentsTable.status, "ACTIVE"),
      ),
    );

  const name = (r: { firstName: string | null; lastName: string | null }) =>
    `${r.firstName ?? ""} ${r.lastName ?? ""}`.trim();
  // A reservation nobody turned up for does not hold the bed for ever: its own
  // departure date ends it, like any other.
  const taken: Taken[] = [
    ...stays
      .filter((s) => nightsOverlap(want, s))
      .map((s) => ({
        bed: s.isEntireRoom ? ("ALL" as const) : (s.bedNumber ?? null),
        name: name(s),
        source: "stay" as const,
      })),
    ...reservations
      .filter((r) => nightsOverlap(want, r))
      .map((r) => ({
        bed: bookedBed(r),
        name: name(r),
        source: "reservation" as const,
      })),
  ];
  const clash = clashAmong(want.bed, room.capacity, taken);
  if (!clash) return null;

  const bed = clash.kind === "bed";
  const stay = clash.by.source === "stay";
  return {
    status: 409,
    code: stay
      ? bed
        ? "BED_ALREADY_OCCUPIED"
        : "ROOM_ALREADY_OCCUPIED"
      : bed
        ? "BED_ALREADY_RESERVED"
        : "ROOM_ALREADY_RESERVED",
    error: `${bed ? `Bed ${want.bed} in room` : "Room"} ${room.roomNumber} is not free on these dates: ${stay ? "occupied by" : "booked for"} ${clash.by.name}.`,
    messageAr: bed
      ? `السرير ${want.bed} في الغرفة ${room.roomNumber} ${stay ? "مشغول في التواريخ دي، ساكن فيه" : "محجوز في التواريخ دي باسم"} ${clash.by.name}.`
      : `الغرفة ${room.roomNumber} ${stay ? "مشغولة في التواريخ دي، ساكن فيها" : "محجوزة في التواريخ دي باسم"} ${clash.by.name}.`,
  };
}
