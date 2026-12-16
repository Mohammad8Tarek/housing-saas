import { describe, it, expect } from "vitest";
import { IdParams } from "../common.js";
import {
  AccountingPeriodQuery,
  AddCheckItemBody,
  CreateGlAccountBody,
  CreateGlEntryBody,
  CreateHrEmployeeBody,
  CreateSportSessionBody,
  DecideHrLeaveBody,
  OpenCheckBody,
  PeriodParams,
  ReopenPeriodBody,
  RestaurantOutletQuery,
  SaveHrAttendanceBody,
  SettleCheckBody,
  UpdatePayrollLineBody,
  UpdateSubscriptionBody,
} from "../schemas.js";

// Payloads below are shaped like what the admin app sends today, so a schema
// that rejects one would break a working screen.
describe("ERP schemas accept what the app sends", () => {
  it("accounting: account form, journal entry, period filters", () => {
    expect(
      CreateGlAccountBody.parse({
        code: "1010",
        nameAr: "الصندوق",
        nameEn: "",
        accountType: "asset",
        parentId: "",
        isPostable: true,
        normalBalance: "debit",
      }),
    ).toMatchObject({ code: "1010", accountType: "asset" });

    const entry = CreateGlEntryBody.parse({
      entryDate: "2026-12-01",
      descriptionAr: "قيد افتتاحي",
      lines: [
        { accountId: 3, debit: "100.50", credit: 0 },
        { accountId: 7, debit: 0, credit: "100.50" },
      ],
    });
    expect(entry.lines).toHaveLength(2);

    expect(AccountingPeriodQuery.parse({ period: "2026-12" })).toMatchObject({
      period: "2026-12",
    });
    expect(() => AccountingPeriodQuery.parse({ period: "" })).not.toThrow();
    expect(PeriodParams.parse({ period: "2026-11" }).period).toBe("2026-11");
    // The handler owns the "say why" message, so an empty body must get through.
    expect(() => ReopenPeriodBody.parse(undefined)).not.toThrow();
  });

  it("hr: employee, attendance, payroll line, leave decision", () => {
    expect(
      CreateHrEmployeeBody.parse({
        code: "E-001",
        fullNameAr: "أحمد علي",
        hireDate: "2026-01-15",
      }),
    ).toMatchObject({ code: "E-001" });
    expect(
      SaveHrAttendanceBody.parse({
        workDate: "2026-12-16",
        rows: [{ employeeId: "4", status: "present", lateMinutes: "" }],
      }).rows?.[0]?.employeeId,
    ).toBe(4);
    expect(
      UpdatePayrollLineBody.parse({ overtime: 250, deductions: "0" }),
    ).toBeTruthy();
    expect(DecideHrLeaveBody.parse({ decision: "approved" }).decision).toBe(
      "approved",
    );
  });

  it("memberships: freeze a subscription", () => {
    expect(
      UpdateSubscriptionBody.parse({
        action: "freeze",
        freezeStart: "2026-12-16",
        freezeEnd: "2026-12-30",
      }),
    ).toMatchObject({ action: "freeze" });
  });

  it("restaurant: open a check, add an item, settle", () => {
    expect(
      OpenCheckBody.parse({
        outletId: 2,
        tableId: null,
        guests: 3,
        waiterName: "Sara",
      }).outletId,
    ).toBe(2);
    expect(
      AddCheckItemBody.parse({ menuItemId: "9", quantity: 2 }),
    ).toMatchObject({
      menuItemId: 9,
      quantity: 2,
    });
    expect(SettleCheckBody.parse({ paymentMethod: "cash" })).toBeTruthy();
    expect(() => RestaurantOutletQuery.parse({ outletId: "" })).not.toThrow();
  });

  it("sports: weekly session with HH:MM times", () => {
    expect(
      CreateSportSessionBody.parse({
        dayOfWeek: 1,
        startTime: "17:00",
        endTime: "18:30",
      }),
    ).toMatchObject({ startTime: "17:00" });
  });
});

describe("ERP schemas reject bad input", () => {
  it("rejects a non-numeric id", () => {
    expect(() => IdParams.parse({ id: "abc" })).toThrow();
  });
  it("rejects a malformed period", () => {
    expect(() => PeriodParams.parse({ period: "2026-13" })).toThrow();
    expect(() => PeriodParams.parse({ period: "Dec 2026" })).toThrow();
  });
  it("rejects a bad entry date and an unknown account type", () => {
    expect(() =>
      CreateGlEntryBody.parse({ entryDate: "16/12/2026", lines: [] }),
    ).toThrow();
    expect(() =>
      CreateGlAccountBody.parse({
        code: "1",
        nameAr: "x",
        accountType: "cash",
      }),
    ).toThrow();
  });
  it("rejects negative money and a zero quantity", () => {
    expect(() => UpdatePayrollLineBody.parse({ overtime: -5 })).toThrow();
    expect(() =>
      AddCheckItemBody.parse({ menuItemId: 1, quantity: 0 }),
    ).toThrow();
  });
  it("rejects an unknown leave decision and a missing outlet", () => {
    expect(() => DecideHrLeaveBody.parse({ decision: "maybe" })).toThrow();
    expect(() => OpenCheckBody.parse({ guests: 2 })).toThrow();
  });
});
