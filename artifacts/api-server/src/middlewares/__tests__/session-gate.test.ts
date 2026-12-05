import { describe, it, expect, vi, beforeEach } from "vitest";

// A plain function delegating to a swappable impl, so vitest's call tracking
// does not attach its own handlers to a rejected promise.
let impl: (...a: any[]) => Promise<any> = async () => null;
let calls = 0;
const loadAuthUser = {
  mockReset() {
    impl = async () => null;
    calls = 0;
  },
  mockResolvedValue(v: any) {
    impl = async () => v;
  },
  mockImplementation(f: any) {
    impl = f;
  },
  get count() {
    return calls;
  },
};
vi.mock("../permissions.js", () => ({
  loadAuthUser: (...a: any[]) => {
    calls++;
    return impl(...a);
  },
}));

const { sessionGate } = await import("../session-gate.js");

function run(req: any) {
  const res: any = {
    statusCode: 0,
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    json: vi.fn(),
  };
  const next = vi.fn();
  sessionGate(req, res, next);
  return { res, next };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("sessionGate", () => {
  beforeEach(() => loadAuthUser.mockReset());

  it("rejects a request with no session", () => {
    const { res, next } = run({ path: "/rooms", headers: {}, session: {} });
    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
    expect(loadAuthUser.count).toBe(0);
  });

  it("loads the auth user for a logged-in request and continues", async () => {
    loadAuthUser.mockResolvedValue({ id: 1 });
    const { next } = run({
      path: "/rooms",
      headers: {},
      session: { userId: 1 },
    });
    await tick();
    expect(loadAuthUser.count).toBe(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("stops when loadAuthUser denies (it already sent the response)", async () => {
    loadAuthUser.mockResolvedValue(null);
    const { next } = run({
      path: "/rooms",
      headers: {},
      session: { userId: 1 },
    });
    await tick();
    expect(next).not.toHaveBeenCalled();
  });

  it("passes errors from loadAuthUser to next(err)", async () => {
    const err = new Error("db down");
    loadAuthUser.mockImplementation(() => Promise.reject(err));
    const { next } = run({
      path: "/rooms",
      headers: {},
      session: { userId: 1 },
    });
    await tick();
    expect(next).toHaveBeenCalledWith(err);
  });

  it("keeps public, gate and keyed hr-sync paths open", () => {
    for (const [path, headers] of [
      ["/public/room-info", {}],
      ["/gate/scan", {}],
      ["/hr-sync/feed", { "x-api-key": "k" }],
      ["/hr-sync/mock-feed", {}],
    ] as const) {
      const { next } = run({ path, headers, session: {} });
      expect(next).toHaveBeenCalledTimes(1);
    }
    expect(loadAuthUser.count).toBe(0);
  });

  it("skips the user load for /auth/ paths so 2FA setup stays reachable", () => {
    const { next } = run({
      path: "/auth/2fa/enable",
      headers: {},
      session: { userId: 1, mfaSetupRequired: true },
    });
    expect(next).toHaveBeenCalledTimes(1);
    expect(loadAuthUser.count).toBe(0);
  });
});
