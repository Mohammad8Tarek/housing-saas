// Report table columns — planning / analytics summaries:
//   available_beds   — free beds by building + gender policy
//   monthly_movement — check-ins vs check-outs per month
//   stay_duration    — residents bucketed by length of stay
import { TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { ReportTableCtx, ReportRowCtx } from "./context";

// ───────────────────────────── AVAILABLE BEDS ─────────────────────────────
export function AvailableBedsHeader(c: ReportTableCtx) {
  const { ar, H, isVis } = c;
  return (
    <>
      {H(
        "buildingName",
        ar ? "المبنى" : "Building",
        "min-w-[140px] whitespace-nowrap",
      )}
      {H(
        "genderPolicy",
        ar ? "سياسة الجنس" : "Gender Policy",
        "min-w-[130px] whitespace-nowrap",
      )}
      {isVis("freeRooms") &&
        H(
          "freeRooms",
          ar ? "غرف بها متاح" : "Rooms with Space",
          "min-w-[120px] text-center whitespace-nowrap",
        )}
      {isVis("freeBeds") &&
        H(
          "freeBeds",
          ar ? "أسرّة شاغرة" : "Free Beds",
          "min-w-[110px] text-center whitespace-nowrap",
        )}
      {isVis("fullyVacantRooms") &&
        H(
          "fullyVacantRooms",
          ar ? "غرف فارغة تمامًا" : "Empty Rooms",
          "min-w-[120px] text-center whitespace-nowrap",
        )}
    </>
  );
}

export function AvailableBedsCells(c: ReportRowCtx) {
  const { isVis, row } = c;
  return (
    <>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-semibold">
        {row.buildingName}
      </TableCell>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs">
        <Badge
          variant="outline"
          className={
            row.bucket === "F"
              ? "bg-pink-50 text-pink-700 border-pink-200 text-xs"
              : row.bucket === "M"
                ? "bg-blue-50 text-blue-700 border-blue-200 text-xs"
                : "bg-slate-50 text-slate-700 border-slate-200 text-xs"
          }
        >
          {row.genderPolicy}
        </Badge>
      </TableCell>
      {isVis("freeRooms") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-center">
          {row.freeRooms}
        </TableCell>
      )}
      {isVis("freeBeds") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          <Badge
            variant="outline"
            className="bg-status-approved-bg text-status-approved-text border-status-approved-text/40 text-xs font-bold"
          >
            {row.freeBeds}
          </Badge>
        </TableCell>
      )}
      {isVis("fullyVacantRooms") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-center text-muted-foreground">
          {row.fullyVacantRooms}
        </TableCell>
      )}
    </>
  );
}

// ──────────────────────────── MONTHLY MOVEMENT ────────────────────────────
export function MonthlyMovementHeader(c: ReportTableCtx) {
  const { ar, H, isVis } = c;
  return (
    <>
      {H("month", ar ? "الشهر" : "Month", "min-w-[110px] whitespace-nowrap")}
      {isVis("checkIns") &&
        H(
          "checkIns",
          ar ? "تسكينات" : "Check-ins",
          "min-w-[100px] text-center whitespace-nowrap",
        )}
      {isVis("checkOuts") &&
        H(
          "checkOuts",
          ar ? "مغادرات" : "Check-outs",
          "min-w-[100px] text-center whitespace-nowrap",
        )}
      {isVis("net") &&
        H(
          "net",
          ar ? "صافي التغيّر" : "Net Change",
          "min-w-[110px] text-center whitespace-nowrap",
        )}
    </>
  );
}

export function MonthlyMovementCells(c: ReportRowCtx) {
  const { isVis, row } = c;
  return (
    <>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-mono font-semibold text-foreground">
        {row.month}
      </TableCell>
      {isVis("checkIns") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          <Badge
            variant="outline"
            className="bg-status-approved-bg text-status-approved-text border-status-approved-text/40 text-xs font-bold"
          >
            {row.checkIns}
          </Badge>
        </TableCell>
      )}
      {isVis("checkOuts") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          <Badge
            variant="outline"
            className="bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40 text-xs font-bold"
          >
            {row.checkOuts}
          </Badge>
        </TableCell>
      )}
      {isVis("net") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          <span
            className={
              row.net > 0
                ? "text-xs font-bold text-status-approved-text"
                : row.net < 0
                  ? "text-xs font-bold text-status-rejected-text"
                  : "text-xs font-semibold text-muted-foreground"
            }
          >
            {row.net > 0 ? `+${row.net}` : row.net}
          </span>
        </TableCell>
      )}
    </>
  );
}

// ───────────────────────────── STAY DURATION ─────────────────────────────
export function StayDurationHeader(c: ReportTableCtx) {
  const { ar, H, isVis } = c;
  return (
    <>
      {H(
        "bucketLabel",
        ar ? "مدة الإقامة" : "Stay Length",
        "min-w-[140px] whitespace-nowrap",
      )}
      {isVis("count") &&
        H(
          "count",
          ar ? "عدد المقيمين" : "Residents",
          "min-w-[110px] text-center whitespace-nowrap",
        )}
      {isVis("percentage") &&
        H(
          "percentage",
          ar ? "النسبة %" : "Percentage",
          "min-w-[110px] text-center whitespace-nowrap",
        )}
      {isVis("avgDays") &&
        H(
          "avgDays",
          ar ? "متوسط الأيام" : "Avg Days",
          "min-w-[110px] text-center whitespace-nowrap",
        )}
    </>
  );
}

export function StayDurationCells(c: ReportRowCtx) {
  const { ar, isVis, row } = c;
  return (
    <>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-semibold text-foreground">
        {row.bucketLabel}
      </TableCell>
      {isVis("count") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          <Badge
            variant="outline"
            className="bg-primary/5 text-gold-muted border-border text-xs font-bold"
          >
            {row.count}
          </Badge>
        </TableCell>
      )}
      {isVis("percentage") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-center font-mono">
          {row.percentage}%
        </TableCell>
      )}
      {isVis("avgDays") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-center text-muted-foreground">
          {row.avgDays} {ar ? "يوم" : "d"}
        </TableCell>
      )}
    </>
  );
}
