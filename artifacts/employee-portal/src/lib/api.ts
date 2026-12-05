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

export async function apiFetch(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const url = apiUrl(path);
  const headers: Record<string, string> = {};

  const sid = await getSessionId();
  if (sid) headers["X-Session-Id"] = sid;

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
