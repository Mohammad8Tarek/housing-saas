import { getSecurityHeaders } from "./security-signer";

const DEFAULT_RAILWAY_API_URL =
  "https://housing-saas-production.up.railway.app";

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  // In web browsers, always use relative paths ("") so the browser/Vite proxy
  // handles requests with same-origin cookies and credentials correctly.
  return "";
}

export function resolveApiUrl(path: string): string {
  if (!path.startsWith("/api")) return path;
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${path}` : path;
}

export function createWebSocketUrl(
  path: string,
  search: URLSearchParams,
): string {
  const configured =
    import.meta.env.VITE_WS_URL?.trim() || import.meta.env.VITE_API_URL?.trim();
  const baseUrl =
    configured ||
    (typeof window !== "undefined" &&
    window.location.hostname.endsWith(".vercel.app")
      ? DEFAULT_RAILWAY_API_URL
      : getApiBaseUrl());
  const url = new URL(path, baseUrl || window.location.origin);
  url.protocol =
    url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
  url.search = search.toString();
  return url.toString();
}

// ─── CSRF ────────────────────────────────────────────────────────────────────
// State-changing requests carry a token minted from the session, so a forged
// same-site request without the session's token is refused. The token is
// fetched once and refreshed after login or whenever the server says it is
// stale (a new session gets a new token).
const CSRF_HEADER = "X-CSRF-Token";
let csrfToken: string | null = null;
let csrfPending: Promise<string | null> | null = null;

export function setCsrfToken(token: string | null | undefined): void {
  csrfToken = token ? String(token) : null;
  csrfPending = null;
}

async function loadCsrfToken(): Promise<string | null> {
  try {
    const res = await fetch(resolveApiUrl("/api/csrf"), {
      credentials: "include",
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { csrfToken?: string };
    setCsrfToken(body?.csrfToken);
    return csrfToken;
  } catch {
    return null;
  }
}

export function ensureCsrfToken(force = false): Promise<string | null> {
  if (force) setCsrfToken(null);
  if (csrfToken) return Promise.resolve(csrfToken);
  if (!csrfPending) {
    csrfPending = loadCsrfToken().finally(() => {
      csrfPending = null;
    });
  }
  return csrfPending;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

// A write has to say which property it is for: the server refuses one that
// names none rather than falling back to whatever the session happens to hold,
// which is how a request created from the Sandbox once landed in another
// property. The active property is already kept in localStorage for the rest of
// the app, so the one place every request passes through adds it.
const PROPERTY_SKIP_PREFIXES = [
  "/api/auth",
  "/api/portal",
  "/api/gate",
  "/api/hr-sync",
  "/api/bridge-credentials",
  "/api/room-service",
  "/api/public",
  "/api/licensing",
];

function activePropertyIdForWrites(): number | null {
  try {
    const raw = window.localStorage.getItem("activePropertyId");
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function appendPropertyId(url: string, propertyId: number): string {
  if (/[?&]propertyId=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}propertyId=${propertyId}`;
}

let fetchInterceptorInstalled = false;

export function installApiFetchInterceptor(): void {
  if (fetchInterceptorInstalled || typeof window === "undefined") return;

  const originalFetch = window.fetch.bind(window);

  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as Request)?.url || "";

    let targetPath = "/";
    try {
      if (urlStr.startsWith("http")) {
        targetPath = new URL(urlStr).pathname;
      } else {
        targetPath = urlStr.split("?")[0] || "/";
      }
    } catch {
      targetPath = "/";
    }

    const isApi = targetPath.startsWith("/api");
    const method = String(
      init?.method ||
        (typeof input === "object" && "method" in input
          ? (input as Request).method
          : "GET"),
    ).toUpperCase();
    const mutating = isApi && MUTATING.has(method);

    // Where the request actually goes (relative paths are rebased on the API).
    const finalUrl =
      typeof input === "string"
        ? resolveApiUrl(input)
        : input instanceof URL && input.pathname.startsWith("/api")
          ? resolveApiUrl(`${input.pathname}${input.search}`)
          : input;

    const buildInit = (token: string | null): RequestInit | undefined => {
      if (!isApi) return init;
      try {
        const headers = new Headers(init?.headers);
        for (const [k, v] of Object.entries(
          getSecurityHeaders(method, targetPath),
        )) {
          if (!headers.has(k)) headers.set(k, v);
        }
        if (mutating && token && !headers.has(CSRF_HEADER)) {
          headers.set(CSRF_HEADER, token);
        }
        return { ...init, headers };
      } catch {
        return init;
      }
    };

    // Name the property on writes that do not name one themselves.
    let requestUrl: any = finalUrl;
    if (
      mutating &&
      typeof input === "string" &&
      !PROPERTY_SKIP_PREFIXES.some((p) => targetPath.startsWith(p)) &&
      !/[?&]propertyId=/.test(urlStr)
    ) {
      const propertyId = activePropertyIdForWrites();
      if (propertyId) {
        requestUrl =
          typeof finalUrl === "string"
            ? appendPropertyId(finalUrl, propertyId)
            : finalUrl;
      }
    }

    const isRequestInput =
      typeof input === "object" && input instanceof Request;

    // A Request carries its own method and body. Rebuilding it with a plain
    // init would drop the body, and an empty POST still looks like a valid
    // call: the server writes nothing and nobody notices for weeks. So a
    // Request input is re-wrapped, not re-initialised.
    const send = async (token: string | null) => {
      if (!isRequestInput) return originalFetch(requestUrl, buildInit(token));
      const base = new Request(requestUrl as string, input as Request);
      const headers = new Headers(base.headers);
      if (isApi) {
        for (const [k, v] of Object.entries(
          getSecurityHeaders(method, targetPath),
        )) {
          if (!headers.has(k)) headers.set(k, v);
        }
        if (mutating && token && !headers.has(CSRF_HEADER)) {
          headers.set(CSRF_HEADER, token);
        }
      }
      return originalFetch(new Request(base, { headers }));
    };

    const token = mutating ? await ensureCsrfToken() : null;
    let res = await send(token);

    // A session that was recreated (login, expiry, restart) hands out a new
    // token: refresh once and replay the request instead of failing the screen.
    if (mutating && res.status === 403 && (await isCsrfFailure(res))) {
      const fresh = await ensureCsrfToken(true);
      if (fresh) res = await send(fresh);
    }

    // Signing in replaces the session, so the token that was just used is dead.
    if (targetPath.endsWith("/auth/login") && res.ok) setCsrfToken(null);

    return res;
  }) as typeof window.fetch;

  fetchInterceptorInstalled = true;
}

async function isCsrfFailure(res: Response): Promise<boolean> {
  try {
    const body = (await res.clone().json()) as { code?: string };
    return body?.code === "CSRF_TOKEN_INVALID";
  } catch {
    return false;
  }
}
