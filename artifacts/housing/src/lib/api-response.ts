/**
 * Every write in the app has to look at the response.
 *
 * The API answers a refused write with a JSON body such as
 * `{ "error": "Permission denied: activities.create" }` and a 4xx status. A
 * mutation that ignores the status reads that as success: the dialog closes,
 * the success toast fires, and nothing was saved. That is worse than a visible
 * error, because the person walks away believing the work is done.
 *
 * `ensureOk` turns any non-2xx answer into a thrown error carrying the server's
 * own message, so the mutation's `onError` runs and the screen says what the
 * server said. Pass a fallback for the rare answer with no message in it.
 */
export async function ensureOk(
  res: Response,
  fallback: string,
): Promise<Response> {
  if (res.ok) return res;

  let message = "";
  try {
    const body = (await res.clone().json()) as Record<string, unknown>;
    const candidate = body["message"] ?? body["error"] ?? body["errorEn"];
    if (typeof candidate === "string") message = candidate;
  } catch {
    // Not JSON (an HTML error page from a proxy, an empty 502): fall back.
  }

  throw new Error(message || `${fallback} (${res.status})`);
}

/** The message from a thrown mutation error, with a caller-supplied fallback. */
export function errorMessage(err: unknown, fallback: string): string {
  const message = (err as { message?: unknown } | null)?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
}
