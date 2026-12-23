import { describe, expect, it } from "vitest";
import { requestLanguage, wantsArabic } from "../error-response.js";

describe("requestLanguage", () => {
  it("follows the app's own language over the browser's", () => {
    expect(
      requestLanguage({
        query: { lang: "ar" },
        headers: { "accept-language": "en-US,en;q=0.9" },
      }),
    ).toBe("ar");
    expect(
      requestLanguage({
        headers: { "x-app-language": "en", "accept-language": "ar-EG" },
      }),
    ).toBe("en");
  });

  it("follows the browser's header when the app says nothing", () => {
    expect(
      requestLanguage({ headers: { "accept-language": "ar-EG,ar" } }),
    ).toBe("ar");
    expect(requestLanguage({ headers: { "accept-language": "en-GB" } })).toBe(
      "en",
    );
  });

  it("answers Arabic when nothing states a language", () => {
    // Arabic-first product: a client that says nothing is an Arabic screen,
    // and English is the fallback for one that asks for it.
    expect(requestLanguage({})).toBe("ar");
    expect(requestLanguage({ headers: {} })).toBe("ar");
    expect(wantsArabic({})).toBe(true);
  });

  it("ignores a language it does not know", () => {
    expect(
      requestLanguage({
        query: { lang: "fr" },
        headers: { "accept-language": "ar" },
      }),
    ).toBe("ar");
  });

  it("takes the first value when the query repeats", () => {
    expect(
      requestLanguage({ query: { lang: ["ar", "en"] }, headers: {} }),
    ).toBe("ar");
  });

  it("answers the boolean form", () => {
    expect(wantsArabic({ query: { lang: "ar" } })).toBe(true);
    expect(wantsArabic({ headers: { "accept-language": "en" } })).toBe(false);
  });
});
