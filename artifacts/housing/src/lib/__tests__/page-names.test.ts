import { describe, expect, it } from "vitest";
import { PAGE_NAMES } from "../../config/page-names";

describe("page names", () => {
  it.each(["ar", "en"] as const)("no two pages share a name in %s", (lang) => {
    const names = Object.values(PAGE_NAMES).map((n) => n[lang]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("the Arabic name is Arabic and the English name is English", () => {
    for (const n of Object.values(PAGE_NAMES)) {
      expect(n.ar).not.toMatch(/[A-Za-z]/);
      expect(n.en).not.toMatch(/[\u0600-\u06FF]/);
    }
  });
});
