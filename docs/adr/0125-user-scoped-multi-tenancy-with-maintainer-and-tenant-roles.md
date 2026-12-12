---
status: accepted
areas: [backend, db, web]
---
# User-scoped multi-tenancy with Maintainer and Tenant roles

RouterLM originally treated every dashboard User as an equal operator of a single shared gateway. To turn the gateway into a multi-tenant platform where each User manages their own isolated routing, credentials, API Keys, Integrations and records while still sharing a common Catalog, we introduce two User roles (`maintainer` and `tenant`) and scope workspace resources directly to `userId` (1 User = 1 Tenant).

- **Roles**: The first User created during initial setup/seed is a `maintainer`; subsequent Users created by a Maintainer default to `tenant` (no public self-registration).
- **Global vs Tenant-scoped**: Global Catalog `providers` (`userId = null`), global `upstream_models` (`userId = null`), `pricing_windows`, and system `settings` remain global and Maintainer-managed (read-only for Tenants; global disable flags apply across all Tenants). `provider_accounts`, `models`, `model_groups`, `routes`, `api_keys`, `integrations`, `sessions`, and runtime state (`affinities`, `waiting_requests`, `response_cache`) are strictly scoped per `userId`.
- **Hybrid custom Providers and Upstream Models**: `providers` and `upstream_models` carry a nullable `userId` so Tenants can add their own custom Providers (whose `slug` cannot collide with global Providers and is unique per `(userId, slug)`) and custom Upstream Models (unique per `(providerId, upstreamModelId, userId)`) without affecting other Users.
- **Maintainer workspace & inspection**: A Maintainer keeps their own isolated workspace on the main dashboard and can inspect or manage any Tenant's workspace from `/users/:id/...` without overwriting their own login session.
- **User deletion & backfill**: Deleting a Tenant cascades active workspace resources while preserving `usage_logs`, `attempts` and `error_captures` as historical records; existing single-tenant data is backfilled to the earliest Maintainer on migration.

## Considered options

- **Separate `tenants` / `workspaces` table with team memberships**: Supports multiple Users sharing one Tenant, but adds membership/role/switching complexity across every query, API route, and UI screen when the product model is one isolated workspace per User.
- **Global-only Providers with no custom Tenant extensions**: Simpler uniqueness constraints, but prevents Tenants from adding private endpoints or custom Upstream Models on top of shared Catalog Providers.
- **Session-swapping impersonation for Maintainers**: Swapping the active session cookie when inspecting a Tenant is harder to exit cleanly and risks accidental actions under the wrong identity compared to explicit `/users/:id/...` scoped routes.

## Consequences

- `models.name` and `model_groups.slug` uniqueness changes from global to per-user (`(userId, name)` and `(userId, slug)`).
- Inference, snapshot loading, and the Rust `chat-engine` must isolate routing, `Direct Upstream Access`, `Response Cache`, and `Affinity` strictly by the API Key's `userId`.
- Sidebar navigation hides `Users`, `Settings`, `Model Releases`, and `Pricing Windows` from `Tenant` users.
