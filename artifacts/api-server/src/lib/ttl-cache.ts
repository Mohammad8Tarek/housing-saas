/**
 * Tiny in-process TTL cache for reference data that rarely changes.
 *
 * Only for read-mostly lookups (nationality lists, job titles, role
 * templates). Anything that a user can edit must invalidate its prefix on
 * write — see invalidate() — so a change shows up on the next request instead
 * of waiting for the TTL.
 */

type Entry = { value: unknown; expiresAt: number };

const store = new Map<string, Entry>();
const inFlight = new Map<string, Promise<unknown>>();

export const DEFAULT_TTL_MS = 5 * 60 * 1000;

export function get<T>(key: string): T | undefined {
  const hit = store.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    store.delete(key);
    return undefined;
  }
  return hit.value as T;
}

export function set(key: string, value: unknown, ttlMs = DEFAULT_TTL_MS): void {
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

/** Drop every key that starts with the given prefix. */
export function invalidate(prefix: string): number {
  let removed = 0;
  for (const key of [...store.keys()]) {
    if (key.startsWith(prefix)) {
      store.delete(key);
      removed++;
    }
  }
  return removed;
}

/**
 * Read through the cache. Concurrent callers for the same key share one load
 * instead of each hitting the database.
 */
export async function wrap<T>(
  key: string,
  load: () => Promise<T>,
  ttlMs = DEFAULT_TTL_MS,
): Promise<T> {
  const hit = get<T>(key);
  if (hit !== undefined) return hit;

  const running = inFlight.get(key);
  if (running) return running as Promise<T>;

  const promise = load()
    .then((value) => {
      set(key, value, ttlMs);
      return value;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

export function stats(): { keys: number; inFlight: number } {
  return { keys: store.size, inFlight: inFlight.size };
}

export function clearAll(): void {
  store.clear();
  inFlight.clear();
}
