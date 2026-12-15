import { describe, it, expect, beforeEach } from "vitest";
import { csrfProtection, CSRF_HEADER } from "../csrf.js";
import { csrfTokenFor, verifyCsrfToken } from "../../lib/csrf.js";
import { resetSecretCacheForTests } from "../../lib/secret.js";

const SID = "test-session-id-123";

type Call = { status?: number; body?: any; nexted: boolean };

function run(opts: {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  session?: Record<string, unknown> | undefined;
  sessionId?: string | null;
}): Call {
  const call: Call = { nexted: false };
  const req: any = {
    method: opts.method ?? "POST",
    path: opts.path ?? "/profiles",
    headers: opts.headers ?? {},
    session: opts.session,
  };
  if (opts.sessionId !== null) req.sessionID = opts.sessionId ?? SID;
  const res: any = {
    status(code: number) {
      call.status = code;
      return { json: (body: any) => void (call.body = body) };
    },
  };
  csrfProtection(req, res, () => {
    call.nexted = true;
  });
  return call;
}

const signedIn = { userId: 7 };

beforeEach(() => {
  resetSecretCacheForTests();
});

describe("csrfTokenFor / verifyCsrfToken", () => {
  it("is stable for one session and different for another", () => {
    const a = csrfTokenFor(SID);
    expect(a).toBe(csrfTokenFor(SID));
    expect(a).not.toBe(csrfTokenFor("other-session"));
    expect(a.length).toBeGreaterThan(20);
  });
  it("rejects empty, missing and wrong tokens", () => {
    expect(verifyCsrfToken(SID, "")).toBe(false);
    expect(verifyCsrfToken(SID, null)).toBe(false);
    expect(verifyCsrfToken(SID, "not-the-token")).toBe(false);
    expect(verifyCsrfToken(undefined, csrfTokenFor(SID))).toBe(false);
    expect(verifyCsrfToken(SID, csrfTokenFor(SID))).toBe(true);
  });
});

describe("csrfProtection", () => {
  it("lets read requests through untouched", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      const call = run({ method, session: signedIn });
      expect(call.nexted).toBe(true);
      expect(call.status).toBeUndefined();
    }
  });

  it("rejects a state-changing request with no token", () => {
    const call = run({ session: signedIn });
    expect(call.nexted).toBe(false);
    expect(call.status).toBe(403);
    expect(call.body?.code).toBe("CSRF_TOKEN_INVALID");
  });

  it("rejects a state-changing request with a wrong token", () => {
    const call = run({
      session: signedIn,
      headers: { [CSRF_HEADER]: "deadbeef" },
    });
    expect(call.nexted).toBe(false);
    expect(call.status).toBe(403);
  });

  it("rejects a token minted for a different session", () => {
    const call = run({
      session: signedIn,
      headers: { [CSRF_HEADER]: csrfTokenFor("some-other-session") },
    });
    expect(call.nexted).toBe(false);
    expect(call.status).toBe(403);
  });

  it("accepts a legitimate request carrying its own token", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const call = run({
        method,
        session: signedIn,
        headers: { [CSRF_HEADER]: csrfTokenFor(SID) },
      });
      expect(call.nexted).toBe(true);
      expect(call.status).toBeUndefined();
    }
  });

  it("accepts a portal session the same way", () => {
    const ok = run({
      session: { portal: { profileId: 3, propertyId: 2 } },
      headers: { [CSRF_HEADER]: csrfTokenFor(SID) },
    });
    expect(ok.nexted).toBe(true);
    const bad = run({ session: { portal: { profileId: 3 } } });
    expect(bad.status).toBe(403);
  });

  it("leaves unauthenticated flows alone (login, reset, two-step)", () => {
    const call = run({ path: "/auth/login", session: {} });
    expect(call.nexted).toBe(true);
  });

  it("does not block callers that authenticate by header (native app, scripts)", () => {
    const native = run({
      session: signedIn,
      headers: { "x-session-id": "abc" },
    });
    expect(native.nexted).toBe(true);
    const bearer = run({
      session: signedIn,
      headers: { authorization: "Bearer abc" },
    });
    expect(bearer.nexted).toBe(true);
  });

  it("does not block routes that authenticate outside the session", () => {
    for (const path of [
      "/public/room-request",
      "/hr-sync/receive",
      "/gate/device/event",
    ]) {
      const call = run({ path, session: signedIn });
      expect(call.nexted).toBe(true);
    }
  });
});
