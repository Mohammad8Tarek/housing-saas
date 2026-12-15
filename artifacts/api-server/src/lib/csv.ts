/**
 * CSV in and out — the one place the app turns rows into a file and a file back
 * into rows.
 *
 * Two things matter more than the format itself:
 *
 * 1. Arabic survives the round trip. Files are written with a UTF-8 BOM, because
 *    Excel on Windows reads a CSV without one as ANSI and turns every Arabic
 *    header into mojibake. Headers are Arabic by default, with the English name
 *    as a second column on the template so the person filling it in can match
 *    what they see on the screen.
 *
 * 2. An import never half-lands. Parsing and validation are separate from
 *    writing: a caller parses, validates every row, and only then commits. The
 *    validator reports the row number and the column, in the words of the file,
 *    so a person can fix the sheet rather than guess which row was rejected.
 */

export type CsvColumn<T> = {
  /** the field name as it appears in the file's header row */
  key: string;
  headerAr: string;
  headerEn: string;
  /** how the value is written; dates as YYYY-MM-DD, numbers without grouping */
  value: (row: T) => string | number | null | undefined;
};

const BOM = "\uFEFF";

function escapeCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  // a leading =, +, - or @ makes Excel treat the cell as a formula
  const guarded = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(guarded)
    ? `"${guarded.replace(/"/g, '""')}"`
    : guarded;
}

/** Rows to a CSV string, Arabic headers, Excel-safe. */
export function toCsv<T>(
  rows: T[],
  columns: CsvColumn<T>[],
  options: { withBom?: boolean } = {},
): string {
  const withBom = options.withBom !== false;
  const lines = [
    columns.map((c) => escapeCell(c.headerAr)).join(","),
    ...rows.map((row) =>
      columns.map((c) => escapeCell(c.value(row))).join(","),
    ),
  ];
  return (withBom ? BOM : "") + lines.join("\r\n");
}

/** The template: the same headers, one example row, nothing else. */
export function csvTemplate<T>(columns: CsvColumn<T>[], example: T): string {
  return toCsv([example], columns);
}

export type ParsedCsv = {
  headers: string[];
  rows: { line: number; values: Record<string, string> }[];
};

/**
 * Parse a CSV file. Handles the BOM, quoted cells with embedded commas and
 * newlines, and CRLF or LF. The line number is the line in the file, so it
 * matches what the person sees in Excel.
 */
export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    if (inQuotes) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      record.push(field);
      field = "";
    } else if (char === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };

  const headers = nonEmpty[0].map((h) => h.trim());
  const rows = nonEmpty.slice(1).map((values, index) => {
    const mapped: Record<string, string> = {};
    headers.forEach((header, columnIndex) => {
      mapped[header] = (values[columnIndex] ?? "").trim();
    });
    // +2: the header is line 1, and people count from 1
    return { line: index + 2, values: mapped };
  });

  return { headers, rows };
}

export type ImportIssue = {
  line: number;
  column: string;
  message: string;
  messageAr: string;
};

export type ImportPlan<T> = {
  total: number;
  toCreate: number;
  toUpdate: number;
  issues: ImportIssue[];
  /** rows that passed validation, in the order they appear in the file */
  rows: { line: number; record: T }[];
};

export function issue(
  line: number,
  column: string,
  message: string,
  messageAr: string,
): ImportIssue {
  return { line, column, message, messageAr };
}

/** True when the file has every column the importer needs. */
export function missingColumns(
  headers: string[],
  required: { key: string; headerAr: string }[],
): string[] {
  return required
    .filter((c) => !headers.includes(c.headerAr))
    .map((c) => c.headerAr);
}
