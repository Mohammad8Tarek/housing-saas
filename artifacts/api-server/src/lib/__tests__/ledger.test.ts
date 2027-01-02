import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@workspace/db", () => ({
  glAccountsTable: {
    id: "id",
    code: "code",
    nameAr: "name_ar",
    costCenter: "cost_center",
    isPostable: "is_postable",
    isActive: "is_active",
  },
  glEntriesTable: {
    period: "period",
    status: "status",
    entryNo: "entry_no",
  },
  glLinesTable: {},
  glPeriodsTable: { period: "period", status: "status" },
}));

import { glAccountsTable, glEntriesTable, glPeriodsTable } from "@workspace/db";
import { closedUpTo, postToLedger, type LedgerRequest } from "../ledger.js";

/**
 * postToLedger is the one door every module posts through, so its refusals
 * are what keep the books balanced: nothing posts unless debits equal
 * credits, every account exists and is postable, and the entry lands in the
 * month of its own date.
 */

type Account = {
  id: number;
  code: string;
  nameAr: string;
  costCenter: string | null;
  isPostable: boolean;
  isActive?: boolean;
};

const CHART: Account[] = [
  { id: 1, code: "1010", nameAr: "نقدية", costCenter: null, isPostable: true },
  { id: 2, code: "2030", nameAr: "رواتب", costCenter: "HR", isPostable: true },
  { id: 3, code: "5020", nameAr: "أجور", costCenter: "ADM", isPostable: true },
  { id: 4, code: "4020", nameAr: "مطعم", costCenter: null, isPostable: true },
  {
    id: 5,
    code: "5000",
    nameAr: "مصروفات",
    costCenter: null,
    isPostable: false,
  },
];

function fakeLedgerDb(
  accounts: Account[] = CHART,
  lastNumber = 0,
  closed: string[] = [],
) {
  const calls = {
    locks: 0,
    periodReads: 0,
    sequenceReads: 0,
    entry: null as Record<string, any> | null,
    lines: null as Record<string, any>[] | null,
  };
  const db = {
    execute: async () => {
      calls.locks += 1;
    },
    select: () => ({
      from: (table: unknown) => {
        if (table === glAccountsTable) return Promise.resolve(accounts);
        if (table === glPeriodsTable) {
          return {
            where: () => {
              calls.periodReads += 1;
              return Promise.resolve(closed.map((period) => ({ period })));
            },
          };
        }
        return {
          where: () => {
            calls.sequenceReads += 1;
            return Promise.resolve([{ last: lastNumber }]);
          },
        };
      },
    }),
    insert: (table: unknown) => ({
      values: (values: any) => {
        if (table === glEntriesTable) {
          calls.entry = values;
          return { returning: async () => [{ id: 77, ...values }] };
        }
        calls.lines = values;
        return Promise.resolve();
      },
    }),
  };
  return { db: db as any, calls };
}

const payroll = (lines: LedgerRequest["lines"]): LedgerRequest => ({
  entryDate: "2026-12-01",
  descriptionAr: "رواتب",
  sourceType: "payroll",
  sourceId: 9,
  lines,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("postToLedger - a balanced entry", () => {
  it("posts with the period, totals and source of the request", async () => {
    const { db, calls } = fakeLedgerDb();
    const result = await postToLedger(
      db,
      payroll([
        { accountCode: "5020", debit: "1500.00" },
        { accountCode: "2030", credit: 1500 },
      ]),
    );

    expect(result).toEqual({
      posted: true,
      entryId: 77,
      entryNo: "JE-202612-0001",
    });
    expect(calls.entry).toMatchObject({
      entryNo: "JE-202612-0001",
      entryDate: "2026-12-01",
      period: "2026-12",
      sourceType: "payroll",
      sourceId: 9,
      status: "posted",
      totalDebit: "1500.00",
      totalCredit: "1500.00",
      postedBy: "system:payroll",
      descriptionEn: "",
    });
  });

  it("writes one line per request line, with the account's id, name, cost centre and department", async () => {
    const { db, calls } = fakeLedgerDb();
    await postToLedger(
      db,
      payroll([
        { accountCode: "5020", debit: 100, description: "wages" },
        { accountCode: "2030", credit: 60, costCenter: "KITCHEN" },
        { accountCode: "1010", credit: 40 },
      ]),
    );

    expect(calls.lines).toEqual([
      {
        entryId: 77,
        accountId: 3,
        accountCode: "5020",
        accountNameAr: "أجور",
        costCenter: "ADM",
        department: "",
        partnerType: "",
        partnerId: null,
        description: "wages",
        debit: "100.00",
        credit: "0.00",
      },
      {
        entryId: 77,
        accountId: 2,
        accountCode: "2030",
        accountNameAr: "رواتب",
        costCenter: "KITCHEN",
        department: "",
        partnerType: "",
        partnerId: null,
        description: "",
        debit: "0.00",
        credit: "60.00",
      },
      {
        entryId: 77,
        accountId: 1,
        accountCode: "1010",
        accountNameAr: "نقدية",
        costCenter: "",
        department: "",
        partnerType: "",
        partnerId: null,
        description: "",
        debit: "0.00",
        credit: "40.00",
      },
    ]);
  });

  it("compares in piastres, so float noise never unbalances an entry", async () => {
    const { db, calls } = fakeLedgerDb();
    const result = await postToLedger(
      db,
      payroll([
        { accountCode: "5020", debit: 0.1 },
        { accountCode: "5020", debit: 0.2 },
        { accountCode: "2030", credit: 0.3 },
      ]),
    );
    expect(result.posted).toBe(true);
    expect(calls.entry?.totalDebit).toBe("0.30");
    expect(calls.entry?.totalCredit).toBe("0.30");
  });

  it("rounds each line to the piastre before totalling", async () => {
    const { db, calls } = fakeLedgerDb();
    const result = await postToLedger(
      db,
      payroll([
        { accountCode: "5020", debit: "10.004" },
        { accountCode: "2030", credit: "10.00" },
      ]),
    );
    expect(result.posted).toBe(true);
    expect(calls.lines?.[0].debit).toBe("10.00");
  });
});

describe("postToLedger - the period and the entry number", () => {
  it("lands in the month of the entry date, not today's", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
    const { db, calls } = fakeLedgerDb();
    const result = await postToLedger(db, {
      ...payroll([
        { accountCode: "5020", debit: 10 },
        { accountCode: "2030", credit: 10 },
      ]),
      entryDate: "2027-01-01",
    });
    expect(calls.entry?.period).toBe("2027-01");
    expect(result).toMatchObject({ entryNo: "JE-202701-0001" });
  });

  it("dates an entry today when the request gives no date", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
    const { db, calls } = fakeLedgerDb();
    await postToLedger(db, {
      descriptionAr: "فاتورة",
      sourceType: "restaurant",
      lines: [
        { accountCode: "1010", debit: 50 },
        { accountCode: "4020", credit: 50 },
      ],
    });
    expect(calls.entry?.entryDate).toBe("2026-12-16");
    expect(calls.entry?.period).toBe("2026-12");
    expect(calls.entry?.sourceId).toBeNull();
  });

  it("dates an entry by the hotel's clock, not UTC's", async () => {
    vi.useFakeTimers();
    // 00:30 on 1 January in Cairo is still December in UTC
    vi.setSystemTime(new Date("2026-12-31T22:30:00Z"));
    const { db, calls } = fakeLedgerDb();
    await postToLedger(db, {
      descriptionAr: "فاتورة",
      sourceType: "restaurant",
      lines: [
        { accountCode: "1010", debit: 50 },
        { accountCode: "4020", credit: 50 },
      ],
    });
    expect(calls.entry?.entryDate).toBe("2027-01-01");
    expect(calls.entry?.period).toBe("2027-01");
  });

  it("takes the ledger lock before it reads the last number", async () => {
    const { db, calls } = fakeLedgerDb();
    await postToLedger(
      db,
      payroll([
        { accountCode: "5020", debit: 10 },
        { accountCode: "2030", credit: 10 },
      ]),
    );
    expect(calls.locks).toBe(1);
  });

  it("continues after the last number used", async () => {
    const { db } = fakeLedgerDb(CHART, 41);
    const result = await postToLedger(
      db,
      payroll([
        { accountCode: "5020", debit: 10 },
        { accountCode: "2030", credit: 10 },
      ]),
    );
    expect(result).toMatchObject({ entryNo: "JE-202612-0042" });
  });
});

describe("postToLedger - refusals post nothing", () => {
  const refuses = async (
    request: LedgerRequest,
    reason: string | RegExp,
    accounts = CHART,
  ) => {
    const { db, calls } = fakeLedgerDb(accounts);
    const result = await postToLedger(db, request);
    expect(result.posted).toBe(false);
    if (!result.posted) expect(result.reason).toMatch(reason);
    expect(calls.entry).toBeNull();
    expect(calls.lines).toBeNull();
    expect(calls.sequenceReads).toBe(0);
  };

  it("refuses an unbalanced entry and says by how much", async () => {
    await refuses(
      payroll([
        { accountCode: "5020", debit: 100 },
        { accountCode: "2030", credit: 90 },
      ]),
      "debits 100.00 do not equal credits 90.00",
    );
  });

  it("refuses an entry off by a single piastre", async () => {
    await refuses(
      payroll([
        { accountCode: "5020", debit: "100.01" },
        { accountCode: "2030", credit: "100.00" },
      ]),
      "debits 100.01 do not equal credits 100.00",
    );
  });

  it("refuses an entry that is zero on both sides", async () => {
    await refuses(
      payroll([
        { accountCode: "5020", debit: 0 },
        { accountCode: "2030", credit: "0.00" },
      ]),
      "the entry is zero on both sides",
    );
  });

  it("refuses a request with no lines", async () => {
    await refuses(payroll([]), "no lines");
  });

  it("names every account the chart does not have", async () => {
    await refuses(
      payroll([
        { accountCode: "5020", debit: 10 },
        { accountCode: "2099", credit: 5 },
        { accountCode: "2098", credit: 5 },
      ]),
      "the chart of accounts has no 2099, 2098",
    );
  });

  it("refuses an empty chart rather than skipping the posting", async () => {
    await refuses(
      payroll([
        { accountCode: "5020", debit: 10 },
        { accountCode: "2030", credit: 10 },
      ]),
      /has no 5020, 2030/,
      [],
    );
  });

  it("refuses to post to a heading", async () => {
    await refuses(
      payroll([
        { accountCode: "5000", debit: 10 },
        { accountCode: "2030", credit: 10 },
      ]),
      "5000 is a heading, not a postable account",
    );
  });

  it("refuses an account that was retired", async () => {
    await refuses(
      payroll([
        { accountCode: "5020", debit: 10 },
        { accountCode: "2030", credit: 10 },
      ]),
      "2030 is not active",
      CHART.map((a) => (a.code === "2030" ? { ...a, isActive: false } : a)),
    );
  });

  it("refuses a date the books cannot read", async () => {
    await refuses(
      {
        ...payroll([
          { accountCode: "5020", debit: 10 },
          { accountCode: "2030", credit: 10 },
        ]),
        entryDate: "05/12/2026",
      },
      "is not a date the books can use",
    );
  });
});

describe("postToLedger - closed months", () => {
  const balanced = payroll([
    { accountCode: "5020", debit: 10 },
    { accountCode: "2030", credit: 10 },
  ]);

  it("refuses to post into a closed period and says which", async () => {
    const { db, calls } = fakeLedgerDb(CHART, 0, ["2026-12"]);
    const result = await postToLedger(db, balanced);
    expect(result).toEqual({
      posted: false,
      reason: "the period 2026-12 is closed; reopen it before posting into it",
      reasonAr: "شهر 2026-12 مقفول؛ أعد فتحه قبل الترحيل فيه",
    });
    expect(calls.periodReads).toBe(1);
    expect(calls.sequenceReads).toBe(0);
    expect(calls.entry).toBeNull();
    expect(calls.lines).toBeNull();
  });

  it("posts into a reopened period", async () => {
    const { db, calls } = fakeLedgerDb(CHART, 0, ["2026-11"]);
    const result = await postToLedger(db, balanced);
    expect(result.posted).toBe(true);
    expect(calls.entry).not.toBeNull();
  });

  it("refuses a month behind a closed one, closed by name or not", async () => {
    const { db, calls } = fakeLedgerDb(CHART, 0, ["2026-12"]);
    for (const entryDate of ["2026-11-30", "2019-01-01"]) {
      const result = await postToLedger(db, { ...balanced, entryDate });
      expect(result).toMatchObject({
        posted: false,
        reason: `the period ${entryDate.slice(0, 7)} is closed; reopen it before posting into it`,
      });
    }
    expect(calls.entry).toBeNull();
  });

  it("lets a month closed ahead of time close only itself", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
    const { db } = fakeLedgerDb(CHART, 0, ["2031-05"]);
    expect((await postToLedger(db, balanced)).posted).toBe(true);
    expect(
      (await postToLedger(db, { ...balanced, entryDate: "2031-05-01" })).posted,
    ).toBe(false);
  });

  it("posts into a month that has never been closed", async () => {
    const { db } = fakeLedgerDb(CHART, 0, []);
    expect((await postToLedger(db, balanced)).posted).toBe(true);
  });

  it("checks the month of the request's own date, not today's", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-15T10:00:00Z"));
    const { db, calls } = fakeLedgerDb(CHART, 0, ["2026-12"]);
    const result = await postToLedger(db, balanced);
    if (!result.posted) expect(result.reason).toContain("2026-12");
    expect(calls.periodReads).toBe(1);
  });
});

describe("closedUpTo", () => {
  it("is the latest closed month that has begun", () => {
    expect(closedUpTo([], "2026-12")).toBeNull();
    expect(closedUpTo(["2026-12", "2026-09", "2031-05"], "2026-12")).toBe(
      "2026-12",
    );
    expect(closedUpTo(["2031-05"], "2026-12")).toBeNull();
  });
});
