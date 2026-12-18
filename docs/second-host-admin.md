# Hosting the admin somewhere other than Vercel

Why this exists: the Vercel project `bedops-admin` has been refusing production
builds for `main` since 23:29 on 17 Dec ("Deployment rate limited — retry in 24
hours"), and it was still refusing more than 24 hours later. Everything merged
is safe in git; the only thing missing is a live frontend. This note is what a
second host needs, prepared but not switched on.

## What the admin actually is

- A Vite single-page app in `artifacts/housing`, built to `dist/public`.
- It talks to the API over **relative** paths (`/api/...`). `VITE_API_URL` is
  deliberately left unset, so the browser calls whatever origin served the page
  and the host has to proxy `/api` to the API.
- A `vercel.json` does exactly that: `/api/:path*` → the Railway API, `/ws` →
  the same host, everything else → `/index.html`. The one that matters is
  `artifacts/housing/vercel.json`, which proxies to
  `https://housing-saas-production.up.railway.app` (the live API, see below).
- The session cookie is `sunrise.sid`, httpOnly, `sameSite=lax`, secure in
  production, and has **no Domain attribute** — a host-only cookie for whatever
  host served the response. Nothing is pinned to `.vercel.app`.
- WebSocket: `docs/DEPLOYMENT.md` records that Vercel rewrites do not proxy
  upgrades, so both apps set `VITE_WS_URL=wss://<api-domain>` and connect to the
  API directly with a short-lived ws-token (not the cookie). That works from any
  host.

## The API domain: use `housing-saas-production.up.railway.app`

Checked on 19 Dec at 00:19 EET. Two hostnames that appear in this repo are dead
at Railway's edge: `sunrise-api-production-386a84ca.up.railway.app` and
`sunrise-api-production-b3f9.up.railway.app` both answer
`{"status":"error","code":404,"message":"Application not found"}` with
`server: railway-hikari` — Railway's edge, not the app. The live one is
`https://housing-saas-production.up.railway.app`: `/api/healthz` returns
`{"status":"ok","build":"e569059"}` and `/api/portal-auth/ping` returns
`pong_deployed`.

That hostname is what the deployed admin already uses (`artifacts/housing/vercel.json`),
so it is the one to proxy to. The stale names are still in the repo root
`vercel.json`, `docs/DEPLOYMENT.md`, `scripts/deploy/wait-deploy.js` and the
WebSocket fallback in `artifacts/housing/src/lib/api-origin.ts`; a separate
change points them at the live host.

## What a second host needs

1. **Build**: repository root `artifacts/housing`, install with
   `pnpm install --frozen-lockfile`, build with
   `cd artifacts/housing && npx vite build --config vite.config.ts`,
   publish directory `artifacts/housing/dist/public`.
2. **Proxy** `/api/*` → `https://housing-saas-production.up.railway.app/api/*`
   (same-origin, so the cookie keeps working and no CORS preflight is needed).
3. **SPA fallback**: every other path → `/index.html`.
4. **Environment**: `VITE_WS_URL=wss://housing-saas-production.up.railway.app`
   (same value the Vercel project uses). No `VITE_API_URL`. `VITE_SENTRY_DSN` is
   optional.
5. **API side**: add the new origin to `FRONTEND_ORIGINS` on the Railway API
   service, comma-separated, exact origin (`https://admin.example.com`). The
   allow-list has no wildcards by design (`lib/cors-origins.ts`), and a
   same-origin POST still carries an `Origin` header, so without this the API
   refuses browser calls from the new host.

No code change is required for a host that can proxy `/api`. The only
Vercel-specific line in the frontend is the WebSocket fallback in
`src/lib/api-origin.ts`, which uses the Railway URL when the hostname ends in
`.vercel.app` and `window.location.origin` otherwise — with `VITE_WS_URL` set,
neither branch is used.

## Host options, cheapest first

| Option                                                                 | Build/proxy support                                                      | What it costs us                                                                                                                                  |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cloudflare Pages** + a `functions/api/[[path]].ts` or a Worker proxy | Static build plus a function that forwards `/api/*`                      | Free tier; needs a small proxy function (Vercel's rewrite has no direct equivalent in `_redirects` for external hosts with cookies)               |
| **Netlify** with `[[redirects]]` proxy rules                           | `netlify.toml` can proxy `/api/*` to an external URL with `status = 200` | Free tier; simplest config, no functions                                                                                                          |
| **Railway/Render container** from the existing `Dockerfile.frontend`   | nginx serves the build and proxies `/api` and `/ws`                      | One small edit: `docker/nginx.conf` proxies to `http://backend:4000`, which only resolves inside docker-compose; it would need the public API URL |
| **Cloudflare Tunnel / own VPS**                                        | nginx, same as the container                                             | More moving parts than the project needs right now                                                                                                |

Recommendation if the Vercel limit is not lifted: **Netlify**, because the
proxy is three lines of config and the SPA fallback is built in. Second choice:
Cloudflare Pages with a Worker proxy if the domain already lives in Cloudflare.

## What is needed from him to switch it on

1. Pick the host and give me a domain or subdomain to serve the admin on
   (e.g. `admin.raaqeb.com`), plus access to that host's project — or say "use
   Netlify" and hand over the account connection.
2. Add the same origin to `FRONTEND_ORIGINS` on the Railway API service
   (comma-separated, alongside the existing entries). I can prepare the value;
   the change is in his Railway account.
3. Decide whether the Vercel projects stay as a preview environment or are
   retired once the new host is live. Nothing needs deleting to switch over.
4. If a custom domain is used, its DNS record points at the new host; the
   `.vercel.app` URLs keep working independently.

Nothing here touches his Vercel account, DNS, or the API's configuration until
he says so.
