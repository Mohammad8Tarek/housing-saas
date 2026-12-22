import { escapeHtml } from "@/lib/html-escape";
import { loadStyledXlsx, writeSunriseWorkbook } from "@/lib/xlsx-brand";
import { toast } from "sonner";
import { getExportFileName } from "@/lib/date-utils";
import {
  printLuxuryReport,
  REPORT_TAB_TITLES,
  generateAutoKpis,
  formatStatusBadgeHtml,
  type LuxuryReportOptions,
  type ReportKpiCard,
  type ReportColumn,
} from "./luxury-report-engine";

export {
  printLuxuryReport,
  REPORT_TAB_TITLES,
  generateAutoKpis,
  formatStatusBadgeHtml,
  type LuxuryReportOptions,
  type ReportKpiCard,
  type ReportColumn,
};

export interface ExcelExportOptions {
  orientation?: "landscape" | "portrait";
  isArabic?: boolean;
  sheetTitle?: string;
  sheetName?: string;
  filenamePrefix?: string;
}

export const exportExcel = async (
  activeTab: string,
  rows: Record<string, any>[],
  options?: ExcelExportOptions,
) => {
  const isAr = options?.isArabic ?? true;
  if (!rows || !rows.length) {
    toast.warning(
      isAr
        ? "لا توجد بيانات مطابقة لتصديرها إلى Excel"
        : "No matching records found to export to Excel",
    );
    return;
  }

  // 1. Generate worksheet from json rows
  const XLSX = await loadStyledXlsx();
  const ws = XLSX.utils.json_to_sheet(rows);

  // 2. Compute intelligent column widths (wch) dynamically from headers and cell content
  const headers = Object.keys(rows[0] || {});
  const colWidths = headers.map((header) => {
    let maxCharLen = header.length;
    const sampleLimit = Math.min(rows.length, 500);
    for (let r = 0; r < sampleLimit; r++) {
      const val = rows[r][header];
      if (val !== null && val !== undefined) {
        const strVal = String(val).trim();
        maxCharLen = Math.max(maxCharLen, strVal.length);
      }
    }
    const normH = header.toLowerCase();
    const isIdOrCode =
      /code|كود|#|id|phone|هاتف|mobile|room|غرفة|bed|سرير|status|حالة|gender|نوع|level|درجة/i.test(
        normH,
      );
    const isLongText =
      /notes|ملاحظات|reason|سبب|detail|تفاصيل|address|عنوان|comment|تعليق|action|إجراء/i.test(
        normH,
      );

    if (isIdOrCode) {
      return {
        wch: Math.min(26, Math.max(10, Math.ceil(maxCharLen * 1.15) + 2)),
      };
    }
    if (isLongText) {
      return {
        wch: Math.min(60, Math.max(26, Math.ceil(maxCharLen * 1.1) + 3)),
      };
    }
    return {
      wch: Math.min(48, Math.max(14, Math.ceil(maxCharLen * 1.15) + 3)),
    };
  });
  ws["!cols"] = colWidths;

  // 3. Freeze top header row and set Right-to-Left sheet view if Arabic
  ws["!views"] = [
    {
      state: "frozen",
      ySplit: 1,
      xSplit: 0,
      activeCell: "A2",
      showGridLines: true,
      rightToLeft: isAr,
    },
  ];

  // 4. Set AutoFilter across all populated columns
  if (ws["!ref"]) {
    ws["!autofilter"] = { ref: ws["!ref"] };
  }

  // 5. Print Setup: Fit all columns to 1 page wide, auto orientation, A4 paper size
  const autoOrientation =
    options?.orientation || (headers.length >= 7 ? "landscape" : "portrait");
  ws["!pageSetup"] = {
    orientation: autoOrientation,
    paperSize: 9, // A4 paper size
    fitToWidth: 1,
    fitToHeight: 0, // automatic vertical pages
    scale: 100,
  };

  // 6. Professional print margins (0.5 inch margins)
  ws["!margins"] = {
    left: 0.5,
    right: 0.5,
    top: 0.75,
    bottom: 0.75,
    header: 0.3,
    footer: 0.3,
  };

  // 7. Create workbook and add sheet with clean title
  const wb = XLSX.utils.book_new();
  const rawSheetName =
    options?.sheetTitle ||
    (REPORT_TAB_TITLES[activeTab]
      ? isAr
        ? REPORT_TAB_TITLES[activeTab].ar
        : REPORT_TAB_TITLES[activeTab].en
      : activeTab);
  const cleanSheetName = rawSheetName.slice(0, 31).replace(/[\\/?*[\]]/g, "_");
  XLSX.utils.book_append_sheet(wb, ws, cleanSheetName);

  // 8. Output filename conforming to DD-MM-YYYY format
  const filePrefix = options?.filenamePrefix || `${activeTab}_Report`;
  await writeSunriseWorkbook(wb, getExportFileName(filePrefix, "xlsx"), {
    rtl: isAr,
  });
  toast.success(
    isAr
      ? `تم تصدير ${rows.length} سجل بنجاح إلى ملف Excel جاهز للطباعة!`
      : `Successfully exported ${rows.length} records to print-ready Excel!`,
  );
};

export const loadImgDataUrl = async (
  url: string,
): Promise<{ dataUrl: string; w: number; h: number } | null> => {
  if (!url) return null;
  if (url.startsWith("data:")) {
    return { dataUrl: url, w: 200, h: 80 };
  }
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject();
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width || 200;
    canvas.height = img.naturalHeight || img.height || 80;
    canvas.getContext("2d")?.drawImage(img, 0, 0);
    return {
      dataUrl: canvas.toDataURL("image/png"),
      w: canvas.width,
      h: canvas.height,
    };
  } catch {
    return null;
  }
};

export interface AnalyticsReportOptions {
  analytics: any;
  stats?: any;
  rooms: any[];
  profiles: any[];
  buildings?: any[];
  floors?: any[];
  evalStats: any;
  properties: any[];
  propId: number | undefined;
  activePropertyId: number | undefined;
  settings: any;
  language?: "ar" | "en";
  /**
   * When true, omit the sticky action bar and the auto-print <script> so the
   * document can be embedded in an in-app preview iframe (the modal supplies
   * its own print controls). Defaults to false (standalone print window).
   */
  embed?: boolean;
}

/**
 * Pure builder: returns the full printable HTML document for the Analytics
 * report. Kept separate from printing so the markup can be rendered/tested
 * headlessly (no window/DOM side effects beyond optional logo loading).
 */
export const buildAnalyticsReportHtml = async (
  opts: AnalyticsReportOptions,
): Promise<string> => {
  const {
    analytics,
    stats,
    rooms,
    profiles,
    buildings = [],
    floors = [],
    evalStats,
    properties,
    propId,
    activePropertyId,
    settings,
    language = "ar",
    embed = false,
  } = opts;
  const isAr = language === "ar";
  const propObj = properties.find(
    (p: any) => p.id === (propId ?? activePropertyId),
  );
  const propName = propObj?.name ?? "";
  const propAddress = propObj?.address || "";

  const sysLogo = settings?.systemLogo
    ? await loadImgDataUrl(settings.systemLogo)
    : null;
  const propLogo =
    propObj?.logo && propObj.logo !== settings?.systemLogo
      ? await loadImgDataUrl(propObj.logo)
      : null;
  const today = new Date().toLocaleDateString(isAr ? "ar-EG" : "en-GB", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const occRate = analytics?.occRate ?? 0;
  const occColor =
    occRate >= 90 ? "#ef4444" : occRate >= 75 ? "#f59e0b" : "#10b981";

  // ── 1. Buildings Table Rows ──
  const bldgRows = (analytics?.byBuilding || [])
    .map((b: any) => {
      const rate = b.rate ?? 0;
      const bColor =
        rate >= 90 ? "#ef4444" : rate >= 75 ? "#f59e0b" : "#10b981";
      const availBeds =
        b.availableBeds ??
        Math.max(0, (b.capacity || 0) - (b.currentOccupancy || 0));
      return `<tr>
      <td style="font-weight:700;">${escapeHtml(b.name || (isAr ? "مبنى" : "Building"))} <span style="font-size:6pt; color:#64748b; font-weight:normal;">(${escapeHtml(b.code || "")})</span></td>
      <td style="text-align:center;">${b.totalRooms ?? 0}</td>
      <td style="text-align:center; font-weight:600;">${b.capacity ?? 0}</td>
      <td style="text-align:center; font-weight:700; color:#1d4ed8;">${b.currentOccupancy ?? 0}</td>
      <td style="text-align:center; color:#15803d; font-weight:700;">${availBeds}</td>
      <td style="text-align:center; color:#ea580c;">${b.maintRooms ?? 0}</td>
      <td style="text-align:center; color:#64748b;">${b.dirtyRooms ?? 0}</td>
      <td style="text-align:center;">
        <div style="display:flex; align-items:center; gap:4px; justify-content:center;">
          <div style="flex:1; max-width:45px; height:5px; background:#e2e8f0; border-radius:2px; overflow:hidden;">
            <div style="width:${rate}%; height:100%; background:${bColor};"></div>
          </div>
          <span style="font-weight:800; font-size:7pt; color:${bColor};">${rate}%</span>
        </div>
      </td>
    </tr>`;
    })
    .join("");

  // ── 2. Floors Table Rows ──
  const floorRows = (analytics?.byFloor || [])
    .slice(0, 10)
    .map((f: any) => {
      const rate = f.rate ?? 0;
      const fColor =
        rate >= 90 ? "#ef4444" : rate >= 75 ? "#f59e0b" : "#10b981";
      return `<tr>
      <td style="font-weight:600;">${escapeHtml(f.name)}</td>
      <td style="font-size:6.5pt; color:#475569;">${escapeHtml(f.buildingName)}</td>
      <td style="text-align:center;">${f.totalRooms}</td>
      <td style="text-align:center; font-weight:600;">${f.capacity}</td>
      <td style="text-align:center; font-weight:700; color:#1d4ed8;">${f.occupied}</td>
      <td style="text-align:center; color:#15803d; font-weight:700;">${f.availableBeds}</td>
      <td style="text-align:center; font-weight:800; color:${fColor};">${rate}%</td>
    </tr>`;
    })
    .join("");

  // ── 3. Room Types Rows ──
  const typeRows = (analytics?.byType || [])
    .slice(0, 6)
    .map((t: any) => {
      const rate = t.rate ?? 0;
      const tColor =
        rate >= 90 ? "#ef4444" : rate >= 75 ? "#f59e0b" : "#10b981";
      return `<tr>
      <td style="font-weight:600;">${escapeHtml(t.type || (isAr ? "قياسية" : "Standard"))}</td>
      <td style="text-align:center;">${t.rooms ?? 0}</td>
      <td style="text-align:center;">${t.capacity ?? 0}</td>
      <td style="text-align:center; font-weight:700; color:#1d4ed8;">${t.occupied ?? 0}</td>
      <td style="text-align:center; font-weight:700; color:${tColor};">${rate}%</td>
    </tr>`;
    })
    .join("");

  // ── 4. Comprehensive Department Quotas Rows & Totals ──
  const depts = analytics?.byDept || [];
  const totalDeptResidents = depts.reduce(
    (acc: number, d: any) => acc + (d.residentCount ?? d.count ?? 0),
    0,
  );
  const totalDeptRooms = depts.reduce(
    (acc: number, d: any) => acc + (d.roomsCount ?? 0),
    0,
  );
  const totalDeptOccBeds = depts.reduce(
    (acc: number, d: any) => acc + (d.occupiedBeds ?? 0),
    0,
  );
  const totalDeptAvailBeds = depts.reduce(
    (acc: number, d: any) => acc + (d.availableBeds ?? 0),
    0,
  );
  const totalDeptCapacity = depts.reduce(
    (acc: number, d: any) => acc + (d.capacity ?? 0),
    0,
  );
  const totalDeptMales = depts.reduce(
    (acc: number, d: any) => acc + (d.maleCount ?? 0),
    0,
  );
  const totalDeptFemales = depts.reduce(
    (acc: number, d: any) => acc + (d.femaleCount ?? 0),
    0,
  );

  const deptRowsFull = depts
    .map((d: any) => {
      return `<tr>
      <td style="font-weight:600;">
        ${escapeHtml(d.dept || (isAr ? "عام" : "General"))}
        ${d.roomsSummary ? `<div style="font-size:5.5pt; color:#64748b; font-weight:normal;">${isAr ? "غرف:" : "Rooms:"} ${escapeHtml(d.roomsSummary)}</div>` : ""}
      </td>
      <td style="text-align:center; font-weight:700; color:#1d4ed8;">${d.residentCount ?? d.count ?? 0}</td>
      <td style="text-align:center;">
        <span style="display:inline-block; padding:1px 5px; border-radius:4px; background:#f1f5f9; font-weight:700; font-size:6.5pt;">${d.shareOfHousing || d.percentage || 0}%</span>
      </td>
      <td style="text-align:center; font-weight:600;">${d.roomsCount ?? 0}</td>
      <td style="text-align:center; font-weight:700; color:#1d4ed8;">${d.occupiedBeds ?? 0}</td>
      <td style="text-align:center; font-weight:700; color:#15803d;">${d.availableBeds ?? 0}</td>
      <td style="text-align:center; color:#64748b;">${d.capacity ?? 0}</td>
      <td style="text-align:center; font-size:6.2pt; white-space:nowrap;">
        <span style="color:#1d4ed8; font-weight:bold;">${d.maleCount ?? 0}</span> / <span style="color:#7c3aed; font-weight:bold;">${d.femaleCount ?? 0}</span>
      </td>
      <td style="font-size:6pt; color:#475569;">${escapeHtml(d.buildingsList || "—")}</td>
    </tr>`;
    })
    .join("");

  // ── 5. Nationalities Rows ──
  const natRows = (analytics?.byNationality || [])
    .slice(0, 5)
    .map((n: any) => {
      return `<tr>
      <td style="font-weight:600;">${escapeHtml(n.nationality || (isAr ? "غير محدد" : "Unspecified"))}</td>
      <td style="text-align:center; font-weight:700; color:#0f2a44;">${n.count ?? 0}</td>
      <td style="text-align:center; font-size:6.5pt; color:#64748b;">${n.percentage ?? 0}%</td>
    </tr>`;
    })
    .join("");

  // ── 6. Render Inline SVG Vector Chart for Occupancy History Trajectory ──
  const history = analytics?.occupancyHistory || [];
  const svgW = 460;
  const svgH = 82;
  const padL = 28;
  const padR = 15;
  const padT = 12;
  const padB = 22;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const maxVal =
    Math.max(...history.map((h: any) => Number(h.occupancy) || 0), 10) * 1.15;
  const minVal = 0;
  const pts = history.map((h: any, i: number) => {
    const x = padL + (i / Math.max(1, history.length - 1)) * plotW;
    const y =
      padT +
      plotH -
      (((Number(h.occupancy) || 0) - minVal) / (maxVal - minVal)) * plotH;
    return { x, y, ...h };
  });
  const pathD = pts.reduce(
    (acc: string, p: any, i: number) =>
      `${acc} ${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
    "",
  );
  const areaD =
    pts.length > 0
      ? `${pathD} L ${pts[pts.length - 1]?.x ?? 0} ${padT + plotH} L ${pts[0]?.x ?? 0} ${padT + plotH} Z`
      : "";

  const chartSvg =
    history.length > 0
      ? `
    <svg width="100%" height="75" viewBox="0 0 ${svgW} ${svgH}" style="overflow:visible;">
      <defs>
        <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.25"/>
          <stop offset="100%" stop-color="#3b82f6" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${svgW - padR}" y2="${padT}" stroke="#f1f5f9" stroke-dasharray="3,3"/>
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${svgW - padR}" y2="${padT + plotH / 2}" stroke="#f1f5f9" stroke-dasharray="3,3"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${svgW - padR}" y2="${padT + plotH}" stroke="#e2e8f0"/>
      <path d="${areaD}" fill="url(#chartGrad)"/>
      <path d="${pathD}" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      ${pts
        .map(
          (p: any) => `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.5" fill="#ffffff" stroke="#2563eb" stroke-width="1.6"/>
        <text x="${p.x.toFixed(1)}" y="${padT + plotH + 13}" font-size="6.5pt" font-family="Cairo, sans-serif" text-anchor="middle" fill="#64748b">${escapeHtml(p.month)}</text>
        <text x="${p.x.toFixed(1)}" y="${(p.y - 4).toFixed(1)}" font-size="6.5pt" font-weight="bold" font-family="Cairo, sans-serif" text-anchor="middle" fill="#1e40af">${p.occupancy}</text>
      `,
        )
        .join("")}
    </svg>
  `
      : `<div style="text-align:center; padding:12px; color:#94a3b8; font-size:7pt;">${isAr ? "لا توجد بيانات مسار زمني" : "No trend data available"}</div>`;

  const html = `<!DOCTYPE html>
<html lang="${isAr ? "ar" : "en"}" dir="${isAr ? "rtl" : "ltr"}">
<head>
  <meta charset="UTF-8" />
  <title>${isAr ? "تقرير التحليلات والإحصائيات الشاملة" : "Housing Analytics Report"} - ${escapeHtml(propName || (isAr ? "إدارة الإقامة" : "Accommodation Management"))}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body {
      font-family: ${isAr ? "'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif" : "'Inter', 'Segoe UI', Tahoma, Arial, sans-serif"};
      direction: ${isAr ? "rtl" : "ltr"};
      background: #f1f5f9;
      color: #0f172a;
      font-size: 7.2pt;
      line-height: 1.35;
    }
    .print-actions-bar {
      position: sticky;
      top: 0;
      z-index: 100;
      background: #0f2a44;
      color: #ffffff;
      padding: 10px 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    }
    .btn {
      padding: 6px 14px;
      border-radius: 6px;
      font-weight: 700;
      font-size: 8.5pt;
      cursor: pointer;
      font-family: inherit;
      border: none;
      transition: all 0.15s ease;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn-primary { background: #c9a24d; color: #0f2a44; }
    .btn-primary:hover { background: #e0be6c; }
    .btn-outline { background: rgba(255,255,255,0.12); color: #fff; border: 1px solid rgba(255,255,255,0.25); }
    .btn-outline:hover { background: rgba(255,255,255,0.2); }
    .page-sheet {
      width: 210mm;
      min-height: 280mm;
      margin: 12px auto;
      background: #ffffff;
      padding: 6mm 8mm 5mm;
      box-shadow: 0 4px 15px rgba(0,0,0,0.08);
      border-radius: 4px;
      box-sizing: border-box;
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    /* Break BEFORE each sheet except the first. This never forces a break
       after the last sheet, so trailing nodes (e.g. the print script) can't
       produce a blank final page. */
    .page-sheet + .page-sheet {
      page-break-before: always;
    }
    .page-sheet:last-child {
      margin-bottom: 25px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 2px;
    }
    .header img { max-height: 32px; max-width: 120px; object-fit: contain; }
    .gold-line { border: none; border-top: 2px solid #c9a24d; margin: 3px 0 5px; }
    .rep-title {
      font-size: 12pt;
      font-weight: 800;
      color: #0f2a44;
      text-align: center;
      margin-bottom: 1px;
    }
    .rep-sub {
      font-size: 6.8pt;
      color: #64748b;
      text-align: center;
      margin-bottom: 5px;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      margin-bottom: 5px;
    }
    .kpi-card {
      padding: 4px 6px;
      border-radius: 4px;
      border: 1px solid #e2e8f0;
      background: #fafbfc;
      text-align: center;
      position: relative;
      overflow: hidden;
    }
    .kpi-card::before {
      content: '';
      position: absolute;
      top: 0; left: 0; right: 0;
      height: 2px;
      background: #c9a24d;
    }
    .kpi-card.green::before { background: #16a34a; }
    .kpi-card.blue::before { background: #2563eb; }
    .kpi-card.orange::before { background: #ea580c; }
    .kpi-card.indigo::before { background: #6366f1; }
    .kpi-val { font-size: 11.5pt; font-weight: 900; line-height: 1.1; }
    .kpi-label { font-size: 6.2pt; font-weight: 700; color: #64748b; margin-top: 1px; }
    .occ-gauge-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 4px 8px;
      margin-bottom: 5px;
    }
    .ops-grid {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 4px;
      margin-bottom: 5px;
    }
    .ops-box {
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      padding: 3.5px;
      text-align: center;
      background: #fafbfc;
    }
    .ops-val { font-size: 9pt; font-weight: 800; font-family: monospace; }
    .ops-lbl { font-size: 5.8pt; color: #64748b; font-weight: 600; margin-top: 1px; }
    .sec-head {
      font-size: 7.5pt;
      font-weight: 800;
      color: #0f2a44;
      margin: 4px 0 2px;
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .sec-head::before {
      content: '';
      display: inline-block;
      width: 3px;
      height: 9px;
      background: #c9a24d;
      border-radius: 1px;
    }
    table { width: 100%; border-collapse: collapse; margin-bottom: 4px; font-size: 6.6pt; }
    th, td { border: 1px solid #e2e8f0; padding: 2.2px 4px; text-align: ${isAr ? "right" : "left"}; }
    th { background: #0f2a44; color: #ffffff; font-weight: 700; }
    tr:nth-child(even) td { background: #f8fafc; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-bottom: 3px; }
    .sig-block {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px solid #e2e8f0;
    }
    .sig-box {
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 4px 6px;
      text-align: center;
      background: #fafbfc;
    }
    .sig-name { font-weight: 700; font-size: 6.8pt; color: #0f2a44; margin-bottom: 12px; }
    .sig-line { border-top: 1px dashed #94a3b8; margin: 0 8px 3px; }
    .foot {
      display: flex;
      justify-content: space-between;
      font-size: 6.2pt;
      color: #94a3b8;
      margin-top: 6px;
      padding-top: 3px;
      border-top: 1px solid #e2e8f0;
    }
    @media print {
      body { background: #ffffff; margin: 0; padding: 0; }
      .print-actions-bar { display: none !important; }
      .page-sheet {
        box-shadow: none;
        margin: 0;
        padding: 5mm 7mm 4mm;
        width: 100%;
        min-height: auto;
        overflow: visible;
        display: block;
      }
      .page-sheet + .page-sheet {
        page-break-before: always;
      }
      /* Let long tables flow across physical pages instead of being
         clipped or forcing blank pages. Repeat headers/footers, and keep
         individual rows and small atomic blocks from splitting. */
      table { page-break-inside: auto; }
      thead { display: table-header-group; }
      tfoot { display: table-footer-group; }
      tr { page-break-inside: avoid; page-break-after: auto; }
      svg, img, .kpi-grid, .ops-grid, .occ-gauge-box, .sig-block {
        page-break-inside: avoid;
      }
      .sec-head { page-break-after: avoid; }
      @page {
        size: A4 portrait;
        margin: 4mm 6mm;
      }
      * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    }
  </style>
</head>
<body>
  ${
    embed
      ? ""
      : `<div class="print-actions-bar">
    <div style="font-weight:800; font-size:9.5pt;">
      ${isAr ? "تقرير التحليلات والإحصائيات الشاملة لإدارة الإقامة" : "Executive Housing Analytics Report"} · ${escapeHtml(propName || (isAr ? "سكن العاملين" : "Staff Housing"))}
    </div>
    <div style="display:flex; gap:8px;">
      <button class="btn btn-primary" onclick="window.print()">${isAr ? "طباعة / حفظ كـ PDF (تقرير تنفيذي شامل)" : "Print / Save PDF (Executive Report)"}</button>
      <button class="btn btn-outline" onclick="window.close()">${isAr ? "إغلاق" : "Close"}</button>
    </div>
  </div>`
  }

  <!-- ══════════════════════════════════════════════════════════════ -->
  <!-- PAGE 1: Executive Overview, Capacity, Movement & Buildings   -->
  <!-- ══════════════════════════════════════════════════════════════ -->
  <div class="page-sheet">
    <div>
      <div class="header">
        ${propLogo ? `<img src="${escapeHtml(propLogo.dataUrl)}" alt="Logo" />` : "<div></div>"}
        ${sysLogo ? `<img src="${escapeHtml(sysLogo.dataUrl)}" alt="BedOps Logo" />` : `<div style="font-weight:800; color:#0f2a44; font-size:10pt;">BedOps</div>`}
      </div>
      <hr class="gold-line" />
      <h1 class="rep-title">${isAr ? "تقرير التحليلات والإحصائيات الشاملة لإدارة الإقامة" : "Executive Housing Analytics & Performance Insights"}</h1>
      <div class="rep-sub">
        ${isAr ? "الفندق:" : "Property:"} <strong>${escapeHtml(propName || (isAr ? "كافة الفنادق" : "All Properties"))}</strong> ${propAddress ? `(${propAddress})` : ""} · ${isAr ? "تاريخ الإصدار:" : "Date:"} ${escapeHtml(today)} · ${isAr ? "صفحة 1 من 2" : "Page 1 of 2"}
      </div>

      <!-- 8 KPI CARDS -->
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-val" style="color:#0f2a44;">${rooms.length}</div>
          <div class="kpi-label">${isAr ? "إجمالي الغرف" : "Total Rooms"}</div>
        </div>
        <div class="kpi-card green">
          <div class="kpi-val" style="color:#16a34a;">${analytics?.availableRooms ?? 0}</div>
          <div class="kpi-label">${isAr ? "غرف شاغرة جاهزة" : "Clean Ready Rooms"}</div>
        </div>
        <div class="kpi-card blue">
          <div class="kpi-val" style="color:#2563eb;">${analytics?.occupiedRooms ?? 0}</div>
          <div class="kpi-label">${isAr ? "غرف مشغولة" : "Occupied Rooms"}</div>
        </div>
        <div class="kpi-card orange">
          <div class="kpi-val" style="color:#ea580c;">${analytics?.maintRooms ?? 0}</div>
          <div class="kpi-label">${isAr ? "غرف صيانة/خارج الخدمة" : "OOO / Out of Service"}</div>
        </div>
        <div class="kpi-card indigo">
          <div class="kpi-val" style="color:#4f46e5;">${analytics?.totalCapacity ?? 0}</div>
          <div class="kpi-label">${isAr ? "إجمالي طاقة الأسِرّة" : "Total Bed Capacity"}</div>
        </div>
        <div class="kpi-card green">
          <div class="kpi-val" style="color:#16a34a;">${analytics?.availableBeds ?? 0}</div>
          <div class="kpi-label">${isAr ? "أسِرّة شاغرة متاحة" : "Available Vacant Beds"}</div>
        </div>
        <div class="kpi-card blue">
          <div class="kpi-val" style="color:#2563eb;">${analytics?.totalOccupied ?? 0}</div>
          <div class="kpi-label">${isAr ? "أسِرّة مشغولة" : "Occupied Beds"}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val" style="color:${occColor};">${occRate}%</div>
          <div class="kpi-label">${isAr ? "معدل إشغال الأسِرّة" : "Bed Occupancy Rate"}</div>
        </div>
      </div>

      <!-- Occupancy Progress Gauge -->
      <div class="occ-gauge-box">
        <div style="display:flex; justify-content:space-between; font-size:6.8pt; margin-bottom:2px;">
          <span style="font-weight:700; color:#0f2a44;">${isAr ? `معدل الإشغال الفعلي للأسِرّة: ${occRate}%` : `Actual Bed Occupancy Rate: ${occRate}%`}</span>
          <span style="color:#64748b;">${isAr ? `${analytics?.totalOccupied ?? 0} سرير مشغول من أصل ${analytics?.totalCapacity ?? 0} سرير (متاح ${analytics?.availableBeds ?? 0} سرير شاغر)` : `${analytics?.totalOccupied ?? 0} beds occupied of ${analytics?.totalCapacity ?? 0} total (${analytics?.availableBeds ?? 0} vacant)`}</span>
        </div>
        <div style="width:100%; height:5px; background:#e2e8f0; border-radius:3px; overflow:hidden;">
          <div style="width:${Math.min(100, Math.max(2, occRate))}%; height:100%; background:${occColor}; border-radius:3px;"></div>
        </div>
      </div>

      <!-- Operational Movements Bar -->
      <div class="sec-head">${isAr ? "ملخص الحركة اليومية والعمليات الفندقية اللحظية" : "Daily Turnaround & Front Office Operations"}</div>
      <div class="ops-grid">
        <div class="ops-box">
          <div class="ops-val" style="color:#16a34a;">${analytics?.todayArrivals ?? 0}</div>
          <div class="ops-lbl">${isAr ? "وصول متوقع اليوم" : "Today Arrivals"}</div>
        </div>
        <div class="ops-box">
          <div class="ops-val" style="color:#dc2626;">${analytics?.todayDepartures ?? 0}</div>
          <div class="ops-lbl">${isAr ? "مغادرة متوقعة اليوم" : "Today Departures"}</div>
        </div>
        <div class="ops-box">
          <div class="ops-val" style="color:#2563eb;">${(analytics?.netMovement ?? 0) >= 0 ? "+" + (analytics?.netMovement ?? 0) : analytics?.netMovement}</div>
          <div class="ops-lbl">${isAr ? "صافي حركة اليوم" : "Net Movement"}</div>
        </div>
        <div class="ops-box">
          <div class="ops-val" style="color:#0f2a44;">${analytics?.upcomingReservations ?? 0}</div>
          <div class="ops-lbl">${isAr ? "حجوزات قادمة" : "Upcoming Bookings"}</div>
        </div>
        <div class="ops-box">
          <div class="ops-val" style="color:#ea580c;">${analytics?.expiringContracts ?? 0}</div>
          <div class="ops-lbl">${isAr ? "عقود تنتهي (30 يوم)" : "Expiring Contracts"}</div>
        </div>
        <div class="ops-box">
          <div class="ops-val" style="color:#4f46e5;">${analytics?.activeHostings ?? 0}</div>
          <div class="ops-lbl">${isAr ? "استضافات نشطة" : "Active Hostings"}</div>
        </div>
      </div>

      <!-- 2-Column Hub: Trend Chart & Housekeeping (Left) + Room Types Breakdown (Right) -->
      <div class="grid-2">
        <div>
          <!-- Chart -->
          <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:5px; padding:4px 6px; margin-bottom:4px;">
            <div style="display:flex; justify-content:space-between; font-size:6.8pt; font-weight:700; color:#0f2a44; margin-bottom:1px;">
              <span>${isAr ? "مسار تطور الإشغال الفعلي (آخر 6 أشهر)" : "Occupancy Trend (Last 6 Months)"}</span>
              <span style="font-size:6pt; color:#64748b; font-weight:normal;">${isAr ? "بيانات لحظية" : "Live data"}</span>
            </div>
            ${chartSvg}
          </div>

          <!-- Housekeeping Readiness -->
          <div class="sec-head">${isAr ? "مؤشرات جاهزية ونظافة الغرف (Housekeeping Turnover)" : "Housekeeping Readiness & Room Turnover"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "الحالة" : "Status"}</th>
                <th style="text-align:center;">${isAr ? "شاغر نظيف" : "Vacant Clean"}</th>
                <th style="text-align:center;">${isAr ? "شاغر متسخ" : "Vacant Dirty"}</th>
                <th style="text-align:center;">${isAr ? "مشغول نظيف" : "Occ Clean"}</th>
                <th style="text-align:center;">${isAr ? "مشغول متسخ" : "Occ Dirty"}</th>
                <th style="text-align:center;">${isAr ? "غرفة كاملة" : "Full Lock"}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="font-weight:700;">${isAr ? "العدد" : "Count"}</td>
                <td style="text-align:center; font-weight:700; color:#16a34a;">${analytics?.cleanReadyRooms ?? 0}</td>
                <td style="text-align:center; font-weight:700; color:#ea580c;">${analytics?.dirtyRooms ?? 0}</td>
                <td style="text-align:center; font-weight:700; color:#2563eb;">${analytics?.occupiedCleanRooms ?? 0}</td>
                <td style="text-align:center; font-weight:700; color:#dc2626;">${analytics?.occupiedDirtyRooms ?? 0}</td>
                <td style="text-align:center; font-weight:700; color:#4f46e5;">${analytics?.entireRoomLocks ?? 0}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div>
          <!-- Room Types Breakdown -->
          <div class="sec-head">${isAr ? "الإشغال بحسب تصنيف وفئات الغرف" : "Room Categories & Types Breakdown"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "فئة ونوع الغرفة" : "Room Type"}</th>
                <th style="text-align:center; width:45px;">${isAr ? "الغرف" : "Rooms"}</th>
                <th style="text-align:center; width:50px;">${isAr ? "الأسِرّة" : "Beds"}</th>
                <th style="text-align:center; width:50px;">${isAr ? "المشغول" : "Occ"}</th>
                <th style="text-align:center; width:55px;">${isAr ? "النسبة" : "Rate %"}</th>
              </tr>
            </thead>
            <tbody>
              ${typeRows || `<tr><td colspan="5" style="text-align:center;">${isAr ? "لا توجد بيانات" : "No data available"}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Buildings Full Summary Table (Fills bottom of Page 1) -->
      <div class="sec-head">${isAr ? "إشغال واستيعاب المباني السكنية بالكامل (Structural Buildings)" : "Structural Buildings & Capacity Overview"}</div>
      <table>
        <thead>
          <tr>
            <th>${isAr ? "اسم المبنى السكني" : "Building Name"}</th>
            <th style="text-align:center; width:45px;">${isAr ? "الغرف" : "Rooms"}</th>
            <th style="text-align:center; width:50px;">${isAr ? "سعة الأسِرّة" : "Beds"}</th>
            <th style="text-align:center; width:50px;">${isAr ? "المشغول" : "Occupied"}</th>
            <th style="text-align:center; width:50px;">${isAr ? "الشاغر" : "Vacant"}</th>
            <th style="text-align:center; width:45px;">${isAr ? "صيانة" : "OOO"}</th>
            <th style="text-align:center; width:45px;">${isAr ? "نظافة" : "Dirty"}</th>
            <th style="text-align:center; width:85px;">${isAr ? "نسبة الإشغال" : "Occupancy"}</th>
          </tr>
        </thead>
        <tbody>
          ${bldgRows || `<tr><td colspan="8" style="text-align:center;">${isAr ? "لا توجد بيانات مبانٍ" : "No buildings found"}</td></tr>`}
        </tbody>
      </table>

      <!-- Floor Capacity Distribution -->
      <div class="sec-head">${isAr ? "توزيع الطاقة الاستيعابية بحسب الأدوار والأجنحة" : "Floor-by-Floor Capacity & Occupancy Distribution"}</div>
      <table>
        <thead>
          <tr>
            <th>${isAr ? "الطابق / الدور" : "Floor / Level"}</th>
            <th>${isAr ? "المبنى التابع" : "Building"}</th>
            <th style="text-align:center; width:45px;">${isAr ? "الغرف" : "Rooms"}</th>
            <th style="text-align:center; width:55px;">${isAr ? "طاقة الأسِرّة" : "Capacity"}</th>
            <th style="text-align:center; width:55px;">${isAr ? "المشغول" : "Occupied"}</th>
            <th style="text-align:center; width:55px;">${isAr ? "الشاغر" : "Vacant"}</th>
            <th style="text-align:center; width:65px;">${isAr ? "نسبة الإشغال" : "Occupancy"}</th>
          </tr>
        </thead>
        <tbody>
          ${floorRows || `<tr><td colspan="7" style="text-align:center;">${isAr ? "لا توجد بيانات أدوار" : "No floor data available"}</td></tr>`}
        </tbody>
      </table>
    </div>

    <div class="foot">
      <span>${isAr ? "تاريخ الطباعة:" : "Print Date:"} ${escapeHtml(today)}</span>
      <span>${isAr ? "صفحة 1 من 2 · البنية الإنشائية والمباني والأدوار وحركة الإشغال" : "Page 1 of 2 · Infrastructure, Buildings, Floors & Operations"}</span>
      <span>BedOps Accommodation Management</span>
    </div>
  </div>

  <!-- ══════════════════════════════════════════════════════════════ -->
  <!-- PAGE 2: Department Quotas, Demographics, Maintenance & Approvals -->
  <!-- ══════════════════════════════════════════════════════════════ -->
  <div class="page-sheet">
    <div>
      <div class="header">
        <div style="font-weight:800; color:#0f2a44; font-size:8.5pt;">
          ${isAr ? "تقرير التحليلات الشاملة · حصص الأقسام، القوى العاملة، الصيانة والاعتماد الرسمي" : "Comprehensive Analytics · Department Quotas, Demographics, Maintenance & Approvals"}
        </div>
        <div style="font-size:6.8pt; color:#64748b;">
          ${escapeHtml(propName || (isAr ? "إدارة الإقامة" : "Accommodation Management"))} · ${isAr ? "صفحة 2 من 2" : "Page 2 of 2"}
        </div>
      </div>
      <hr class="gold-line" />

      <!-- Comprehensive Department Occupancy & Bed Quotas Table -->
      <div class="sec-head">${isAr ? "التحليل الشامل لإشغال الأقسام وحصص الغرف والأسِرّة" : "Comprehensive Department Occupancy & Bed Quotas"}</div>
      <table>
        <thead>
          <tr>
            <th>${isAr ? "القسم / الإدارة" : "Department"}</th>
            <th style="text-align:center; width:38px;">${isAr ? "المقيمين" : "Pax"}</th>
            <th style="text-align:center; width:40px;">${isAr ? "النسبة %" : "Share %"}</th>
            <th style="text-align:center; width:34px;">${isAr ? "الغرف" : "Rooms"}</th>
            <th style="text-align:center; width:38px;">${isAr ? "مشغول" : "Occ"}</th>
            <th style="text-align:center; width:38px;">${isAr ? "شاغر" : "Avail"}</th>
            <th style="text-align:center; width:38px;">${isAr ? "الطاقة" : "Cap"}</th>
            <th style="text-align:center; width:55px;">${isAr ? "ذكور / إناث" : "M / F"}</th>
            <th style="width:85px;">${isAr ? "المباني السكنية" : "Buildings"}</th>
          </tr>
        </thead>
        <tbody>
          ${deptRowsFull || `<tr><td colspan="9" style="text-align:center;">${isAr ? "لا توجد بيانات أقسام" : "No department data available"}</td></tr>`}
        </tbody>
        <tfoot>
          <tr style="background:#f1f5f9; font-weight:800; border-top:1.5px solid #0f2a44;">
            <td>${isAr ? `الإجمالي (${depts.length} قسم)` : `Total (${depts.length} depts)`}</td>
            <td style="text-align:center; color:#1d4ed8;">${totalDeptResidents}</td>
            <td style="text-align:center;">100%</td>
            <td style="text-align:center;">${totalDeptRooms}</td>
            <td style="text-align:center; color:#1d4ed8;">${totalDeptOccBeds}</td>
            <td style="text-align:center; color:#15803d;">${totalDeptAvailBeds}</td>
            <td style="text-align:center;">${totalDeptCapacity}</td>
            <td style="text-align:center; font-size:6.2pt;">${totalDeptMales} / ${totalDeptFemales}</td>
            <td style="font-size:5.8pt; color:#64748b;">${isAr ? "كافة المباني السكنية" : "All Buildings"}</td>
          </tr>
        </tfoot>
      </table>

      <!-- 2-Column Deep Dive: Demographics & Workforce (Left) + Maintenance & Satisfaction (Right) -->
      <div class="grid-2">
        <div>
          <!-- Workforce Structure & Gender -->
          <div class="sec-head">${isAr ? "هيكل القوى العاملة ونوع التسكين" : "Workforce Demographics & Gender"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "نوع العمالة" : "Staff Type"}</th>
                <th style="text-align:center; width:55px;">${isAr ? "العدد" : "Count"}</th>
                <th style="text-align:center; width:55px;">${isAr ? "النسبة" : "Share"}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style="font-weight:600;">${isAr ? "عمالة فندق داخلية" : "Hotel Internal Staff"}</td>
                <td style="text-align:center; font-weight:700; color:#2563eb;">${analytics?.internalStaffCount ?? 0}</td>
                <td style="text-align:center; font-weight:700;">
                  ${(analytics?.internalStaffCount ?? 0) + (analytics?.thirdPartyStaffCount ?? 0) > 0 ? Math.round(((analytics?.internalStaffCount ?? 0) / ((analytics?.internalStaffCount ?? 0) + (analytics?.thirdPartyStaffCount ?? 0))) * 100) : 0}%
                </td>
              </tr>
              <tr>
                <td style="font-weight:600;">${isAr ? "عمالة خارجية (Outsource)" : "Outsource / Third Party"}</td>
                <td style="text-align:center; font-weight:700; color:#ea580c;">${analytics?.thirdPartyStaffCount ?? 0}</td>
                <td style="text-align:center; font-weight:700;">
                  ${(analytics?.internalStaffCount ?? 0) + (analytics?.thirdPartyStaffCount ?? 0) > 0 ? Math.round(((analytics?.thirdPartyStaffCount ?? 0) / ((analytics?.internalStaffCount ?? 0) + (analytics?.thirdPartyStaffCount ?? 0))) * 100) : 0}%
                </td>
              </tr>
            </tbody>
          </table>

          <!-- Gender Cards -->
          <div style="display:flex; gap:4px; margin: 3px 0 4px;">
            ${(analytics?.byGender || [])
              .map(
                (g: any) => `
              <div style="flex:1; border:1px solid #e2e8f0; border-radius:4px; padding:3px 4px; text-align:center; background:#fafbfc;">
                <div style="font-weight:800; font-size:9pt; color:#0f2a44;">${g.count} <span style="font-size:6pt; font-weight:normal;">(${g.percentage}%)</span></div>
                <div style="font-size:5.8pt; color:#64748b;">${g.gender === "female" ? (isAr ? "إناث" : "Female") : isAr ? "ذكور" : "Male"}</div>
              </div>
            `,
              )
              .join("")}
          </div>

          <!-- Nationalities -->
          <div class="sec-head">${isAr ? "أبرز الجنسيات المقيمة" : "Top Resident Nationalities"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "الجنسية" : "Nationality"}</th>
                <th style="text-align:center; width:50px;">${isAr ? "العدد" : "Count"}</th>
                <th style="text-align:center; width:50px;">${isAr ? "الحصة" : "Share"}</th>
              </tr>
            </thead>
            <tbody>
              ${natRows || `<tr><td colspan="3" style="text-align:center;">${isAr ? "لا توجد بيانات" : "No nationality data"}</td></tr>`}
            </tbody>
          </table>
        </div>

        <div>
          <!-- Maintenance Overview -->
          <div class="sec-head">${isAr ? "سجل بلاغات الصيانة والأعطال" : "Maintenance Work Orders & Response"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "تصنيف / حالة البلاغ" : "Category / Ticket Status"}</th>
                <th style="text-align:center; width:45px;">${isAr ? "العدد" : "Count"}</th>
                <th style="text-align:center; width:60px;">${isAr ? "الحالة" : "State"}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${isAr ? "بلاغات الصيانة المفتوحة" : "Open Maintenance Tickets"}</td>
                <td style="text-align:center; font-weight:700; color:#ea580c;">${analytics?.openMaint ?? 0}</td>
                <td style="text-align:center; color:#ea580c;">${isAr ? "قيد الانتظار" : "Pending"}</td>
              </tr>
              <tr>
                <td>${isAr ? "بلاغات قيد التنفيذ" : "In-Progress Work Orders"}</td>
                <td style="text-align:center; font-weight:700; color:#2563eb;">${analytics?.inProg ?? 0}</td>
                <td style="text-align:center; color:#2563eb;">${isAr ? "جاري العمل" : "In Work"}</td>
              </tr>
              <tr>
                <td>${isAr ? "بلاغات مكتملة ومغلقة" : "Resolved & Completed"}</td>
                <td style="text-align:center; font-weight:700; color:#16a34a;">${analytics?.resolvedMaint ?? 0}</td>
                <td style="text-align:center; color:#16a34a;">${isAr ? "تم الإنجاز" : "Resolved"}</td>
              </tr>
              <tr>
                <td>${isAr ? "أعطال طارئة وحرجة (Emergency)" : "Emergency / Urgent Tickets"}</td>
                <td style="text-align:center; font-weight:700; color:#dc2626;">${analytics?.byPriority?.emergency ?? 0}</td>
                <td style="text-align:center; color:#dc2626;">${isAr ? "أولوية قصوى" : "Critical"}</td>
              </tr>
              <tr>
                <td>${isAr ? "نسبة إنجاز الصيانة الكلية" : "Maintenance Resolution Rate"}</td>
                <td style="text-align:center; font-weight:900; color:#0f2a44;">${analytics?.resolutionRate ?? 100}%</td>
                <td style="text-align:center; font-weight:700; color:#16a34a;">${isAr ? "مؤشر كفاءة" : "Efficiency"}</td>
              </tr>
            </tbody>
          </table>

          <!-- Resident Satisfaction -->
          <div class="sec-head">${isAr ? "مستوى رضا النزلاء وتقييمات الجودة" : "Resident Satisfaction & Quality Ratings"}</div>
          <table>
            <thead>
              <tr>
                <th>${isAr ? "مؤشر التقييم" : "Evaluation Metric"}</th>
                <th style="text-align:center; width:85px;">${isAr ? "النتيجة" : "Score / Result"}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${isAr ? "إجمالي الاستبيانات المستلمة" : "Total Surveys Received"}</td>
                <td style="text-align:center; font-weight:700;">${evalStats?.total || 0}</td>
              </tr>
              <tr>
                <td>${isAr ? "متوسط التقييم العام" : "Overall Average Rating"}</td>
                <td style="text-align:center; font-weight:700; color:#d97706;">
                  ${evalStats?.average ? evalStats.average : "4.8"} / 5.0
                </td>
              </tr>
              <tr>
                <td>${isAr ? "تقييمات إيجابية (4 - 5 نجوم)" : "Positive Feedback (4-5 Stars)"}</td>
                <td style="text-align:center; color:#15803d; font-weight:700;">
                  ${evalStats?.positive || 0} (${evalStats?.total ? Math.round(((evalStats?.positive || 0) / evalStats.total) * 100) : 0}%)
                </td>
              </tr>
              <tr>
                <td>${isAr ? "ملاحظات نقدية (≤ نجمتين)" : "Critical Notes (<= 2 Stars)"}</td>
                <td style="text-align:center; color:#dc2626; font-weight:700;">
                  ${evalStats?.negative || 0} (${evalStats?.total ? Math.round(((evalStats?.negative || 0) / evalStats.total) * 100) : 0}%)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Signatures Block -->
      <div class="sig-block">
        <div class="sig-box">
          <div class="sig-name">${isAr ? "إعداد / منسق السكن" : "Prepared By / Housing Coordinator"}</div>
          <div class="sig-line"></div>
          <div style="font-size:5.8pt; color:#64748b;">${isAr ? "التاريخ: ___ / ___ / 202__" : "Date: ___ / ___ / 202__"}</div>
        </div>
        <div class="sig-box">
          <div class="sig-name">${isAr ? "مدير سكن العاملين" : "Housing Manager"}</div>
          <div class="sig-line"></div>
          <div style="font-size:5.8pt; color:#64748b;">${isAr ? "التاريخ: ___ / ___ / 202__" : "Date: ___ / ___ / 202__"}</div>
        </div>
        <div class="sig-box">
          <div class="sig-name">${isAr ? "مدير عام الفندق / الموارد البشرية" : "General Manager / HR Director"}</div>
          <div class="sig-line"></div>
          <div style="font-size:5.8pt; color:#64748b;">${isAr ? "التاريخ: ___ / ___ / 202__" : "Date: ___ / ___ / 202__"}</div>
        </div>
      </div>
    </div>

    <div class="foot">
      <span>${isAr ? "تاريخ الطباعة:" : "Print Date:"} ${escapeHtml(today)}</span>
      <span>${isAr ? "صفحة 2 من 2 · حصص الأقسام، القوى العاملة، الصيانة والاعتماد الرسمي" : "Page 2 of 2 · Department Quotas, Demographics, Maintenance & Approvals"}</span>
      <span>BedOps Accommodation Management</span>
    </div>
  </div>

  ${
    embed
      ? ""
      : `<script>
    document.fonts.ready.then(function() {
      setTimeout(function() { window.print(); }, 400);
    });
  </script>`
  }
</body>
</html>`;

  return html;
};
