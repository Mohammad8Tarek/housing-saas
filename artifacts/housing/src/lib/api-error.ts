import { toast } from "sonner";

/**
 * The server's own words for a failed request.
 *
 * The API answers a refusal with `messageAr` / `message` / `error` and the
 * client turns that into the error's message, so the reason is already there -
 * it just has to reach the screen. An answer with no message keeps the HTTP
 * line, which is still better than nothing, and only then does the fallback
 * speak.
 */
export function apiErrorMessage(error: unknown): string {
  const err = error as any;
  const data = err?.data;
  const candidates = [
    data?.messageAr,
    data?.message,
    data?.errorAr,
    data?.reasonAr,
    data?.error,
    data?.messageEn,
    err?.message,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim())
      return candidate.trim();
  }
  return "";
}

/**
 * Show a failed write, and always show something. A button that produces no
 * visible outcome reads as a dead button, so the fallback is a sentence rather
 * than silence, and the toast stays long enough to read.
 */
export function showApiError(error: unknown, fallback?: string): string {
  const text = apiErrorMessage(error) || fallback || "تعذّر تنفيذ الطلب";
  toast.error(text, { duration: 9000 });
  return text;
}
