# Deploying RouterLM

Every release attaches the files in this folder, pinned to its version. Pick a way to run the backend, then decide where the dashboard is served from.

| Option | Use it when | Files |
| --- | --- | --- |
| **Docker Compose** | One machine. The simplest setup. | `compose.yaml`, `env.example` |
| **Docker Swarm** | Inference spread over several machines, upgrades without downtime. | `stack.yaml`, `Caddyfile`, `swarm-deploy.sh`, `env.example` |
| **Dashboard on Cloudflare** (add-on) | You want the dashboard on a CDN instead of in a container on your server. Works with either option above. | `web/wrangler.jsonc` |

Compose and Swarm are set up in the main README: [Quick start](../README.md#quick-start) and [Docker Swarm](../README.md#docker-swarm-several-machines). Settings for both live in [`.env.example`](.env.example).

## Dashboard on Cloudflare

The dashboard is a client-rendered app, so its build is only static files. Cloudflare can serve them from a [Worker with static assets](https://developers.cloudflare.com/workers/static-assets/), and your server then runs only the gateway, the backend and the data stores. See [ADR 0118](../docs/adr/0118-the-edge-proxy-sends-dashboard-api-calls-to-admin-so-the-static-files-can-live-anywhere.md).

```
browser ── dashboard.example.com/*      ──► Cloudflare Worker (static files, SPA fallback)
        └─ dashboard.example.com/api/*  ──► your server: Caddy ──► admin
```

The browser still calls `/api` on the dashboard's own host, so the session cookie stays first-party and no CORS is needed. The Worker runs no code: requests for static files are free and unlimited on every Cloudflare plan, and `/api` calls go to your server without touching the Worker.

### Before you start

- The domain is on Cloudflare, and the dashboard hostname has a **proxied** DNS record (orange cloud) pointing at your server.
- The server runs release **7.1.0 or later**, whose Caddyfile sends the dashboard's `/api/*` straight to admin.
- [Bun](https://bun.sh) and a checkout of the repository at the release tag your server runs. The dashboard and the backend must be the same version.

### Set it up

**1. Send `/api` to your server.** In the Cloudflare dashboard, open the zone, then **Workers Routes**, and add the route `dashboard.example.com/api/*` with the Worker set to **None**. On its own this changes nothing: those requests already go to your server.

**2. Build and deploy the dashboard:**

```bash
git checkout v7.1.0   # the version your server runs
cd web
bun install
NUXT_PUBLIC_GATEWAY_URL=https://api.example.com bun run generate
bunx wrangler login
bunx wrangler deploy --route 'dashboard.example.com/*'
```

`NUXT_PUBLIC_*` values are read when the files are built, not at runtime, so set them on the build command. From here on, Cloudflare serves the dashboard pages.

**3. Drop the web container.** Set `WEB_REPLICAS=0` in the server's `.env`, then run `docker compose up -d` (Compose) or `sh swarm-deploy.sh` (Swarm).

To roll back, delete the `dashboard.example.com/*` route and set `WEB_REPLICAS=1` again.

### Deploy it on every release

`.github/workflows/release.yml` has a `dashboard` job that builds and deploys the Worker for each final release tag. It runs after the Swarm rollout job, when that job runs. Turn it on in your fork's settings:

| Where | Name | Value |
| --- | --- | --- |
| Repository variable | `CLOUDFLARE_DEPLOY_ENABLED` | `true` |
| Repository variable | `CLOUDFLARE_DASHBOARD_ROUTE` | `dashboard.example.com/*` |
| Repository variable | `NUXT_PUBLIC_GATEWAY_URL` | `https://api.example.com` |
| `production` environment secret | `CLOUDFLARE_API_TOKEN` | A token from the **Edit Cloudflare Workers** template, limited to your zone and account |
| `production` environment secret | `CLOUDFLARE_ACCOUNT_ID` | Your Cloudflare account ID |

The job deploys the frontend as soon as the release is published. Deploy the backend for the same release soon after, so the new dashboard does not call an API the server does not have yet.
