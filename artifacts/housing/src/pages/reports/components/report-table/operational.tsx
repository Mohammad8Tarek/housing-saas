// Report table columns — operational room/HR reports:
//   out_of_service   — rooms taken out of service / order
//   problem_rooms    — rooms ranked by maintenance ticket volume
//   awaiting_housing — active employees with no current accommodation
import { TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { ReportTableCtx, ReportRowCtx } from "./context";

// ───────────────────────── OUT-OF-SERVICE ROOMS ─────────────────────────
export function OutOfServiceHeader(c: ReportTableCtx) {
  const { ar, H, isVis } = c;
  return (
    <>
      {H(
        "roomNumber",
        ar ? "الغرفة" : "Room",
        "min-w-[90px] whitespace-nowrap",
      )}
      {H(
        "buildingName",
        ar ? "المبنى" : "Building",
        "min-w-[120px] whitespace-nowrap",
      )}
      {isVis("floorName") &&
        H(
          "floorName",
          ar ? "الطابق" : "Floor",
          "min-w-[90px] text-center whitespace-nowrap",
        )}
      {isVis("roomType") &&
        H(
          "roomType",
          ar ? "نوع الغرفة" : "Room Type",
          "min-w-[110px] whitespace-nowrap",
        )}
      {isVis("lostBeds") &&
        H(
          "lostBeds",
          ar ? "أسرّة معطّلة" : "Lost Beds",
          "min-w-[90px] text-center whitespace-nowrap",
        )}
      {isVis("statusLabel") &&
        H(
          "statusLabel",
          ar ? "الحالة" : "Status",
          "min-w-[130px] text-center whitespace-nowrap",
        )}
      {isVis("reason") &&
        H("reason", ar ? "السبب / ملاحظات" : "Reason / Notes", "min-w-[200px]")}
      {isVis("lastUpdated") &&
        H(
          "lastUpdated",
          ar ? "آخر تحديث" : "Last Updated",
          "min-w-[115px] text-center whitespace-nowrap",
        )}
    </>
  );
}

export function OutOfServiceCells(c: ReportRowCtx) {
  const { isVis, row } = c;
  return (
    <>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-bold text-primary">
        {row.roomNumber}
      </TableCell>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs">
        {row.buildingName}
      </TableCell>
      {isVis("floorName") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground text-center">
          {row.floorName}
        </TableCell>
      )}
      {isVis("roomType") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs capitalize">
          {row.roomType}
        </TableCell>
      )}
      {isVis("lostBeds") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-semibold text-center">
          {row.lostBeds}
        </TableCell>
      )}
      {isVis("statusLabel") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          <Badge
            variant="outline"
            className={
              row.rawStatus === "out_of_order"
                ? "bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40 text-xs font-bold"
                : "bg-status-low-bg text-status-low-text border-status-low-text/40 text-xs font-semibold"
            }
          >
            {row.statusLabel}
          </Badge>
        </TableCell>
      )}
      {isVis("reason") && (
        <TableCell
          className="px-3 py-2 text-xs text-muted-foreground max-w-[240px] truncate"
          title={row.reason}
        >
          {row.reason}
        </TableCell>
      )}
      {isVis("lastUpdated") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-mono text-center text-muted-foreground">
          {row.lastUpdated}
        </TableCell>
      )}
    </>
  );
}

// ───────────────────────────── PROBLEM ROOMS ─────────────────────────────
export function ProblemRoomsHeader(c: ReportTableCtx) {
  const { ar, H, isVis } = c;
  return (
    <>
      {H(
        "roomNumber",
        ar ? "الغرفة" : "Room",
        "min-w-[90px] whitespace-nowrap",
      )}
      {H(
        "buildingName",
        ar ? "المبنى" : "Building",
        "min-w-[120px] whitespace-nowrap",
      )}
      {isVis("floorName") &&
        H(
          "floorName",
          ar ? "الطابق" : "Floor",
          "min-w-[90px] text-center whitespace-nowrap",
        )}
      {isVis("totalTickets") &&
        H(
          "totalTickets",
          ar ? "إجمالي الأعطال" : "Total Tickets",
          "min-w-[110px] text-center whitespace-nowrap",
        )}
      {isVis("openTickets") &&
        H(
          "openTickets",
          ar ? "مفتوحة" : "Open",
          "min-w-[80px] text-center whitespace-nowrap",
        )}
      {isVis("topCategory") &&
        H(
          "topCategory",
          ar ? "النوع الأكثر" : "Top Category",
          "min-w-[140px] whitespace-nowrap",
        )}
      {isVis("lastTicketDate") &&
        H(
          "lastTicketDate",
          ar ? "آخر عطل" : "Last Ticket",
          "min-w-[115px] text-center whitespace-nowrap",
        )}
    </>
  );
}

export function ProblemRoomsCells(c: ReportRowCtx) {
  const { isVis, row } = c;
  return (
    <>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-bold text-primary">
        {row.roomNumber}
      </TableCell>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs">
        {row.buildingName}
      </TableCell>
      {isVis("floorName") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground text-center">
          {row.floorName}
        </TableCell>
      )}
      {isVis("totalTickets") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          <Badge
            variant="outline"
            className="bg-slate-50 text-slate-700 border-slate-200 text-xs font-bold"
          >
            {row.totalTickets}
          </Badge>
        </TableCell>
      )}
      {isVis("openTickets") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          {row.openTickets > 0 ? (
            <Badge
              variant="outline"
              className="bg-status-rejected-bg text-status-rejected-text border-status-rejected-text/40 text-xs font-bold"
            >
              {row.openTickets}
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">0</span>
          )}
        </TableCell>
      )}
      {isVis("topCategory") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs">
          {row.topCategory}
        </TableCell>
      )}
      {isVis("lastTicketDate") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-mono text-center text-muted-foreground">
          {row.lastTicketDate}
        </TableCell>
      )}
    </>
  );
}

// ─────────────────────────── AWAITING HOUSING ───────────────────────────
export function AwaitingHousingHeader(c: ReportTableCtx) {
  const { ar, H, isVis } = c;
  return (
    <>
      {H(
        "profileCode",
        ar ? "الكود" : "Code",
        "min-w-[100px] text-center whitespace-nowrap",
      )}
      {H(
        "fullName",
        ar ? "الاسم بالكامل" : "Full Name",
        "min-w-[200px] whitespace-nowrap",
      )}
      {isVis("department") &&
        H(
          "department",
          ar ? "القسم" : "Department",
          "min-w-[140px] whitespace-nowrap",
        )}
      {isVis("jobTitle") &&
        H(
          "jobTitle",
          ar ? "الوظيفة" : "Job Title",
          "min-w-[150px] whitespace-nowrap",
        )}
      {isVis("nationality") &&
        H(
          "nationality",
          ar ? "الجنسية" : "Nationality",
          "min-w-[110px] whitespace-nowrap",
        )}
      {isVis("gender") &&
        H(
          "gender",
          ar ? "الجنس" : "Gender",
          "min-w-[80px] text-center whitespace-nowrap",
        )}
      {isVis("phone") &&
        H(
          "phone",
          ar ? "الهاتف" : "Phone",
          "min-w-[130px] text-center whitespace-nowrap",
        )}
      {isVis("employmentType") &&
        H(
          "employmentType",
          ar ? "نوع التوظيف" : "Employment",
          "min-w-[120px] text-center whitespace-nowrap",
        )}
      {isVis("companyName") &&
        H(
          "companyName",
          ar ? "الشركة" : "Company",
          "min-w-[140px] whitespace-nowrap",
        )}
      {isVis("hireDate") &&
        H(
          "hireDate",
          ar ? "تاريخ التعيين" : "Hire Date",
          "min-w-[115px] text-center whitespace-nowrap",
        )}
    </>
  );
}

export function AwaitingHousingCells(c: ReportRowCtx) {
  const { ar, isVis, row } = c;
  return (
    <>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-mono font-bold text-primary text-center">
        {row.profileCode}
      </TableCell>
      <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-bold text-foreground">
        {row.fullName}
      </TableCell>
      {isVis("department") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
          {row.department}
        </TableCell>
      )}
      {isVis("jobTitle") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-medium">
          {row.jobTitle}
        </TableCell>
      )}
      {isVis("nationality") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs">
          {row.nationality}
        </TableCell>
      )}
      {isVis("gender") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-center">
          {row.gender === "M"
            ? ar
              ? "ذكر"
              : "Male"
            : row.gender === "F"
              ? ar
                ? "أنثى"
                : "Female"
              : row.gender}
        </TableCell>
      )}
      {isVis("phone") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-mono text-center">
          {row.phone}
        </TableCell>
      )}
      {isVis("employmentType") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-center">
          {row.employmentType === "THIRD_PARTY" ? (
            <Badge
              variant="outline"
              className="bg-purple-50 text-purple-700 border-purple-200 text-xs"
            >
              {ar ? "طرف ثالث" : "Third Party"}
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="bg-blue-50 text-blue-700 border-blue-200 text-xs"
            >
              {ar ? "داخلي" : "Internal"}
            </Badge>
          )}
        </TableCell>
      )}
      {isVis("companyName") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">
          {row.companyName}
        </TableCell>
      )}
      {isVis("hireDate") && (
        <TableCell className="whitespace-nowrap px-3 py-2 text-xs font-mono text-center">
          {row.hireDate}
        </TableCell>
      )}
    </>
  );
}
