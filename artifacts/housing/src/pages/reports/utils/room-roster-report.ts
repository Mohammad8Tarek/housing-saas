import { escapeHtml } from "@/lib/html-escape";
import {
  getProfileDisplayName,
  getProfileDisplayJobTitle,
  getProfileDisplayDepartment,
} from "@workspace/report-rows/profile-display-utils";
import { loadImgDataUrl } from "./export";

/**
 * Builder for the "Room Occupancy Roster" (كشف المقيمين في الغرف): residents grouped
 * by building → floor → room, one shaded band per room, one row per bed
 * (optionally including blank rows for vacant beds so it prints as a sign-in
 * sheet). Columns: bed, name, job title, department, address, national id,
 * company. Pure function — returns the full printable HTML document.
 */
export interface RoomRosterOptions {
  /** buildings[] from GET /api/dashboard/housing-breakdown */
  buildings: any[];
  propertyName?: string;
  propAddress?: string;
  /** the active hotel's own logo (public.properties.logo) */
  propertyLogoUrl?: string;
  settings?: any;
  language?: "ar" | "en";
  /** when true, render a blank row for each vacant bed (default true) */
  includeEmpty?: boolean;
  /** when true, omit the action bar / auto-print script for iframe embedding */
  embed?: boolean;
}

export const buildRoomRosterHtml = async (
  opts: RoomRosterOptions,
): Promise<string> => {
  const {
    buildings = [],
    propertyName = "",
    propAddress = "",
    propertyLogoUrl = "",
    settings,
    language = "ar",
    includeEmpty = true,
    embed = false,
  } = opts;
  const isAr = language === "ar";

  const sysLogo = settings?.systemLogo
    ? await loadImgDataUrl(settings.systemLogo)
    : null;
  const propLogo = propertyLogoUrl
    ? await loadImgDataUrl(propertyLogoUrl)
    : null;

  const today = new Date().toLocaleDateString(isAr ? "ar-EG" : "en-GB", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const COLS = 7;

  let totalResidents = 0;
  let totalBeds = 0;

  // ── Build the grouped body rows ──────────────────────────────────────────
  const sections: string[] = [];
  for (const b of buildings) {
    const floors = b?.floors || [];
    for (const f of floors) {
      const rooms = f?.rooms || [];
      for (const r of rooms) {
        const residents = (r?.residents || []) as any[];
        const capacity = Math.max(
          Number(r?.capacity) || 0,
          residents.length,
          1,
        );
        totalResidents += residents.length;
        totalBeds += capacity;

        const bandLabel = isAr
          ? `غرفة ${escapeHtml(r?.roomNumber ?? "")} — ${escapeHtml(b?.name ?? "")} · دور ${escapeHtml(f?.floorNumber ?? "")}`
          : `Room ${escapeHtml(r?.roomNumber ?? "")} — ${escapeHtml(b?.name ?? "")} · Floor ${escapeHtml(f?.floorNumber ?? "")}`;

        const band = `<tr class="band"><td colspan="${COLS}">
          <span class="band-room">${bandLabel}</span>
          <span class="band-cap">${isAr ? "السعة" : "Capacity"}: ${capacity} · ${isAr ? "مشغول" : "Occupied"}: ${residents.length}</span>
        </td></tr>`;

        const occupiedRows = residents.map((res, i) => {
          const displayName = getProfileDisplayName(res, isAr);
          const name = escapeHtml(
            displayName && displayName !== "—"
              ? displayName
              : isAr
                ? "مقيم"
                : "Resident",
          );
          const job = escapeHtml(getProfileDisplayJobTitle(res, isAr));
          const dept = escapeHtml(getProfileDisplayDepartment(res, isAr));
          const address = escapeHtml(res?.address || "");
          const nid = escapeHtml(res?.nationalId || "");
          const company = escapeHtml(res?.companyName || "");
          const bed = res?.bedNumber ?? i + 1;
          return `<tr>
            <td class="c-bed">${escapeHtml(bed)}</td>
            <td class="c-name">${name}</td>
            <td>${job || "—"}</td>
            <td>${dept || "—"}</td>
            <td>${address || "—"}</td>
            <td class="c-nid">${nid || "—"}</td>
            <td>${company || "—"}</td>
          </tr>`;
        });

        const emptyRows: string[] = [];
        if (includeEmpty) {
          for (let i = residents.length; i < capacity; i++) {
            emptyRows.push(
              `<tr class="empty"><td class="c-bed">${i + 1}</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`,
            );
          }
        }

        sections.push(band + occupiedRows.join("") + emptyRows.join(""));
      }
    }
  }

  const bodyRows =
    sections.join("") ||
    `<tr><td colspan="${COLS}" style="text-align:center; padding:12px; color:#94a3b8;">${isAr ? "لا توجد غرف أو مقيمين لعرضهم" : "No rooms or residents to display"}</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="${isAr ? "ar" : "en"}" dir="${isAr ? "rtl" : "ltr"}">
<head>
  <meta charset="UTF-8" />
  <title>${isAr ? "كشف المقيمين في الغرف" : "Room Occupancy Roster"} - ${escapeHtml(propertyName || (isAr ? "إدارة الإقامة" : "Accommodation Management"))}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body {
      font-family: ${isAr ? "'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif" : "'Segoe UI', Tahoma, Arial, sans-serif"};
      direction: ${isAr ? "rtl" : "ltr"};
      background: #f1f5f9;
      color: #0f172a;
      font-size: 8pt;
      line-height: 1.3;
    }
    .print-actions-bar {
      position: sticky; top: 0; z-index: 100;
      background: #0f2a44; color: #fff;
      padding: 10px 24px;
      display: flex; justify-content: space-between; align-items: center;
    }
    .btn { padding: 6px 14px; border-radius: 6px; font-weight: 700; font-size: 8.5pt; cursor: pointer; font-family: inherit; border: none; }
    .btn-primary { background: #c9a24d; color: #0f2a44; }
    .btn-outline { background: rgba(255,255,255,0.12); color: #fff; border: 1px solid rgba(255,255,255,0.25); }
    .sheet {
      width: 210mm; min-height: 280mm; margin: 12px auto;
      background: #fff; padding: 8mm 8mm 6mm;
      box-shadow: 0 4px 15px rgba(0,0,0,0.08); border-radius: 4px;
      box-sizing: border-box;
    }
    .header { display:flex; justify-content:space-between; align-items:center; margin-bottom:2px; }
    .header img { max-height: 34px; max-width: 130px; object-fit: contain; }
    .gold-line { border:none; border-top:2px solid #c9a24d; margin:4px 0 6px; }
    .rep-title { font-size: 14pt; font-weight: 800; color:#0f2a44; text-align:center; }
    .rep-sub { font-size: 7.5pt; color:#64748b; text-align:center; margin-bottom:8px; }
    table { width:100%; border-collapse: collapse; }
    th, td { border:1px solid #cbd5e1; padding: 3px 5px; text-align: ${isAr ? "right" : "left"}; vertical-align: middle; }
    thead th { background:#0f2a44; color:#fff; font-weight:700; font-size:7.5pt; }
    tr.band td { background:#334155; color:#fff; font-weight:800; font-size:8.5pt; padding:4px 6px; }
    tr.band .band-cap { float: ${isAr ? "left" : "right"}; font-weight:600; font-size:7pt; opacity:.9; }
    tr.empty td { height: 16px; }
    tr:nth-child(even):not(.band):not(.empty) td { background:#f8fafc; }
    .c-bed { text-align:center; width:26px; font-weight:700; color:#475569; }
    .c-name { font-weight:700; }
    .c-nid { font-family: monospace; font-size:7.5pt; white-space:nowrap; }
    .foot { display:flex; justify-content:space-between; font-size:6.8pt; color:#94a3b8; margin-top:8px; padding-top:4px; border-top:1px solid #e2e8f0; }
    @media print {
      body { background:#fff; }
      .print-actions-bar { display:none !important; }
      .sheet { box-shadow:none; margin:0; width:100%; min-height:auto; padding:6mm 7mm; border-radius:0; }
      thead { display: table-header-group; }
      tr { page-break-inside: avoid; }
      table { page-break-inside: auto; }
      @page { size: A4 portrait; margin: 6mm; }
      * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    }
  </style>
</head>
<body>
  ${
    embed
      ? ""
      : `<div class="print-actions-bar">
    <div style="font-weight:800; font-size:9.5pt;">${isAr ? "كشف المقيمين في الغرف" : "Room Occupancy Roster"} · ${escapeHtml(propertyName || "")}</div>
    <div style="display:flex; gap:8px;">
      <button class="btn btn-primary" onclick="window.print()">${isAr ? "طباعة / حفظ PDF" : "Print / Save PDF"}</button>
      <button class="btn btn-outline" onclick="window.close()">${isAr ? "إغلاق" : "Close"}</button>
    </div>
  </div>`
  }

  <div class="sheet">
    <div class="header">
      ${sysLogo ? `<img src="${escapeHtml(sysLogo.dataUrl)}" alt="Logo" />` : `<div style="font-weight:800; color:#0f2a44; font-size:11pt;">BedOps</div>`}
      <div style="display:flex; align-items:center; gap:10px;">
        <div style="text-align:${isAr ? "left" : "right"}; font-size:7pt; color:#64748b;">
          ${isAr ? "تاريخ الإصدار" : "Issued"}: ${escapeHtml(today)}
        </div>
        ${propLogo ? `<img src="${escapeHtml(propLogo.dataUrl)}" alt="Property Logo" />` : ""}
      </div>
    </div>
    <hr class="gold-line" />
    <h1 class="rep-title">${isAr ? "كشف المقيمين في الغرف" : "Room Occupancy Roster"}</h1>
    <div class="rep-sub">
      ${isAr ? "الفندق" : "Property"}: <strong>${escapeHtml(propertyName || (isAr ? "إدارة الإقامة" : "Accommodation Management"))}</strong>${propAddress ? ` (${escapeHtml(propAddress)})` : ""}
      · ${isAr ? "إجمالي الأسِرّة" : "Total beds"}: ${totalBeds} · ${isAr ? "المقيمون" : "Residents"}: ${totalResidents}
    </div>

    <table>
      <thead>
        <tr>
          <th class="c-bed">${isAr ? "م" : "#"}</th>
          <th>${isAr ? "الاسم" : "Name"}</th>
          <th>${isAr ? "الوظيفة" : "Job Title"}</th>
          <th>${isAr ? "القسم" : "Department"}</th>
          <th>${isAr ? "العنوان" : "Address"}</th>
          <th>${isAr ? "رقم البطاقة" : "National ID"}</th>
          <th>${isAr ? "الشركة" : "Company"}</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows}
      </tbody>
    </table>

    <div class="foot">
      <span>${isAr ? "تاريخ الطباعة" : "Printed"}: ${escapeHtml(today)}</span>
      <span>BedOps Accommodation Management</span>
    </div>
  </div>
  ${
    embed
      ? ""
      : `<script>document.fonts.ready.then(function(){ setTimeout(function(){ window.print(); }, 400); });</script>`
  }
</body>
</html>`;

  return html;
};
