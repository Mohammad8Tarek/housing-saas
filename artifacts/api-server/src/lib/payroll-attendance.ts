import type { MonthWorked } from "./payroll-math.js";
import { addDays } from "./rates.js";

type Span = { startDate: string; endDate: string };

const datesOf = (span: Span, month: { start: string; end: string }) => {
  const dates: string[] = [];
  const last = span.endDate < month.end ? span.endDate : month.end;
  for (
    let day = span.startDate > month.start ? span.startDate : month.start;
    day <= last;
    day = addDays(day, 1)
  )
    dates.push(day);
  return dates;
};

/**
 * One person's month, from the attendance sheet and approved leave. A day is
 * unpaid once, however many records say so, and a day marked absent inside paid
 * leave is leave.
 */
export function monthWorked(
  person: { hireDate: string; endDate: string | null },
  month: { start: string; end: string },
  attendance: Array<{
    workDate: string;
    status: string;
    lateMinutes: number;
    overtimeMinutes: number;
  }>,
  leave: Array<Span & { leaveType: string }>,
): MonthWorked {
  const days = datesOf({ startDate: month.start, endDate: month.end }, month);
  const employed = new Set(
    datesOf(
      { startDate: person.hireDate, endDate: person.endDate ?? month.end },
      month,
    ),
  );
  const onLeave = (type: (leaveType: string) => boolean) =>
    new Set(
      leave
        .filter((row) => type(row.leaveType))
        .flatMap((row) => datesOf(row, month)),
    );
  const paid = onLeave((type) => type !== "unpaid");
  const unpaid = onLeave((type) => type === "unpaid");
  for (const row of attendance)
    if (row.status === "absent" && !paid.has(row.workDate))
      unpaid.add(row.workDate);
  const sum = (key: "lateMinutes" | "overtimeMinutes") =>
    attendance.reduce((total, row) => total + (row[key] ?? 0), 0);
  return {
    unpaidDays: [...unpaid].filter((day) => employed.has(day)).length,
    notEmployed: (days.length - employed.size) / days.length,
    lateMinutes: sum("lateMinutes"),
    overtimeMinutes: sum("overtimeMinutes"),
  };
}
