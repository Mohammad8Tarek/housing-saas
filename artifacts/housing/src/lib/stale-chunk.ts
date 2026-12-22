/**
 * lib/stale-chunk.ts
 *
 * After a deploy the browser can hold chunk names from the build it loaded
 * first. When a lazy page then asks for a chunk that no longer exists the
 * import fails and the route sits on the Suspense fallback forever.
 *
 * One reload picks up the new index.html and everything works again. A second
 * failure inside the window means the reload did not help, so instead of
 * reloading in a loop we say so on the page and offer a button.
 */

const RELOAD_KEY = "sunrise_last_chunk_reload";
const RELOAD_WINDOW_MS = 60_000;

export function isChunkLoadError(error: unknown): boolean {
  const err = error as { name?: string; message?: string } | null | undefined;
  const message = err?.message ?? "";
  return (
    err?.name === "ChunkLoadError" ||
    /loading dynamically imported module/i.test(message) ||
    /failed to fetch dynamically imported module/i.test(message) ||
    /disallowed MIME type/i.test(message)
  );
}

export type StaleChunkOutcome = "reloaded" | "already-reloaded";

/** Reload once; the second failure inside the window is reported, not retried. */
export function handleStaleChunk(
  storage: Pick<Storage, "getItem" | "setItem"> | null = safeSessionStorage(),
  reload: () => void = () => window.location.reload(),
  now: () => number = () => Date.now(),
): StaleChunkOutcome {
  const at = now();
  const last = Number(storage?.getItem(RELOAD_KEY) ?? 0);
  // No stamp means this session never tried: reload.
  if (!last || at - last > RELOAD_WINDOW_MS) {
    try {
      storage?.setItem(RELOAD_KEY, String(at));
    } catch {
      /* private mode: the reload below still helps */
    }
    reload();
    return "reloaded";
  }
  return "already-reloaded";
}

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * What the person sees when the reload did not fix it: a plain page, in their
 * language, with one button. Written without React because the app itself is
 * what failed to load.
 */
export function showStaleChunkNotice(
  ar: boolean,
  reload: () => void = () => window.location.reload(),
): void {
  const root = document.getElementById("root");
  if (!root) return;
  const wrap = document.createElement("div");
  wrap.setAttribute("dir", ar ? "rtl" : "ltr");
  wrap.style.cssText =
    "min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a";

  const card = document.createElement("div");
  card.style.cssText =
    "max-width:420px;width:100%;text-align:center;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px";

  const title = document.createElement("h1");
  title.style.cssText = "font-size:18px;font-weight:700;margin:0 0 8px";
  title.textContent = ar ? "تحديث جديد للمنصة" : "The app has been updated";

  const body = document.createElement("p");
  body.style.cssText = "font-size:14px;color:#475569;margin:0 0 20px";
  body.textContent = ar
    ? "الصفحة التي فتحتها من نسخة قديمة. أعد التحميل مرة أخرى للوصول إلى النسخة الحالية."
    : "This page was opened from an older version. Reload once more to reach the current one.";

  const button = document.createElement("button");
  button.type = "button";
  button.style.cssText =
    "border:0;border-radius:10px;background:#0f172a;color:#fff;padding:10px 18px;font-size:14px;cursor:pointer";
  button.textContent = ar ? "إعادة التحميل" : "Reload";
  button.addEventListener("click", reload);

  card.append(title, body, button);
  wrap.append(card);
  root.replaceChildren(wrap);
}
