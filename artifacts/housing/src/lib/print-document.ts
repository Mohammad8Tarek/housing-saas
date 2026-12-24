/**
 * One layout for the papers the hotel hands out: a guest's bill, a restaurant
 * check, a purchase order, a journal entry, a payslip. Each says what it holds;
 * the heading, the company's details, the totals and the signatures are drawn
 * here, so no two documents name the company differently.
 *
 * The result is plain HTML for showPrintPreview. Everything that came from a
 * person is escaped: these strings never pass through React.
 */
import type { Company } from "./company";
import { escapeHtml } from "./html-escape";

export type PrintColumn = { label: string; number?: boolean; width?: string };
type Cell = string | number | null | undefined;

export type PrintDocument = {
  ar: boolean;
  company: Company;
  title: string;
  number?: string;
  /** a line under the title, for a paper that is not final */
  notice?: string;
  /** label and value, two to a row; an empty value is left out */
  facts?: Array<[string, Cell]>;
  columns: PrintColumn[];
  rows: Cell[][];
  /** the last one is the figure the paper is about */
  totals?: Array<[string, string]>;
  notes?: string;
  signatures?: string[];
  /** the 80 mm roll of a till printer */
  receipt?: boolean;
};

const text = (value: Cell) => escapeHtml(value ?? "");

/** Only a picture held in the page or served over https may head a document. */
const safeLogo = (logo: string) =>
  /^(data:image\/(png|jpe?g|webp|gif|svg\+xml);|https:\/\/|\/)/i.test(logo)
    ? logo
    : "";

const STYLE = `
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "Cairo", "Segoe UI", Tahoma, Arial, sans-serif; color: #111; margin: 0; padding: 24px; font-size: 13px; line-height: 1.5; }
  header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #111; padding-bottom: 14px; }
  header img { max-height: 64px; max-width: 180px; object-fit: contain; margin-bottom: 6px; }
  .company { font-size: 12px; color: #333; }
  .company strong { display: block; font-size: 15px; color: #111; }
  .heading { text-align: end; }
  h1 { font-size: 20px; margin: 0; }
  .number { font-size: 14px; font-variant-numeric: tabular-nums; }
  .notice { margin: 12px 0 0; padding: 6px 10px; border: 1px solid #999; font-weight: 700; }
  dl { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin: 16px 0; }
  dl div { display: flex; gap: 8px; }
  dt { color: #555; }
  dd { margin: 0; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 7px 8px; border-bottom: 1px solid #ccc; text-align: start; vertical-align: top; }
  th { border-bottom: 1px solid #111; font-size: 12px; }
  tr { break-inside: avoid; }
  .n { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .totals { width: 46%; margin-inline-start: auto; margin-top: 10px; }
  .totals td { border: 0; padding: 4px 8px; }
  .totals tr:last-child td { border-top: 2px solid #111; font-weight: 700; font-size: 15px; }
  .notes { margin-top: 16px; white-space: pre-wrap; }
  .sign { margin-top: 56px; display: flex; gap: 32px; justify-content: space-between; break-inside: avoid; }
  .sign div { flex: 1; border-top: 1px solid #111; padding-top: 6px; text-align: center; font-size: 12px; }
  footer { margin-top: 28px; border-top: 1px solid #ccc; padding-top: 8px; font-size: 11px; color: #555; white-space: pre-wrap; }
`;
const RECEIPT_STYLE = `
  @page { size: 80mm auto; margin: 3mm; }
  body { width: 74mm; margin: 0 auto; padding: 0; font-size: 12px; }
  header { display: block; text-align: center; border-bottom: 1px dashed #111; }
  .heading { text-align: center; margin-top: 6px; }
  h1 { font-size: 14px; }
  dl { grid-template-columns: 1fr; margin: 8px 0; }
  th, td { padding: 3px 2px; border-bottom: 0; }
  .totals { width: 100%; border-top: 1px dashed #111; }
  footer { text-align: center; border-top: 1px dashed #111; }
`;

export function printDocumentHtml(doc: PrintDocument): string {
  const { ar, company } = doc;
  const pick = (arabic: string, english: string) =>
    ar ? arabic || english : english || arabic;
  const name =
    pick(company.legalNameAr, company.legalNameEn) || company.hotelName;
  const lines = [
    company.hotelName !== name ? company.hotelName : "",
    pick(company.addressAr, company.addressEn),
    [company.phone, company.email].filter(Boolean).join(" · "),
    company.taxId && `${ar ? "الرقم الضريبي" : "Tax no."}: ${company.taxId}`,
    company.commercialRegister &&
      `${ar ? "السجل التجاري" : "Commercial register"}: ${company.commercialRegister}`,
  ].filter(Boolean);
  const logo = safeLogo(company.logo);
  const footer = pick(company.footerAr, company.footerEn);
  const cell = (tag: "th" | "td", column: PrintColumn, value: Cell) =>
    `<${tag}${column.number ? ' class="n"' : ""}${
      tag === "th" && column.width ? ` style="width:${column.width}"` : ""
    }>${text(value)}</${tag}>`;

  return `<!doctype html>
<html lang="${ar ? "ar" : "en"}" dir="${ar ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8" />
<title>${text([doc.title, doc.number].filter(Boolean).join(" "))}</title>
<style>${STYLE}${doc.receipt ? RECEIPT_STYLE : ""}</style>
</head>
<body>
<header>
  <div class="company">
    ${logo ? `<img src="${text(logo)}" alt="" />` : ""}
    <strong>${text(name)}</strong>
    ${lines.map((line) => `<div>${text(line)}</div>`).join("")}
  </div>
  <div class="heading">
    <h1>${text(doc.title)}</h1>
    ${doc.number ? `<div class="number">${text(doc.number)}</div>` : ""}
  </div>
</header>
${doc.notice ? `<p class="notice">${text(doc.notice)}</p>` : ""}
<dl>${(doc.facts ?? [])
    .filter(
      ([, value]) => value !== null && value !== undefined && value !== "",
    )
    .map(
      ([label, value]) =>
        `<div><dt>${text(label)}:</dt><dd>${text(value)}</dd></div>`,
    )
    .join("")}</dl>
<table>
  <thead><tr>${doc.columns.map((column) => cell("th", column, column.label)).join("")}</tr></thead>
  <tbody>${doc.rows
    .map(
      (row) =>
        `<tr>${doc.columns.map((column, i) => cell("td", column, row[i])).join("")}</tr>`,
    )
    .join("")}</tbody>
</table>
${
  doc.totals?.length
    ? `<table class="totals"><tbody>${doc.totals
        .map(
          ([label, value]) =>
            `<tr><td>${text(label)}</td><td class="n">${text(value)}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : ""
}
${doc.notes ? `<p class="notes">${text(doc.notes)}</p>` : ""}
${
  doc.signatures?.length
    ? `<div class="sign">${doc.signatures.map((who) => `<div>${text(who)}</div>`).join("")}</div>`
    : ""
}
${footer ? `<footer>${text(footer)}</footer>` : ""}
</body>
</html>`;
}
