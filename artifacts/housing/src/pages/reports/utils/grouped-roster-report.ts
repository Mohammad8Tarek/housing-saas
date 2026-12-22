import { escapeHtml } from "@/lib/html-escape";
import { loadImgDataUrl } from "./export";

/**
 * Generic grouped-roster print document: a branded A4 sheet with a single
 * table that flows across pages, rows split into shaded group bands. Reused by
 * the company / nationality / overstay / checkout reports so they all share
 * one consistent, popup-free print layout.
 */
export interface RosterColumn {
  header: string; // already localized
  key: string; // key into each row object
  align?: "start" | "center" | "end";
  width?: string; // e.g. "90px"
  mono?: boolean;
}

export interface RosterGroup {
  label: string; // band text (already localized)
  meta?: string; // right-aligned band note (e.g. count)
  rows: Record<string, any>[];
}

export interface GroupedRosterOptions {
  title: string; // localized report title
  subtitle?: string; // localized line under the title
  columns: RosterColumn[];
  groups: RosterGroup[];
  propertyName?: string;
  /** the active hotel's own logo (public.properties.logo) */
  propertyLogoUrl?: string;
  settings?: any;
  language?: "ar" | "en";
  embed?: boolean;
  /** show a running serial number as the first column */
  showSerial?: boolean;
}

export const buildGroupedRosterHtml = async (
  opts: GroupedRosterOptions,
): Promise<string> => {
  const {
    title,
    subtitle = "",
    columns,
    groups,
    propertyName = "",
    propertyLogoUrl = "",
    settings,
    language = "ar",
    embed = false,
    showSerial = true,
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

  const colCount = columns.length + (showSerial ? 1 : 0);
  const totalRows = groups.reduce((n, g) => n + g.rows.length, 0);

  const headCells =
    (showSerial
      ? `<th style="width:26px;text-align:center;">${isAr ? "م" : "#"}</th>`
      : "") +
    columns
      .map(
        (c) =>
          `<th style="text-align:${c.align === "center" ? "center" : c.align === "end" ? (isAr ? "left" : "right") : isAr ? "right" : "left"};${c.width ? `width:${c.width};` : ""}">${escapeHtml(c.header)}</th>`,
      )
      .join("");

  let serial = 0;
  const bodyRows =
    groups
      .map((g) => {
        const band = `<tr class="band"><td colspan="${colCount}"><span>${escapeHtml(g.label)}</span>${g.meta ? `<span class="band-meta">${escapeHtml(g.meta)}</span>` : ""}</td></tr>`;
        const rows = g.rows
          .map((r) => {
            serial++;
            const cells =
              (showSerial
                ? `<td style="text-align:center;color:#475569;font-weight:600;">${serial}</td>`
                : "") +
              columns
                .map((c) => {
                  const v = r[c.key];
                  const txt =
                    v === null || v === undefined || v === "" ? "—" : String(v);
                  return `<td style="text-align:${c.align === "center" ? "center" : c.align === "end" ? (isAr ? "left" : "right") : isAr ? "right" : "left"};${c.mono ? "font-family:monospace;font-size:7.5pt;white-space:nowrap;" : ""}">${escapeHtml(txt)}</td>`;
                })
                .join("");
            return `<tr>${cells}</tr>`;
          })
          .join("");
        return band + rows;
      })
      .join("") ||
    `<tr><td colspan="${colCount}" style="text-align:center;padding:14px;color:#94a3b8;">${isAr ? "لا توجد بيانات لعرضها" : "No data to display"}</td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="${isAr ? "ar" : "en"}" dir="${isAr ? "rtl" : "ltr"}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)} - ${escapeHtml(propertyName || (isAr ? "إدارة الإقامة" : "Accommodation Management"))}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family: ${isAr ? "'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif" : "'Segoe UI', Tahoma, Arial, sans-serif"}; direction:${isAr ? "rtl" : "ltr"}; background:#f1f5f9; color:#0f172a; font-size:8pt; line-height:1.3; }
    .print-actions-bar { position:sticky; top:0; z-index:100; background:#0f2a44; color:#fff; padding:10px 24px; display:flex; justify-content:space-between; align-items:center; }
    .btn { padding:6px 14px; border-radius:6px; font-weight:700; font-size:8.5pt; cursor:pointer; font-family:inherit; border:none; }
    .btn-primary { background:#c9a24d; color:#0f2a44; }
    .btn-outline { background:rgba(255,255,255,0.12); color:#fff; border:1px solid rgba(255,255,255,0.25); }
    .sheet { width:210mm; min-height:280mm; margin:12px auto; background:#fff; padding:8mm 8mm 6mm; box-shadow:0 4px 15px rgba(0,0,0,0.08); border-radius:4px; box-sizing:border-box; }
    .header { display:flex; justify-content:space-between; align-items:center; margin-bottom:2px; }
    .header img { max-height:34px; max-width:130px; object-fit:contain; }
    .gold-line { border:none; border-top:2px solid #c9a24d; margin:4px 0 6px; }
    .rep-title { font-size:14pt; font-weight:800; color:#0f2a44; text-align:center; }
    .rep-sub { font-size:7.5pt; color:#64748b; text-align:center; margin-bottom:8px; }
    table { width:100%; border-collapse:collapse; }
    th, td { border:1px solid #cbd5e1; padding:3px 5px; vertical-align:middle; text-align:${isAr ? "right" : "left"}; }
    thead th { background:#0f2a44; color:#fff; font-weight:700; font-size:7.5pt; }
    tr.band td { background:#334155; color:#fff; font-weight:800; font-size:8.5pt; padding:4px 6px; }
    tr.band .band-meta { float:${isAr ? "left" : "right"}; font-weight:600; font-size:7pt; opacity:.9; }
    tr:nth-child(even):not(.band) td { background:#f8fafc; }
    .foot { display:flex; justify-content:space-between; font-size:6.8pt; color:#94a3b8; margin-top:8px; padding-top:4px; border-top:1px solid #e2e8f0; }
    @media print {
      body { background:#fff; }
      .print-actions-bar { display:none !important; }
      .sheet { box-shadow:none; margin:0; width:100%; min-height:auto; padding:6mm 7mm; border-radius:0; }
      thead { display:table-header-group; }
      tr { page-break-inside:avoid; }
      table { page-break-inside:auto; }
      @page { size:A4 portrait; margin:6mm; }
      * { -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }
    }
  </style>
</head>
<body>
  ${
    embed
      ? ""
      : `<div class="print-actions-bar"><div style="font-weight:800;font-size:9.5pt;">${escapeHtml(title)} · ${escapeHtml(propertyName || "")}</div><div style="display:flex;gap:8px;"><button class="btn btn-primary" onclick="window.print()">${isAr ? "طباعة / حفظ PDF" : "Print / Save PDF"}</button><button class="btn btn-outline" onclick="window.close()">${isAr ? "إغلاق" : "Close"}</button></div></div>`
  }
  <div class="sheet">
    <div class="header">
      ${sysLogo ? `<img src="${escapeHtml(sysLogo.dataUrl)}" alt="Logo" />` : `<div style="font-weight:800;color:#0f2a44;font-size:11pt;">BedOps</div>`}
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="text-align:${isAr ? "left" : "right"};font-size:7pt;color:#64748b;">${isAr ? "تاريخ الإصدار" : "Issued"}: ${escapeHtml(today)}</div>
        ${propLogo ? `<img src="${escapeHtml(propLogo.dataUrl)}" alt="Property Logo" />` : ""}
      </div>
    </div>
    <hr class="gold-line" />
    <h1 class="rep-title">${escapeHtml(title)}</h1>
    <div class="rep-sub">${isAr ? "الفندق" : "Property"}: <strong>${escapeHtml(propertyName || (isAr ? "إدارة الإقامة" : "Accommodation Management"))}</strong>${subtitle ? ` · ${escapeHtml(subtitle)}` : ""} · ${isAr ? "الإجمالي" : "Total"}: ${totalRows}</div>
    <table>
      <thead><tr>${headCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
    <div class="foot">
      <span>${isAr ? "تاريخ الطباعة" : "Printed"}: ${escapeHtml(today)}</span>
      <span>${isAr ? "BedOps · إدارة الإقامة" : "BedOps Accommodation Management"}</span>
    </div>
  </div>
  ${embed ? "" : `<script>document.fonts.ready.then(function(){ setTimeout(function(){ window.print(); }, 400); });</script>`}
</body>
</html>`;

  return html;
};
