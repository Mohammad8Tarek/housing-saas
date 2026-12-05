import { describe, it, expect } from "vitest";
import { parseAllowedOrigins, isOriginAllowed } from "../cors-origins.js";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const prod = env({ NODE_ENV: "production" });

describe("parseAllowedOrigins", () => {
  it("reads FRONTEND_ORIGINS and the older ALLOWED_ORIGINS", () => {
    expect(
      parseAllowedOrigins(
        env({
          FRONTEND_ORIGINS: "https://a.example.com, https://b.example.com/",
          ALLOWED_ORIGINS: "https://c.example.com,https://a.example.com",
        }),
      ),
    ).toEqual([
      "https://a.example.com",
      "https://b.example.com",
      "https://c.example.com",
    ]);
  });
  it("is empty when nothing is set", () => {
    expect(parseAllowedOrigins(env({}))).toEqual([]);
  });
});

describe("isOriginAllowed", () => {
  const list = ["https://app.example.com"];
  it("allows listed origins and requests without an Origin header", () => {
    expect(isOriginAllowed("https://app.example.com", list, prod)).toBe(true);
    expect(isOriginAllowed(undefined, list, prod)).toBe(true);
  });
  it("refuses any other vercel.app site, even though the list has none", () => {
    expect(isOriginAllowed("https://evil.vercel.app", list, prod)).toBe(false);
    expect(isOriginAllowed("https://evil.vercel.app", [], env({}))).toBe(false);
  });
  it("allows localhost only outside production", () => {
    expect(isOriginAllowed("http://localhost:9000", [], env({}))).toBe(true);
    expect(isOriginAllowed("http://localhost:9000", [], prod)).toBe(false);
  });
  it("refuses everything cross-origin in production with an empty list", () => {
    expect(isOriginAllowed("https://app.example.com", [], prod)).toBe(false);
  });
});
