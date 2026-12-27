/**
 * The values `chk_profiles_employment_type` accepts. A row with any other
 * value is refused by the database, and takes the whole import down with it.
 */
const STORED = new Set([
  "INTERNAL",
  "THIRD_PARTY",
  "CONTRACTOR",
  "GUEST",
  "TEMPORARY",
]);

/**
 * What a person, a file or the HR feed calls the employment type, as the value
 * we store. The screens know two kinds, internal and third party, so
 * "EXTERNAL", "خارجي" or "مقاول" is a third party. Anything unknown is
 * internal, as an empty cell always was.
 */
export function employmentTypeFrom(value: unknown): string {
  const text = String(value ?? "")
    .trim()
    .toUpperCase();
  if (STORED.has(text)) return text;
  return /EXT|THIRD|خارج|طرف|ثالث|مقاول|شركة/.test(text)
    ? "THIRD_PARTY"
    : "INTERNAL";
}
