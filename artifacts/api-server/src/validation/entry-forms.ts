/**
 * What a person may type into the housing, reservation, maintenance and guest
 * hosting forms.
 *
 * The generated API schemas only say "a string" or "a number", so a blank name,
 * minus five beds or a departure before the arrival were all saved. These run
 * first, through `validate({ body })`, and let every other field pass through
 * untouched to the route's own schema.
 */
import { z } from "zod";
import { isValidDate } from "../lib/rates.js";

/** A refusal in both languages; the error handler picks the right one. */
const say = (en: string, ar: string) => ({ message: en, params: { ar } });

const required = (max = 255) => z.string().trim().min(1).max(max);
const blankToUndefined = (v: unknown) =>
  v === "" || v === null ? undefined : v;

const count = (min: number, max: number) =>
  z.preprocess(blankToUndefined, z.coerce.number().int().min(min).max(max));

/**
 * A real calendar day. 05/12/2026 is the fifth of December and is stored as
 * 2026-12-05; a timestamp keeps its time. The 31st of February is refused.
 */
const toDay = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  const text = v.trim();
  const typed = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  return typed
    ? `${typed[3]}-${typed[2].padStart(2, "0")}-${typed[1].padStart(2, "0")}`
    : text;
};
const isDay = (v: string) =>
  isValidDate(v.slice(0, 10)) && !Number.isNaN(Date.parse(v));
const badDay = say("Invalid date", "التاريخ غير صحيح");

const day = z.preprocess(toDay, z.string().min(1).refine(isDay, badDay));
/** Absent stays absent; a cleared field ("" or null) is stored as null. */
const optionalDay = z.preprocess(
  (v) => (v === "" || v === null ? null : toDay(v)),
  z.string().refine(isDay, badDay).nullable().optional(),
);

const dayOf = (v: unknown) => (typeof v === "string" ? v.slice(0, 10) : "");

/** True when both days are known and the second comes before the first. */
export const endsBeforeItStarts = (from: unknown, to: unknown): boolean =>
  Boolean(dayOf(from) && dayOf(to) && dayOf(to) < dayOf(from));

export const DATES_REVERSED = {
  error: "The end date is before the start date.",
  messageAr: "تاريخ النهاية قبل تاريخ البداية.",
  code: "DATES_REVERSED",
};

const inOrder = (
  from: string,
  to: string,
): [
  (b: Record<string, unknown>) => boolean,
  { path: string[]; message: string; params: { ar: string } },
] => [
  (b) => !endsBeforeItStarts(b[from], b[to]),
  { path: [to], ...say(DATES_REVERSED.error, DATES_REVERSED.messageAr) },
];

// ─── Buildings, floors, rooms ────────────────────────────────────────────────
const building = {
  name: required(200),
  capacity: count(0, 100_000),
};
export const BuildingEntry = z.object(building).passthrough();
export const BuildingEdit = z.object(building).partial().passthrough();

export const FloorEntry = z.object({ floorNumber: required(50) }).passthrough();
export const FloorEdit = FloorEntry.partial();

const ROOM_STATUSES = [
  "available",
  "occupied",
  "dirty",
  "occupied_dirty",
  "occupied_vacation",
  "out_of_service",
  "out_of_order",
  "room_vacant",
  "bed_vacant",
  "room_and_bed_vacant",
  "inspected",
  "in_cleaning",
] as const;
const room = {
  roomNumber: required(50),
  roomType: required(100),
  capacity: count(1, 200),
};
const roomStatus = z.preprocess(
  blankToUndefined,
  z.enum(ROOM_STATUSES).optional(),
);
export const RoomEntry = z
  .object({ ...room, status: roomStatus })
  .passthrough();
export const RoomEdit = z
  .object({
    roomNumber: room.roomNumber.optional(),
    roomType: room.roomType.optional(),
    capacity: z.preprocess(
      blankToUndefined,
      z.coerce.number().int().min(1).max(200).optional(),
    ),
    status: roomStatus,
  })
  .passthrough();

// ─── Residents ───────────────────────────────────────────────────────────────
const notInFuture = say(
  "The date of birth is in the future",
  "تاريخ الميلاد في المستقبل",
);
const residentCode = z
  .string()
  .trim()
  .max(80)
  .refine(Boolean, say("The resident code is required", "كود الساكن مطلوب"));
const nameOf = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const person = {
  gender: z.preprocess(
    blankToUndefined,
    z.enum(["M", "F", "OTHER", "male", "female", "other"]).optional(),
  ),
  email: z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.union([z.literal(""), z.string().email()]).nullish(),
  ),
  dateOfBirth: optionalDay.refine(
    (v) => !v || dayOf(v) <= new Date().toISOString().slice(0, 10),
    notInFuture,
  ),
  hireDate: optionalDay,
  contractEndDate: optionalDay,
};
export const ProfileEntry = z
  .object({ ...person, profileId: residentCode })
  .passthrough()
  .refine((b) => Boolean(nameOf(b.firstName) || nameOf(b.firstNameAr)), {
    path: ["firstName"],
    ...say("First name is required", "الاسم الأول مطلوب"),
  })
  .refine(...inOrder("hireDate", "contractEndDate"));
export const ProfileEdit = z
  .object({
    ...person,
    profileId: residentCode.optional(),
    firstName: required(120).optional(),
    vacationStartDate: optionalDay,
    vacationEndDate: optionalDay,
  })
  .passthrough()
  .refine(...inOrder("vacationStartDate", "vacationEndDate"));

// ─── Reservations and stays ──────────────────────────────────────────────────
export const ReservationEntry = z
  .object({
    firstName: required(120),
    checkInDate: day,
    checkOutDate: optionalDay,
  })
  .passthrough()
  .refine(...inOrder("checkInDate", "checkOutDate"));

/**
 * Editing changes the booking, not where the guest is: checking in, checking
 * out and cancelling have their own buttons, which also move the room.
 */
export const ReservationEdit = z
  .object({
    firstName: required(120).optional(),
    checkInDate: day.optional(),
    checkOutDate: optionalDay,
    status: z.enum(["UPCOMING", "NO_SHOW", "CANCELLED"]).optional(),
  })
  .passthrough()
  .refine(...inOrder("checkInDate", "checkOutDate"));

export const ReservationCheckin = z
  .object({ actualCheckInDate: day })
  .passthrough();

export const StayEntry = z
  .object({ checkInDate: day, expectedCheckOutDate: optionalDay })
  .passthrough()
  .refine(...inOrder("checkInDate", "expectedCheckOutDate"));
export const StayEdit = z
  .object({ expectedCheckOutDate: optionalDay })
  .passthrough();
export const StayCheckout = z.object({ checkOutDate: day }).passthrough();
export const StayTransfer = z.object({ transferDate: day }).passthrough();

// ─── Guest hosting ───────────────────────────────────────────────────────────
export const HostingEntry = z
  .object({
    guestsCount: count(1, 50),
    expectedFrom: day,
    expectedTo: day,
    companions: z
      .array(
        z
          .object({
            name: required(200),
            age: z.preprocess(
              blankToUndefined,
              z.coerce.number().int().min(0).max(120).optional(),
            ),
          })
          .passthrough(),
      )
      .max(50)
      .optional(),
  })
  .passthrough()
  .refine(...inOrder("expectedFrom", "expectedTo"));
export const HostingEdit = z
  .object({
    expectedFrom: day.optional(),
    expectedTo: day.optional(),
    // Approving, checking in and checking out are separate buttons with their
    // own permissions, so an edit may only withdraw the request.
    status: z.enum(["CANCELLED"]).optional(),
  })
  .passthrough()
  .refine(...inOrder("expectedFrom", "expectedTo"));

// ─── Maintenance ─────────────────────────────────────────────────────────────
export const TicketEntry = z
  .object({
    problemType: required(100),
    description: required(5000),
    // The screen sends the priority the way it stores it (HIGH, MEDIUM) while
    // the enum is lowercase, so every ticket from the form was refused with
    // "Invalid Priority value" and nothing on screen said why. Accept either
    // case: the value is a word, not a code.
    priority: z.preprocess(
      (value) =>
        typeof value === "string" ? value.trim().toLowerCase() : value,
      z.enum(["low", "normal", "medium", "high", "urgent", "emergency"]),
    ),
    dueDate: optionalDay,
  })
  .passthrough();
