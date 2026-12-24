import { describe, expect, it } from "vitest";
import type { Company } from "../company";
import { printDocumentHtml } from "../print-document";
import { folioDocument } from "../../pages/front-office/folio-document";

const company: Company = {
  legalNameAr: "شركة النيل",
  legalNameEn: "",
  taxId: "123-456-789",
  commercialRegister: "",
  addressAr: "القاهرة",
  addressEn: "Cairo",
  phone: "",
  email: "",
  footerAr: "",
  footerEn: "",
  yearEndMonth: 12,
  hotelName: "Nile Hotel",
  logo: "",
};
const paper = (extra = {}) =>
  printDocumentHtml({
    ar: true,
    company,
    title: "أمر شراء",
    columns: [{ label: "البيان" }],
    rows: [["أرز"]],
    ...extra,
  });

describe("a printed document", () => {
  it("names the company in the document's language, or in the one it has", () => {
    expect(paper()).toContain('dir="rtl"');
    expect(paper()).toContain("شركة النيل");
    const english = paper({ ar: false });
    expect(english).toContain("شركة النيل");
    expect(english).toContain("Cairo");
    expect(english).toContain("Tax no.: 123-456-789");
    expect(english).not.toContain("القاهرة");
  });

  it("falls back to the hotel's name before anything is filled in", () => {
    const html = paper({ company: { ...company, legalNameAr: "", taxId: "" } });
    expect(html).toContain("<strong>Nile Hotel</strong>");
    expect(html).not.toContain("الرقم الضريبي");
  });

  it("never lets typed text become markup", () => {
    const bad = `<img src=x onerror="alert(1)">`;
    const html = paper({
      company: { ...company, legalNameAr: bad, logo: `javascript:"${bad}` },
      number: bad,
      rows: [[bad]],
      facts: [["x", bad]],
      notes: bad,
      signatures: [bad],
    });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x");
  });
});

describe("a guest's bill", () => {
  const line = (id: number, kind: string, amount: number, extra = {}) => ({
    id,
    businessDate: "2026-12-24",
    kind,
    code: "",
    description: "",
    amount,
    method: null,
    source: "manual",
    voided: false,
    runningBalance: 0,
    ...extra,
  });
  const folio = {
    id: 7,
    guestName: "ضيف",
    roomType: "",
    ratePlanId: null,
    checkInDate: "2026-12-23",
    checkOutDate: "2026-12-24",
    status: "closed",
    currency: "USD",
    summary: {
      charges: 114,
      payments: 114,
      adjustments: 0,
      balance: 0,
      postings: 3,
    },
    postings: [
      line(1, "charge", 100),
      line(2, "charge", 14, { source: "tax" }),
      line(3, "charge", 900, { voided: true }),
      line(4, "payment", -114, { method: "cash" }),
    ],
  };

  it("adds up what was charged, splits the tax, and leaves voided lines out", () => {
    const bill = folioDocument(folio, false);
    expect(bill.title).toBe("Guest bill");
    expect(bill.notice).toBeUndefined();
    expect(bill.rows).toHaveLength(3);
    expect(bill.totals).toEqual([
      ["Before tax", "100.00 USD"],
      ["Tax", "14.00 USD"],
      ["Total", "114.00 USD"],
      ["Paid", "114.00 USD"],
      ["Balance due", "0.00 USD"],
    ]);
  });

  it("says when it is not final", () => {
    const { notice, title } = folioDocument({ ...folio, status: "open" }, true);
    expect(title).toBe("كشف حساب نزيل");
    expect(notice).toBeTruthy();
  });
});
