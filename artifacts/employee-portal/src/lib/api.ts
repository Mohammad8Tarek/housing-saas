/**
 * api.ts — Centralized API fetch for both web and Capacitor native app
 * In browser: uses relative /api/ (proxied by Vite/Nginx), session via cookie
 * In Capacitor: uses full URL http://SERVER:PORT/api/, session via X-Session-Id header
 */
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";

const isNative = Capacitor.isNativePlatform();
const DEFAULT_PRODUCTION_API_URL = "https://resident.sunrise-resorts.com";
const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();

function isVercelHost(): boolean {
  return (
    typeof window !== "undefined" &&
    window.location.hostname.endsWith(".vercel.app")
  );
}

const SERVER_URL = (
  isNative ? configuredApiUrl || DEFAULT_PRODUCTION_API_URL : ""
).replace(/\/+$/, "");

// Cache session_id in memory to avoid slow Preferences.get on every request
let _cachedSid: string | null | undefined = undefined;

export async function getSessionId(): Promise<string | null> {
  if (_cachedSid !== undefined && _cachedSid !== null) return _cachedSid;
  if (typeof sessionStorage !== "undefined") {
    const sid = sessionStorage.getItem("session_id");
    if (sid) {
      _cachedSid = sid;
      return _cachedSid;
    }
  }
  if (typeof localStorage !== "undefined") {
    const sid = localStorage.getItem("session_id");
    if (sid) {
      _cachedSid = sid;
      return _cachedSid;
    }
  }
  if (isNative) {
    try {
      const { value } = await Preferences.get({ key: "session_id" });
      _cachedSid = value;
      return _cachedSid;
    } catch {}
  }
  return null;
}

export function clearSessionCache() {
  // Cached portal data belongs to the signed-in resident; never leak it to the next login.
  import("./query-client")
    .then((m) => m.clearPortalQueryCache())
    .catch(() => {});
  _cachedSid = undefined;
  if (typeof sessionStorage !== "undefined") {
    sessionStorage.removeItem("session_id");
    sessionStorage.removeItem("portal_employee");
  }
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("session_id");
    localStorage.removeItem("portal_employee");
  }
  if (isNative) {
    Preferences.remove({ key: "session_id" }).catch(() => {});
    Preferences.remove({ key: "portal_employee" }).catch(() => {});
  }
}

export function setCachedSessionId(sid: string) {
  _cachedSid = sid;
  if (typeof sessionStorage !== "undefined") {
    sessionStorage.setItem("session_id", sid);
  }
  if (typeof localStorage !== "undefined") {
    localStorage.setItem("session_id", sid);
  }
}

export function apiUrl(path: string): string {
  if (SERVER_URL) return SERVER_URL + path;
  return path;
}

function fallbackApiUrl(path: string): string | null {
  if (SERVER_URL || !isVercelHost() || !path.startsWith("/api")) return null;
  const fallbackBaseUrl = (
    configuredApiUrl || DEFAULT_PRODUCTION_API_URL
  ).replace(/\/+$/, "");
  return `${fallbackBaseUrl}${path}`;
}

// ─── Property suspension (licensing) ───────────────────────────────────────
// A suspended property answers every portal request with 403 +
// code PROPERTY_SUSPENDED. apiFetch broadcasts that once so the app can show a
// clear suspended screen instead of a generic request error — including for a
// resident who was already signed in when the property was suspended.
export const PORTAL_SUSPENDED_EVENT = "portal:suspended";

export interface PortalSuspendedDetail {
  message: string;
  messageEn: string;
}

export function notifyPortalSuspended(detail: PortalSuspendedDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<PortalSuspendedDetail>(PORTAL_SUSPENDED_EVENT, {
      detail,
    }),
  );
}

/** True when a response is the licensing suspension refusal. */
async function isSuspensionResponse(
  res: Response,
): Promise<PortalSuspendedDetail | null> {
  if (res.status !== 403) return null;
  try {
    const text = await res.clone().text();
    const json = text ? JSON.parse(text) : null;
    if (json?.code !== "PROPERTY_SUSPENDED") return null;
    return {
      message: String(json.message ?? ""),
      messageEn: String(json.messageEn ?? ""),
    };
  } catch {
    return null;
  }
}

// ─── CSRF ────────────────────────────────────────────────────────────────────
// The web build authenticates with the session cookie, so state-changing calls
// must carry a token minted from that session. The native app uses the
// X-Session-Id header instead and is not subject to it.
const CSRF_HEADER = "X-CSRF-Token";
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
let csrfToken: string | null = null;
let csrfPending: Promise<string | null> | null = null;

export function setCsrfToken(token: string | null | undefined): void {
  csrfToken = token ? String(token) : null;
  csrfPending = null;
}

async function loadCsrfToken(): Promise<string | null> {
  try {
    const res = await fetch(apiUrl("/api/csrf"), {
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

function ensureCsrfToken(force = false): Promise<string | null> {
  if (force) setCsrfToken(null);
  if (csrfToken) return Promise.resolve(csrfToken);
  if (!csrfPending) {
    csrfPending = loadCsrfToken().finally(() => {
      csrfPending = null;
    });
  }
  return csrfPending;
}

async function isCsrfFailure(res: Response): Promise<boolean> {
  try {
    const body = (await res.clone().json()) as { code?: string };
    return body?.code === "CSRF_TOKEN_INVALID";
  } catch {
    return false;
  }
}

export async function apiFetch(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const url = apiUrl(path);
  const headers: Record<string, string> = {};

  const sid = await getSessionId();
  if (sid) headers["X-Session-Id"] = sid;

  const method = String(init?.method || "GET").toUpperCase();
  // Always attach it: the server ignores it where it is not required, and a
  // session that already exists must not make us skip it.
  const needsCsrf = !SERVER_URL && MUTATING.has(method);
  if (needsCsrf) {
    const token = await ensureCsrfToken();
    if (token) headers[CSRF_HEADER] = token;
  }

  const mergedHeaders: Record<string, string> = {
    ...headers,
    ...((init?.headers as Record<string, string>) || {}),
  };

  const requestInit = {
    ...init,
    headers: mergedHeaders,
    credentials: SERVER_URL ? "omit" : "include",
  } satisfies RequestInit;

  let res: Response;
  try {
    res = await fetch(url, requestInit);
  } catch (error) {
    const fallbackUrl = fallbackApiUrl(path);
    if (!fallbackUrl) throw error;
    res = await fetch(fallbackUrl, {
      ...requestInit,
      credentials: "omit",
    });
  }

  if ((res.status === 404 || res.status === 405) && !SERVER_URL) {
    const fallbackUrl = fallbackApiUrl(path);
    if (fallbackUrl) {
      res = await fetch(fallbackUrl, {
        ...requestInit,
        credentials: "omit",
      });
    }
  }

  if (needsCsrf && res.status === 403 && (await isCsrfFailure(res))) {
    const fresh = await ensureCsrfToken(true);
    if (fresh) {
      const retry = await fetch(url, {
        ...requestInit,
        headers: { ...mergedHeaders, [CSRF_HEADER]: fresh },
      });
      const suspendedRetry = await isSuspensionResponse(retry);
      if (suspendedRetry) notifyPortalSuspended(suspendedRetry);
      return retry;
    }
  }

  const suspended = await isSuspensionResponse(res);
  if (suspended) notifyPortalSuspended(suspended);

  return res;
}

export async function saveSessionId(res: Response) {
  try {
    const clone = res.clone();
    const text = await clone.text();
    const json = JSON.parse(text);
    if (json.sessionId) {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem("session_id", json.sessionId);
      }
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("session_id", json.sessionId);
      }
      if (isNative) {
        await Preferences.set({ key: "session_id", value: json.sessionId });
      }
      setCachedSessionId(json.sessionId);
    }
  } catch {
    /* not all responses are JSON */
  }
}
