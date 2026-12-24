import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDate, formatDateTime, getExportFileName } from "../date-utils";

// AGENTS.md rule 7: dates are always Day/Month/Year.
describe("date formatting (DD/MM/YYYY)", () => {
  afterEach(() => vi.useRealTimers());

  it("formats as day/month/year", () => {
    expect(formatDate("2026-03-04")).toBe("04/03/2026");
    expect(formatDate(new Date(2026, 11, 25))).toBe("25/12/2026");
  });

  it("uses the fallback for empty or invalid input", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("", "-")).toBe("-");
    expect(formatDate("not a date")).toBe("—");
  });

  it("keeps the time of a stored moment", () => {
    const at = new Date(2026, 11, 24, 13, 5);
    expect(formatDateTime(at.toISOString())).toBe("24/12/2026 13:05");
    expect(
      formatDateTime(at.toISOString().replace("T", " ").replace("Z", "+00")),
    ).toBe("24/12/2026 13:05");
    expect(formatDateTime("2026-12-24T13:05:00")).toBe("24/12/2026 13:05");
  });

  it("names export files prefix_DD-MM-YYYY.ext", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 9, 12));
    expect(getExportFileName("Rooms Report")).toBe(
      "Rooms_Report_09-01-2026.xlsx",
    );
    expect(getExportFileName("a/b", "pdf")).toBe("a_b_09-01-2026.pdf");
  });
});
