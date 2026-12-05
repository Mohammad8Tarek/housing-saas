/**
 * Browser origins allowed to call the API with credentials. The list comes from
 * the environment only: FRONTEND_ORIGINS (preferred) and ALLOWED_ORIGINS (older
 * name), comma-separated, exact origins such as https://app.example.com.
 * There is no wildcard for hosting domains such as *.vercel.app, because any
 * site on that domain could then act as a logged-in user.
 */
export function parseAllowedOrigins(env: NodeJS.ProcessEnv): string[] {
  const raw = [env["FRONTEND_ORIGINS"], env["ALLOWED_ORIGINS"]]
    .filter(Boolean)
    .join(",");
  const out = new Set<string>();
  for (const part of raw.split(",")) {
    const v = part.trim().replace(/\/+$/, "");
    if (v) out.add(v);
  }
  return [...out];
}

export function isOriginAllowed(
  origin: string | undefined,
  allowList: string[],
  env: NodeJS.ProcessEnv,
): boolean {
  // Same-origin and non-browser clients send no Origin header.
  if (!origin) return true;
  if (allowList.includes(origin.replace(/\/+$/, ""))) return true;
  if (env["NODE_ENV"] !== "production") {
    try {
      const { hostname } = new URL(origin);
      if (hostname === "localhost" || hostname === "127.0.0.1") return true;
    } catch {
      return false;
    }
  }
  return false;
}
