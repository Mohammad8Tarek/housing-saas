/**
 * Comparing a status the way the database stores it.
 *
 * Some tables keep their status in upper case (profiles and assignments are
 * ACTIVE, reservations UPCOMING, hostings PENDING) and others in lower case
 * (properties and inventory are active). A comparison written in the wrong case
 * does not throw: it is simply false, so a list comes back empty and a screen
 * looks fine. That is how the ticket assignee list and the residents room link
 * both went missing.
 *
 * Anything that compares a status coming from the API goes through here, so the
 * case stops mattering at the call site.
 */
export function sameStatus(
  value: unknown,
  expected: string | readonly string[],
): boolean {
  const actual = String(value ?? "")
    .trim()
    .toUpperCase();
  if (!actual) return false;
  if (typeof expected === "string") return actual === expected.toUpperCase();
  return expected.some((one) => actual === one.toUpperCase());
}
