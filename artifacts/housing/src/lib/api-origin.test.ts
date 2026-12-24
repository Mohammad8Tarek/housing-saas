import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

type Captured = { url: string; request?: Request; init?: RequestInit };

const originalGlobals = {
  window: (globalThis as any).window,
  fetch: (globalThis as any).fetch,
};

let captured: Captured[] = [];

function installFakeBrowser(): void {
  captured = [];
  const fakeFetch = async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : (input?.url ?? "");
    if (url.includes("/api/csrf")) {
      return new Response(JSON.stringify({ csrfToken: "test-token" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    captured.push({
      url,
      request: input instanceof Request ? input : undefined,
      init,
    });
    return new Response("{}", {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  (globalThis as any).window = {
    fetch: fakeFetch,
    localStorage: {
      getItem: (key: string) => (key === "activePropertyId" ? "1" : null),
      setItem: () => undefined,
    },
    location: { hostname: "localhost", origin: "http://localhost" },
  };
  (globalThis as any).fetch = fakeFetch;
}

async function install(): Promise<void> {
  const mod = await import("./api-origin");
  mod.installApiFetchInterceptor();
}

describe("api fetch interceptor", () => {
  // The interceptor installs once per page, so the fake browser is set up
  // before it wraps window.fetch and only the captured calls reset per test.
  beforeAll(async () => {
    installFakeBrowser();
    await install();
  });

  beforeEach(() => {
    captured = [];
  });

  afterAll(() => {
    (globalThis as any).window = originalGlobals.window;
    (globalThis as any).fetch = originalGlobals.fetch;
  });

  it("keeps the body of a Request input and does not rewrite its URL", async () => {
    const body = JSON.stringify({ propertyId: 7, firstName: "TEST" });
    const request = new Request("http://localhost/api/profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

    await (globalThis as any).window.fetch(request);

    expect(captured).toHaveLength(1);
    const sent = captured[0];
    // A Request input must still carry its body: rebuilding it as
    // fetch(url, init) silently sent an empty request.
    expect(sent.request).toBeDefined();
    expect(await sent.request!.text()).toBe(body);
    expect(sent.request!.method).toBe("POST");
    expect(sent.url).not.toContain("propertyId=");
  });

  it("names the selected property on a string write and keeps its body", async () => {
    const body = JSON.stringify({ firstName: "TEST" });

    await (globalThis as any).window.fetch("/api/profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

    expect(captured).toHaveLength(1);
    const sent = captured[0];
    expect(sent.url).toContain("propertyId=1");
    expect(sent.init?.body).toBe(body);
  });
});
