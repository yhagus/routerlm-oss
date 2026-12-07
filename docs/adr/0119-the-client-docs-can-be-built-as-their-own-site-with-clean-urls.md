---
status: accepted
areas: [web]
---
# The client docs can be built as their own site, with clean URLs

The client docs are pages of the dashboard app at `/docs/**` and `/id/docs/**`. Our deployment wants them on their own host, `docs.example.com/errors` rather than `dashboard.example.com/docs/errors`, so the public docs and the operator console are separate sites. Self-hosters should keep the docs inside the dashboard with nothing to set.

We decided that the same Nuxt app builds either target, chosen at build time: `ROUTERLM_WEB_TARGET=docs` keeps only the docs pages and re-paths them through the `pages:extend` hook, `/docs/<page>` to `/<page>` and `/id/docs/<page>` to `/id/<page>`. Unset, it builds the dashboard as before. The content collections and the markdown keep their `/docs` paths, so `tests/docs/` and links written in the markdown stay as they are; one pair of helpers in `useDocsLocale.ts` maps route paths to content paths and back, and every docs link, query and rendered markdown link goes through it. In the docs build the account link points to `NUXT_PUBLIC_DASHBOARD_URL`, because the docs host has no `/api` to read the session from.

The dashboard hands its docs off when `NUXT_PUBLIC_DOCS_URL` is set: it navigates any docs route to the matching clean URL, and our release workflow also writes a `_redirects` file so `/docs/**` answers with a 301 before the app loads. The docs site deploys as a second static-assets Worker (`web/wrangler.docs.jsonc`, ADR 0118) on `vars.CLOUDFLARE_DOCS_ROUTE`, before the dashboard, so a redirect never points at a site that is not there yet.

## Considered Options

- Keeping the `/docs` prefix on the docs host. Rejected: `docs.example.com/docs/errors` repeats itself, and the clean URLs cost only the path mapping.
- A separate docs app. Rejected: the docs share the dashboard's design, components and content pipeline, and two apps would drift.
- Rewriting the markdown links to clean paths. Rejected: the dashboard build still serves them under `/docs`, and the docs tests read the markdown.

## Consequences

- The docs site is client-rendered like the dashboard (`ssr: false`), so crawlers that run no JavaScript see an empty page. Prerendering it is a separate decision.
- `NUXT_PUBLIC_*` values are build-time settings for both targets: the docs build needs `NUXT_PUBLIC_GATEWAY_URL` and `NUXT_PUBLIC_DASHBOARD_URL`, the dashboard build `NUXT_PUBLIC_DOCS_URL`.
