import { randomBytes } from "node:crypto";
import { logger } from "./logger.js";

/**
 * Secrets that must never fall back to a literal.
 *
 * A missing SESSION_SECRET used to mean the app ran on the constant
 * "sunrise-dev-secret": every session cookie and every signature made with it
 * could be forged by anyone who read the source. Missing secrets are now
 * replaced by a random value generated once per process, so the app keeps
 * working but nothing is guessable. The cost is stated in the log: sessions
 * and tokens issued before a restart stop working.
 */

const cache = new Map<string, string>();

export interface ResolveSecretOptions {
  env?: NodeJS.ProcessEnv;
  /** Test hook: skip the log line. */
  quiet?: boolean;
}

export function resolveSecret(
  name: string,
  opts: ResolveSecretOptions = {},
): string {
  const env = opts.env ?? process.env;
  // A configured value is read live (no cache) so a rotation takes effect
  // without a code change; only the generated fallback is held for the process.
  const configured = String(env[name] ?? "").trim();
  if (configured) return configured;

  const cached = cache.get(name);
  if (cached) return cached;

  const generated = randomBytes(48).toString("base64url");
  cache.set(name, generated);

  if (!opts.quiet) {
    const production =
      String(env["NODE_ENV"] ?? "").toLowerCase() === "production";
    const message =
      `${name} is not set. Generated a random secret for this process. ` +
      `Anything signed with it (sessions, tokens, passes) stops working when ` +
      `this process restarts. Set ${name} in the environment to keep it stable.`;
    if (production) logger.error({ secret: name }, message);
    else logger.warn({ secret: name }, message);
  }
  return generated;
}

/** Session cookie secret. */
export const getSessionSecret = (opts?: ResolveSecretOptions): string =>
  resolveSecret("SESSION_SECRET", opts);

/** Secret behind the CSRF tokens (derived from the session secret). */
export const getCsrfSecret = (opts?: ResolveSecretOptions): string =>
  resolveSecret("SESSION_SECRET", opts);

/** WebSocket auth tokens. */
export const getWsTokenSecret = (opts?: ResolveSecretOptions): string =>
  resolveSecret("WS_TOKEN_SECRET", opts);

/** Gate pass QR signatures. */
export const getGateSecret = (opts?: ResolveSecretOptions): string =>
  resolveSecret("GATE_SECRET", opts);

/**
 * Generate every secret the app needs at boot, so the loud warning appears in
 * the startup log rather than on the first request that happens to need one.
 */
export function resolveBootSecrets(): void {
  getSessionSecret();
  getWsTokenSecret();
  getGateSecret();
}

/** Test hook: forget cached values so a test can start from a clean process. */
export function resetSecretCacheForTests(): void {
  cache.clear();
}
