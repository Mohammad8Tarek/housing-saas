import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "@workspace/db";
import {
  addMonthsUtc,
  checkBedGrowth,
  ensureLegacyLicenses,
  evaluateBedGrowth,
  evaluateLicenseState,
  getLicenseState,
  isSignInBlockedByLicense,
  licenseGuard,
  resolveLicenseEnd,
  type LicenseRow,
} from "../../lib/licensing";

// ─────────────────────────────────────────────────────────────────────────────
// Licensing & activation.
//
// The decision logic is pure (evaluateLicenseState / evaluateBedGrowth /
// resolveLicenseEnd) and is tested directly. The database-backed paths are
// tested against a mocked pool, so the suite needs no Postgres: it proves what
// the API answers for an expired license, an over-cap bed request, a
// within-cap one, an extension, and a property the caller does not own.
// ─────────────────────────────────────────────────────────────────────────────

const NOW = new Date("2026-12-06T00:00:00Z");
const DAY = 86_400_000;

function licenseRow(over: Partial<LicenseRow> = {}): LicenseRow {
  return {
    id: 1,
    propertyId: 2,
    plan: "annual",
    startsAt: new Date(NOW.getTime() - 300 * DAY),
    endsAt: new Date(NOW.getTime() + 200 * DAY),
    bedCap: 200,
    issuedByUserId: 1,
    issuedByUsername: "owner",
    suspendedAt: null,
    suspendedByUsername: null,
    suspendReason: null,
    note: null,
    updatedAt: NOW,
    ...over,
  };
}

/** Route the mocked pool by the SQL it is asked for. */
function mockPool(opts: {
  license?: any;
  schema?: string | null;
  beds?: number;
  properties?: Array<{ id: number }>;
  onInsert?: (sql: string, params?: any[]) => void;
}) {
  return vi.spyOn(pool as any, "query").mockImplementation((async (
    sql: string,
    params?: any[],
  ) => {
    const s = String(sql);
    opts.onInsert?.(s, params);
    if (s.includes("FROM public.property_licenses")) {
      return { rows: opts.license ? [opts.license] : [] };
    }
    if (s.includes("schema_name FROM public.properties")) {
      return {
        rows:
          opts.schema === null ? [] : [{ schema_name: opts.schema ?? "demo" }],
      };
    }
    if (s.includes(".rooms")) {
      return { rows: [{ beds: opts.beds ?? 0 }] };
    }
    if (s.includes("FROM public.properties p")) {
      return { rows: opts.properties ?? [] };
    }
    return { rows: [] };
  }) as any);
}

function dbRow(over: Record<string, any> = {}) {
  return {
    id: 1,
    property_id: 2,
    plan: "annual",
    starts_at: new Date(NOW.getTime() - 300 * DAY).toISOString(),
    ends_at: new Date(NOW.getTime() + 200 * DAY).toISOString(),
    bed_cap: 200,
    issued_by_user_id: 1,
    issued_by_username: "owner",
    suspended_at: null,
    suspended_by_username: null,
    suspend_reason: null,
    note: null,
    updated_at: NOW.toISOString(),
    ...over,
  };
}

function fakeRes() {
  const res: any = {
    statusCode: 200,
    body: null,
  };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: any) => {
    res.body = body;
    return res;
  };
  return res;
}

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── 1. Expiry ─────────────────────────────────────────────────────────────

describe("license expiry", () => {
  it("an expired license is read-only, not a lock-out", () => {
    const state = evaluateLicenseState(
      licenseRow({ endsAt: new Date(NOW.getTime() - DAY) }),
      120,
      NOW,
    );
    expect(state.status).toBe("expired");
    expect(state.canWrite).toBe(false);
    expect(state.canSignIn).toBe(true);
    expect(state.warning).toBe("expired");
    expect(state.daysLeft).toBe(0);
    expect(state.messageEn).toMatch(/read-only/i);
    expect(state.messageAr).toMatch(/القراءة فقط/);
  });

  it("warns 30 days out, escalates inside 7, silent before that", () => {
    const at = (days: number) =>
      evaluateLicenseState(
        licenseRow({ endsAt: new Date(NOW.getTime() + days * DAY) }),
        10,
        NOW,
      );

    expect(at(30).warning).toBe("notice");
    expect(at(29).warning).toBe("notice");
    expect(at(7).warning).toBe("urgent");
    expect(at(31).warning).toBe("none");
    expect(at(31).messageEn).toBe("");
  });

  it("a suspended property is a full lock, sign-in included", () => {
    const state = evaluateLicenseState(
      licenseRow({ suspendedAt: NOW, suspendReason: "unpaid" }),
      10,
      NOW,
    );
    expect(state.status).toBe("suspended");
    expect(state.canWrite).toBe(false);
    expect(state.canSignIn).toBe(false);
    expect(state.canAddBeds).toBe(false);
    expect(state.warning).toBe("suspended");
    expect(state.suspendReason).toBe("unpaid");
  });

  it("a property with no license row is unlicensed and read-only", () => {
    const state = evaluateLicenseState(null, 0, NOW);
    expect(state.status).toBe("missing");
    expect(state.canWrite).toBe(false);
    expect(state.canSignIn).toBe(true);
    expect(state.bedCap).toBeNull();
  });

  it("a license that has not started yet is read-only", () => {
    const state = evaluateLicenseState(
      licenseRow({ startsAt: new Date(NOW.getTime() + 5 * DAY) }),
      10,
      NOW,
    );
    expect(state.status).toBe("not_started");
    expect(state.canWrite).toBe(false);
  });
});

// ─── 2. Bed cap ────────────────────────────────────────────────────────────

describe("bed cap enforcement", () => {
  const active = (cap: number, beds: number) =>
    evaluateLicenseState(licenseRow({ bedCap: cap }), beds, NOW);

  it("blocks a room that would cross the cap", () => {
    const state = active(200, 195);
    const decision = evaluateBedGrowth(state, 10);
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("LICENSE_BED_CAP_EXCEEDED");
    expect(decision.messageEn).toContain("200");
    expect(decision.messageEn).toContain("195");
    expect(decision.messageEn).toContain("5 over");
  });

  it("allows a room that lands exactly on the cap", () => {
    expect(evaluateBedGrowth(active(200, 195), 5).allowed).toBe(true);
  });

  it("allows growth while there is room", () => {
    expect(evaluateBedGrowth(active(200, 100), 20).allowed).toBe(true);
  });

  it("an expired license cannot add beds even at zero beds", () => {
    const state = evaluateLicenseState(
      licenseRow({ endsAt: new Date(NOW.getTime() - DAY) }),
      0,
      NOW,
    );
    const decision = evaluateBedGrowth(state, 1);
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("LICENSE_EXPIRED");
  });

  it("an unlicensed property cannot add beds", () => {
    const decision = evaluateBedGrowth(evaluateLicenseState(null, 0, NOW), 1);
    expect(decision.allowed).toBe(false);
    expect(decision.code).toBe("LICENSE_MISSING");
  });

  it("a suspended property cannot add beds", () => {
    const state = evaluateLicenseState(
      licenseRow({ suspendedAt: NOW }),
      0,
      NOW,
    );
    expect(evaluateBedGrowth(state, 1).code).toBe("LICENSE_SUSPENDED");
  });
});

// ─── 3. Database-backed checks ─────────────────────────────────────────────

describe("checkBedGrowth against the database", () => {
  it("counts the property's real beds and blocks the over-cap request", async () => {
    mockPool({ license: dbRow({ bed_cap: 50 }), schema: "demo", beds: 45 });

    const blocked = await checkBedGrowth(2, 6);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.decision.code).toBe("LICENSE_BED_CAP_EXCEEDED");
      expect(blocked.state.bedCount).toBe(45);
      expect(blocked.state.bedCap).toBe(50);
      expect(blocked.state.bedsRemaining).toBe(5);
    }

    const allowed = await checkBedGrowth(2, 5);
    expect(allowed.ok).toBe(true);
  });

  it("reads the license row and the bed count for the state", async () => {
    mockPool({ license: dbRow({ bed_cap: 300 }), schema: "demo", beds: 250 });
    const state = await getLicenseState(2);
    expect(state.status).toBe("active");
    expect(state.bedCap).toBe(300);
    expect(state.bedCount).toBe(250);
    expect(state.bedsRemaining).toBe(50);
  });

  it("fails closed when the license cannot be read", async () => {
    vi.spyOn(pool as any, "query").mockRejectedValue(new Error("db down"));
    const state = await getLicenseState(2);
    expect(state.status).toBe("missing");
    expect(state.canWrite).toBe(false);
    expect(state.canAddBeds).toBe(false);
  });
});

// ─── 4. Extension ──────────────────────────────────────────────────────────

describe("license extension", () => {
  it("extends from the current end date, not from today", () => {
    const existing = licenseRow({ endsAt: new Date("2027-03-10T00:00:00Z") });
    const end = resolveLicenseEnd({
      existing,
      plan: "monthly",
      months: 1,
      now: NOW,
    });
    expect(end.toISOString().slice(0, 10)).toBe("2027-04-10");
  });

  it("extends from today when the license already expired", () => {
    const existing = licenseRow({ endsAt: new Date(NOW.getTime() - 10 * DAY) });
    const end = resolveLicenseEnd({
      existing,
      plan: "monthly",
      months: 1,
      now: NOW,
    });
    expect(end.toISOString().slice(0, 10)).toBe("2027-01-06");
  });

  it("defaults the duration by plan", () => {
    expect(
      resolveLicenseEnd({ existing: null, plan: "annual", now: NOW })
        .toISOString()
        .slice(0, 10),
    ).toBe("2027-12-06");
    expect(
      resolveLicenseEnd({ existing: null, plan: "monthly", now: NOW })
        .toISOString()
        .slice(0, 10),
    ).toBe("2027-01-06");
  });

  it("an exact end date always wins", () => {
    const end = resolveLicenseEnd({
      existing: licenseRow(),
      plan: "custom",
      endsAt: new Date("2028-05-01T00:00:00Z"),
      now: NOW,
    });
    expect(end.toISOString().slice(0, 10)).toBe("2028-05-01");
  });

  it("clamps month-end instead of rolling into the next month", () => {
    expect(
      addMonthsUtc(new Date("2027-01-31T00:00:00Z"), 1)
        .toISOString()
        .slice(0, 10),
    ).toBe("2027-02-28");
  });
});

// ─── 5. The request gate ───────────────────────────────────────────────────

describe("licenseGuard", () => {
  const req = (over: Record<string, any> = {}) => ({
    method: "POST",
    path: "/rooms",
    session: {
      userId: 1,
      propertyId: 2,
      isSystemAdmin: false,
      userRole: "admin",
    },
    query: { propertyId: "2" },
    body: {},
    headers: {},
    ...over,
  });

  it("refuses a write on an expired property", async () => {
    mockPool({
      license: dbRow({ ends_at: new Date(NOW.getTime() - DAY).toISOString() }),
    });
    const res = fakeRes();
    const next = vi.fn();

    await licenseGuard()(req() as any, res, next as any);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe("LICENSE_EXPIRED");
  });

  it("still allows reads on an expired property", async () => {
    mockPool({
      license: dbRow({ ends_at: new Date(NOW.getTime() - DAY).toISOString() }),
    });
    const res = fakeRes();
    const next = vi.fn();

    await licenseGuard()(
      req({ method: "GET", path: "/rooms" }) as any,
      res,
      next as any,
    );

    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
  });

  it("refuses reads too when the property is suspended", async () => {
    mockPool({ license: dbRow({ suspended_at: NOW.toISOString() }) });
    const res = fakeRes();
    const next = vi.fn();

    await licenseGuard()(
      req({ method: "GET", path: "/rooms" }) as any,
      res,
      next as any,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.body.code).toBe("PROPERTY_SUSPENDED");
  });

  it("lets a super admin through an expired property", async () => {
    mockPool({
      license: dbRow({ ends_at: new Date(NOW.getTime() - DAY).toISOString() }),
    });
    const res = fakeRes();
    const next = vi.fn();

    await licenseGuard()(
      req({
        session: { userId: 9, isSystemAdmin: true, propertyId: 2 },
      }) as any,
      res,
      next as any,
    );

    expect(next).toHaveBeenCalled();
  });

  it("blocks sign-in when every property of the user is suspended", async () => {
    mockPool({ license: dbRow({ suspended_at: NOW.toISOString() }) });
    const blocked = await isSignInBlockedByLicense([2], false);
    expect(blocked.blocked).toBe(true);

    vi.restoreAllMocks();
    mockPool({ license: dbRow({ suspended_at: null }) });
    const ok = await isSignInBlockedByLicense([2, 3], false);
    expect(ok.blocked).toBe(false);
  });
});

// ─── 6. Legacy backfill ────────────────────────────────────────────────────

describe("legacy license backfill", () => {
  it("gives a pre-existing property a 2099 license with 25% bed headroom", async () => {
    const inserts: any[] = [];
    mockPool({
      properties: [{ id: 7 }],
      schema: "demo",
      beds: 100,
      onInsert: (sql, params) => {
        if (sql.includes("INSERT INTO public.property_licenses"))
          inserts.push(params);
      },
    });

    const result = await ensureLegacyLicenses();
    expect(result.created).toBe(1);
    expect(inserts.length).toBe(1);
    const [propertyId, endsAt, bedCap] = inserts[0];
    expect(propertyId).toBe(7);
    expect(String(endsAt)).toContain("2099-12-31");
    expect(bedCap).toBe(125);
  });
});

// ─── 7. Ownership: issuing is super-admin only ─────────────────────────────

describe("issuing a license is restricted to the platform owner", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const source = readFileSync(join(here, "..", "licensing.ts"), "utf8");

  it("every write route carries requireSuperAdmin", () => {
    const routes = source.split(/router\.(post|patch|put|delete)\(/).slice(1);
    const blocks: string[] = [];
    for (let i = 0; i < routes.length; i += 2) {
      blocks.push(routes[i + 1] ?? "");
    }
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (const block of blocks) {
      const head = block.slice(0, 400);
      expect(head).toMatch(/requireSuperAdmin\s*\(/);
    }
  });

  it("the overview and history reads are super-admin only too", () => {
    expect(source).toMatch(/"\/licensing\/overview",\s*requireSuperAdmin\(\)/s);
    expect(source).toMatch(
      /"\/licensing\/properties\/:propertyId\/history",\s*requireSuperAdmin\(\)/s,
    );
  });

  it("the status read needs an authenticated user and a property scope", () => {
    expect(source).toMatch(/"\/licensing\/status",\s*requireAuth/s);
    expect(source).toMatch(/assertPropertyAccess\(req, res, propertyId\)/);
  });

  it("the license gate is mounted before the admin routers", () => {
    const indexSource = readFileSync(join(here, "..", "index.ts"), "utf8");
    const guardAt = indexSource.indexOf("router.use(licenseGuard())");
    const roomsAt = indexSource.indexOf("router.use(roomsRouter)");
    expect(guardAt).toBeGreaterThan(-1);
    expect(roomsAt).toBeGreaterThan(guardAt);
  });
});
