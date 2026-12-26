import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * Isolation and guard invariants for the front-office router, checked against
 * the source so a later edit cannot quietly drop them:
 *   • every route carries a front_office permission guard,
 *   • every handler resolves the property through resolveProperty, which fails
 *     closed via assertPropertyAccess,
 *   • the close is super-safe: it locks the business-date row and can only be
 *     run by someone holding front_office.close_day,
 *   • nothing reaches outside the property schema (no public.*, no bare pool).
 */

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "..", "front-office.ts"), "utf8");

describe("front-office router", () => {
  it("guards every route with a front_office permission", () => {
    const routes = source.match(/router\.(get|post|patch|put|delete)\(/g) ?? [];
    const guards =
      source.match(/requireAnyPermission\(\s*\["front_office"/g) ?? [];
    expect(routes.length).toBeGreaterThan(0);
    expect(guards.length).toBe(routes.length);
  });

  it("checks the property on every handler before touching a schema", () => {
    const handlers =
      source.match(/async \(req, res\): Promise<void> => \{/g) ?? [];
    const checks =
      source.match(/const propertyId = resolveProperty\(req, res\);/g) ?? [];
    expect(handlers.length).toBeGreaterThan(0);
    // addPosting is shared by two routes and does its own check.
    expect(checks.length).toBeGreaterThanOrEqual(handlers.length);
    expect(source).toContain("assertPropertyAccess(req, res, propertyId)");
  });

  it("never reads or writes another property's data", () => {
    expect(source).not.toMatch(
      /public\.(folios|folio_postings|rate_plans|business_dates)/,
    );
    expect(source).not.toContain("pool.query");
  });

  it("locks the business date before closing it", () => {
    const closeBlock = source.slice(
      source.indexOf('"/front-office/end-of-day/close"'),
    );
    expect(closeBlock).toContain("FOR UPDATE");
    expect(closeBlock).toContain("nextBusinessDate");
    expect(closeBlock.indexOf("FOR UPDATE")).toBeLessThan(
      closeBlock.indexOf("INSERT INTO end_of_day_runs"),
    );
  });

  it("only lets a close_day holder roll the date", () => {
    const closeIdx = source.indexOf('"/front-office/end-of-day/close"');
    const guard = source.slice(closeIdx, closeIdx + 200);
    expect(guard).toContain('"close_day"');
  });

  it("keeps the ledger append-only (void, never delete or edit)", () => {
    expect(source).not.toMatch(/DELETE FROM folio_postings/);
    expect(source).not.toMatch(/UPDATE folio_postings\s+SET (?!voided_at)/);
  });
});
