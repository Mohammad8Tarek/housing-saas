/**
 * The client's half of identifier duplicate detection.
 *
 * The server never sends a national ID or a phone number back in bulk: it sends
 * SHA-256 of each, and the screen hashes the value it is about to save and looks
 * for a match. Equality still works; reading the numbers back does not.
 *
 * The value is trimmed exactly as the server trims it, so the two hashes meet.
 */
export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
