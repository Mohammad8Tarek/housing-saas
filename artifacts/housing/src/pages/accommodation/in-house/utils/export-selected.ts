import { exportExcel } from "@/pages/reports/utils/export";
import { printLuxuryReport } from "@/lib/pdf-utils";
import { formatDate } from "@/lib/date-utils";
import { formatNationality } from "@/lib/countries";
import {
  getProfileDisplayName,
  getProfileDisplayJobTitle,
  getProfileDisplayDepartment,
} from "@/lib/profile-display-utils";
import { buildProfileObj, type LookupMaps } from "./profile-helpers";

/**
 * The in-house assignment row shape consumed by the export helpers. Fields
 * are optional because the row is assembled from loosely-typed API data; the
 * export reads whatever is present and falls back otherwise.
 */
export interface AssignmentRow {
  id: number;
  profileId?: string | number;
  roomId?: number | string;
  buildingName?: string;
  floorNumber?: number | string | null;
  roomNumber?: string | number;
  bedNumber?: number;
  isEntireRoom?: boolean;
  checkInDate?: string | Date | null;
  expectedCheckOutDate?: string | Date | null;
  profileCode?: string | number;
  profileNationality?: string;
  phone?: string;
  profileStatus?: string;
  status?: string;
}

type ExportContext = LookupMaps & {
  assignments: AssignmentRow[];
  selectedRows: Set<number>;
  ar: boolean;
};

export function exportSelectedExcel({
  assignments,
  selectedRows,
  ar,
  empMap,
  roomMap,
  buildingMap,
  floorMap,
}: ExportContext) {
  const target = assignments.filter((a) => selectedRows.has(a.id));
  if (target.length === 0) return;
  const rows = target.map((a) => {
    const emp = empMap[a.profileId ?? ""];
    const room = roomMap[a.roomId ?? ""];
    const bName = a.buildingName || (room ? buildingMap[room.buildingId] : "");
    const fNum = a.floorNumber ?? (room ? floorMap[room.floorId]?.number : "");
    const rNum = a.roomNumber || room?.roomNumber || a.roomId || "";

    const profileObj = buildProfileObj(a, emp);

    const fullName =
      getProfileDisplayName(profileObj, ar) || (ar ? "بدون اسم" : "Unknown");
    const code = a.profileCode || emp?.profileId || a.profileId;
    const dept = getProfileDisplayDepartment(profileObj, ar);
    const job = getProfileDisplayJobTitle(profileObj, ar);
    const nat = formatNationality(a.profileNationality || emp?.nationality, ar);

    if (ar) {
      return {
        "كود الساكن": code,
        الاسم: fullName,
        "رقم الغرفة": rNum,
        المبنى: bName,
        الطابق: fNum != null ? fNum : "",
        السرير:
          a.bedNumber || a.isEntireRoom
            ? `سرير ${a.bedNumber || 1}${a.isEntireRoom ? " (غرفة كاملة)" : ""}`
            : "",
        "تاريخ التسكين": formatDate(a.checkInDate, ""),
        "تاريخ المغادرة المتوقع": formatDate(a.expectedCheckOutDate, ""),
        الجنسية: nat,
        الهاتف: emp?.phone || a.phone || "",
        الوظيفة: job,
        القسم: dept,
        الحالة:
          a.profileStatus === "VACATION" || emp?.status === "VACATION"
            ? "في إجازة"
            : a.profileStatus === "LEFT" || emp?.status === "LEFT"
              ? "تمت المغادرة"
              : "مقيم بالسكن",
      };
    }

    return {
      Code: code,
      Name: fullName,
      "Room Number": rNum,
      Building: bName,
      Floor: fNum != null ? fNum : "",
      Bed:
        a.bedNumber || a.isEntireRoom
          ? `Bed ${a.bedNumber || 1}${a.isEntireRoom ? " (Entire Room)" : ""}`
          : "",
      "Check-In Date": formatDate(a.checkInDate, ""),
      "Expected Check-Out": formatDate(a.expectedCheckOutDate, ""),
      Nationality: nat,
      Phone: emp?.phone || a.phone || "",
      "Job Title": job,
      Department: dept,
      Status: a.profileStatus || emp?.status || a.status || "",
    };
  });
  exportExcel(ar ? "المقيمون_بالسكن" : "InHouse_Selected", rows, {
    sheetName: ar ? "المقيمون بالسكن" : "In-House",
    orientation: "landscape",
  });
}

export async function exportSelectedPdf({
  assignments,
  selectedRows,
  ar,
  empMap,
  roomMap,
  buildingMap,
  floorMap,
  allProperties,
  numericPropertyId,
  settings,
}: ExportContext & {
  allProperties: any[];
  numericPropertyId: number | undefined;
  settings: any;
}) {
  const target = assignments.filter((a) => selectedRows.has(a.id));
  if (target.length === 0) return;
  const rows = target.map((a) => {
    const emp = empMap[a.profileId ?? ""];
    const room = roomMap[a.roomId ?? ""];
    const bName = a.buildingName || (room ? buildingMap[room.buildingId] : "");
    const fNum = a.floorNumber ?? (room ? floorMap[room.floorId]?.number : "");
    const rNum = a.roomNumber || room?.roomNumber || a.roomId || "";

    const profileObj = buildProfileObj(a, emp);

    const fullName =
      getProfileDisplayName(profileObj, ar) || (ar ? "بدون اسم" : "Unknown");
    const code = a.profileCode || emp?.profileId || a.profileId;
    const dept = getProfileDisplayDepartment(profileObj, ar);
    const job = getProfileDisplayJobTitle(profileObj, ar);
    const nat = formatNationality(a.profileNationality || emp?.nationality, ar);

    return {
      [ar ? "كود الساكن" : "Code"]: code,
      [ar ? "الاسم" : "Name"]: fullName,
      [ar ? "رقم الغرفة" : "Room"]: rNum,
      [ar ? "المبنى" : "Building"]: bName,
      [ar ? "الطابق" : "Floor"]: fNum != null ? fNum : "",
      [ar ? "السرير" : "Bed"]:
        a.bedNumber || a.isEntireRoom
          ? `${ar ? "سرير " : "Bed "}${a.bedNumber || 1}${a.isEntireRoom ? (ar ? " (غرفة كاملة)" : " (Full)") : ""}`
          : "—",
      [ar ? "تاريخ التسكين" : "Check-in"]: formatDate(a.checkInDate, ""),
      [ar ? "المغادرة المتوقعة" : "Expected Out"]: formatDate(
        a.expectedCheckOutDate,
        "",
      ),
      [ar ? "الجنسية" : "Nationality"]: nat,
      [ar ? "الهاتف" : "Phone"]: emp?.phone || a.phone || "—",
      [ar ? "الوظيفة" : "Job Title"]: job,
      [ar ? "القسم" : "Department"]: dept,
      [ar ? "الحالة" : "Status"]:
        a.profileStatus === "VACATION" || emp?.status === "VACATION"
          ? ar
            ? "في إجازة"
            : "Vacation"
          : a.profileStatus === "LEFT" || emp?.status === "LEFT"
            ? ar
              ? "تمت المغادرة"
              : "Checked Out"
            : ar
              ? "مقيم بالسكن"
              : "In-House",
    };
  });

  await printLuxuryReport({
    activeTab: "assignments",
    title: ar
      ? "كشف المقيمين بالسكن — السكان المحددون"
      : "In-House Selected Residents Report",
    language: ar ? "ar" : "en",
    properties: allProperties,
    activePropertyId: numericPropertyId,
    settings,
    rows,
    orientation: "landscape",
  });
}
