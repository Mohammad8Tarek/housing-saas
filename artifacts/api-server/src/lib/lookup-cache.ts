import { invalidate } from "./ttl-cache.js";

/**
 * Drop every cached lookup list.
 *
 * GET /api/lookup-values answers from a five-minute in-process cache, so any
 * write to lookup values has to drop it or the next reader is served the list
 * from before the write. Keys are `lookup:<propertyId>:<category>`; dropping the
 * whole `lookup:` prefix costs one query per property on the next read and
 * cannot miss a key a caller forgot about.
 */
export function invalidateLookupCache(): number {
  return invalidate("lookup:");
}
