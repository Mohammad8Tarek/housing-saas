import { describe, expect, it } from "vitest";
import { parseCsv } from "../csv.js";
import { certainPairs, newRows, readStatement } from "../bank-statement.js";

const read = (...lines: string[]) =>
  readStatement(
    parseCsv(["التاريخ,البيان,المرجع,وارد,منصرف", ...lines].join("\n")),
  );

describe("reading a bank statement", () => {
  it("takes either way of writing a date, and thousands separators", () => {
    const { rows, issues } = read(
      '05/03/2026,إيداع,D1,"1,250.50",',
      "2026-03-06,عمولة,,,12",
    );
    expect(issues).toEqual([]);
    expect(rows).toEqual([
      {
        date: "2026-03-05",
        description: "إيداع",
        reference: "D1",
        amount: 1250.5,
      },
      {
        date: "2026-03-06",
        description: "عمولة",
        reference: "",
        amount: -12,
      },
    ]);
  });

  it("says which line cannot be read, and reads the rest", () => {
    const { rows, issues } = read(
      "31/02/2026,a,,5,",
      "2026-03-06,b,,5,5",
      "2026-03-06,c,,five,",
      "2026-03-06,d,,,",
      "2026-03-06,e,,5,",
    );
    expect(issues.map((row) => row.line)).toEqual([2, 3, 4, 5]);
    expect(rows).toHaveLength(1);
  });

  it("names the columns a file is missing", () => {
    expect(
      readStatement(parseCsv("Date,Money in\n2026-01-01,5")).missing,
    ).toEqual(["منصرف"]);
  });
});

describe("a statement that overlaps the last one", () => {
  const row = (reference: string) => ({
    date: "2026-03-05",
    description: "",
    reference,
    amount: 5,
  });
  it("adds only what is new, and keeps true twins", () => {
    expect(newRows([row("a"), row("b")], [row("a")])).toEqual([row("b")]);
    expect(newRows([row("a"), row("a")], [])).toHaveLength(2);
    expect(newRows([row("a"), row("a")], [row("a")])).toHaveLength(1);
  });
});

describe("pairing the bank with the books", () => {
  const at = (id: number, date: string, amount: number) => ({
    id,
    date: `2026-03-${date}`,
    amount,
  });
  it("pairs the same day first, then a nearby one", () => {
    expect(
      certainPairs(
        [at(1, "05", 100), at(2, "08", 100)],
        [at(11, "05", 100), at(12, "06", 100)],
      ),
    ).toEqual([
      [1, 11],
      [2, 12],
    ]);
  });
  it("leaves what could be either to a person", () => {
    expect(
      certainPairs([at(1, "05", 100)], [at(11, "04", 100), at(12, "06", 100)]),
    ).toEqual([]);
    expect(
      certainPairs([at(1, "05", 100), at(2, "05", 100)], [at(11, "05", 100)]),
    ).toEqual([]);
  });
  it("does not pair in with out, or dates far apart", () => {
    expect(
      certainPairs([at(1, "05", 100)], [at(11, "05", -100), at(12, "20", 100)]),
    ).toEqual([]);
  });
});
