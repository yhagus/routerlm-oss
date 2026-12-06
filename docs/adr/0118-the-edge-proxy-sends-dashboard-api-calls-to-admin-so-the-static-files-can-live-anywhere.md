---
status: accepted
areas: [web, app]
---
# The edge proxy sends dashboard /api calls to admin, so the dashboard's static files can live anywhere

The dashboard is client-rendered (ADR 0089), so its build is nothing but static files, yet every deployment ran the `web` image only to serve them and to forward `/api/**`. Our own deployment wants those files on a CDN with no container to run, and the forwarder was the only reason the files needed a server.

We decided that Caddy's dashboard site sends `/api/*` straight to `admin:3000` and everything else to `web:3000`, in `deploy/Caddyfile` and its copies in `deploy/compose.yaml` and `docker-compose.yml`. The browser still calls `/api` on the dashboard's own host, so the session cookie stays first-party and no CORS is needed. Caddy matches the cleaned path, so `/api/../v1` and its encoded forms fall to the `web` branch and never reach `admin`, which keeps ADR 0089's guarantee.

Self-hosters keep the `web` image, which now only serves the files. Our deployment sets `WEB_REPLICAS=0` in the Swarm `.env` to drop it: the release workflow builds the files with `nuxt generate` and deploys `web/wrangler.jsonc`, an assets-only Cloudflare Worker with the SPA fallback, on the route `vars.CLOUDFLARE_DASHBOARD_ROUTE` (for example `dashboard.example.com/*`). A more specific route, `dashboard.example.com/api/*` with no Worker, is set once in the Cloudflare dashboard; it sends API calls through to the origin, so they never run the Worker and keep the origin's rate limits. `NUXT_PUBLIC_*` values are read at build time, so the workflow passes `vars.NUXT_PUBLIC_GATEWAY_URL` to the build.

## Considered Options

- A Worker script that forwards `/api/*` to an origin hostname. Rejected: every API call becomes a Worker invocation, and the forwarding logic would live in a second place.
- Exposing `admin` on its own hostname and calling it cross-origin. Rejected: the session cookie would become cross-site and every request would need CORS.

## Consequences

- `web/server/api/[...path].ts` no longer runs behind Caddy; it still serves `bun run dev` run in `web/` outside compose.
- The Worker deploy is gated by `vars.CLOUDFLARE_DEPLOY_ENABLED` and needs the `production` environment's `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets.
