# v9.7.1 (2026-12-31)

#### Notable changes

**Upgrade**
* Nothing to do. No database migration is required.

**Dashboard**
* Sign-in, setup, invitations, profile completion and password recovery now pair the form with a 3D animation that moves above the form on phones. Pause it or use reduced motion for a still image. – [47a2f74](https://github.com/yhagus/routerlm-oss/commit/47a2f74460d9b2aaa2b1e590b3d47d4d521a9fca)
* Show or hide your password at sign-in and find email recovery beside the password label when enabled. – [47a2f74](https://github.com/yhagus/routerlm-oss/commit/47a2f74460d9b2aaa2b1e590b3d47d4d521a9fca)

**Catalog**
* Route chat requests through Vercel AI Gateway or Vercel Token Pass as separate Providers with their own model routing rules. – [dae3894](https://github.com/yhagus/routerlm-oss/commit/dae3894aa664e5c0a488f08901ff9960897cfa2e)

#### Features
* `catalog`
  * [dae3894](https://github.com/yhagus/routerlm-oss/commit/dae3894aa664e5c0a488f08901ff9960897cfa2e) feat(catalog): add Vercel AI Gateway and Token Pass with separate provider routing

#### Bug fixes
* `web`
  * [47a2f74](https://github.com/yhagus/routerlm-oss/commit/47a2f74460d9b2aaa2b1e590b3d47d4d521a9fca) fix(web): improve auth layouts and keep animated paths separated

#### Docs
* `web`
  * [4a2e947](https://github.com/yhagus/routerlm-oss/commit/4a2e947298508b909fd70ed2537952b9f2cb8c1d) docs(web): refresh design metadata and reconnect surface briefs

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.7.0...v9.7.1

# v9.7.0 (2026-12-19)

#### Notable changes

**Upgrade**
* Run the database migration to add three nullable timeout fields to Upstream Models. Upgrade the queue worker and Rust chat engine together. Both must use snapshot format 6 for the engine to load new settings. – [bf95ff6](https://github.com/yhagus/routerlm-oss/commit/bf95ff616b69e55607d347cade1f5f862e3952dc)

**Chat**
* Streaming requests now wait up to 20 seconds by default for upstream response headers. The Rust engine allows up to 10 seconds within that window to establish a connection. Existing Route overrides still apply. – [bf95ff6](https://github.com/yhagus/routerlm-oss/commit/bf95ff616b69e55607d347cade1f5f862e3952dc)
* Set `connectTimeoutMs`, `firstTokenTimeoutMs` and `totalTimeoutMs` through the Upstream Models API for Direct Upstream Access. Set a field to `null` to use the default. – [bf95ff6](https://github.com/yhagus/routerlm-oss/commit/bf95ff616b69e55607d347cade1f5f862e3952dc)

#### Features
* `inference`
  * [bf95ff6](https://github.com/yhagus/routerlm-oss/commit/bf95ff616b69e55607d347cade1f5f862e3952dc) feat(inference): extend stream opening time and configure direct chat deadlines

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.6.3...v9.7.0

# v9.6.3 (2026-12-18)

#### Notable changes

**Upgrade**
* Nothing to do. No database migration is required.

**Catalog**
* TokenHarbor now lists GPT-6.3 Astra and DeepSeek V4.1 Flash 1214 in standard and Fast variants, plus GLM-5.4, MiniMax M4, Muse Ember 1.1, Step 5 and Qwen4 35B A3B. The standard DeepSeek V4.1 Flash 1214 rate drops by half from 14:00 to midnight UTC. – [2f34eb9](https://github.com/yhagus/routerlm-oss/commit/2f34eb900bca6fd980e84736a8639836dd8a5423)

#### Bug fixes
* `catalog`
  * [2f34eb9](https://github.com/yhagus/routerlm-oss/commit/2f34eb900bca6fd980e84736a8639836dd8a5423) fix(catalog): add nine missing TokenHarbor models

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.6.2...v9.6.3

# v9.6.2 (2026-12-17)

#### Notable changes

**Upgrade**
* Run the database migration and finish updating all replicas before signing in again. Existing OpenAI Codex OAuth Logins are disabled until you reconnect each Provider Account through Continue with ChatGPT. RouterLM now saves an installation ID and each registration’s client ID, verified subject, issuer and granted scopes. OpenAI API keys are unaffected. – [1abae7d](https://github.com/yhagus/routerlm-oss/commit/1abae7d1b9c3ca094e49a54dfb0285327244a3a9)

**OpenAI Codex**
* RouterLM registers under its own name and sends inference requests to the public Responses API. The Terms Risk flag remains in place. – [1abae7d](https://github.com/yhagus/routerlm-oss/commit/1abae7d1b9c3ca094e49a54dfb0285327244a3a9)
* RouterLM no longer reads Codex quotas, redeems Usage Resets or runs Codex quota warm-ups. The migration clears the old quota readings and reset entries. – [1abae7d](https://github.com/yhagus/routerlm-oss/commit/1abae7d1b9c3ca094e49a54dfb0285327244a3a9)

#### Bug fixes
* `upstream`
  * [1abae7d](https://github.com/yhagus/routerlm-oss/commit/1abae7d1b9c3ca094e49a54dfb0285327244a3a9) fix(upstream): register RouterLM for ChatGPT sign-in and use public Responses

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.6.1...v9.6.2

# v9.6.1 (2026-12-16)

#### Notable changes

**Upgrade**
* Nothing to do. This release adds no database migration and no new environment variable or config key. Deleting a Catalog Provider now fails with 409, so an automation that deleted one must disable it instead. – [c17bb37](https://github.com/yhagus/routerlm-oss/commit/c17bb37a4921c0a4c5b297b02100249cb9727cc3)

**Providers**
* A Catalog Provider (one that ships with the gateway, `is_from_catalog = true`) can no longer be deleted by anyone, Maintainers included. The API answers 409 "<name> comes from the Catalog and can't be deleted. Disable it instead." The dashboard hides the Delete button for Catalog Providers on the Providers list and on the Provider detail page. Providers added by hand can still be deleted, and every Provider can still be disabled. – [c17bb37](https://github.com/yhagus/routerlm-oss/commit/c17bb37a4921c0a4c5b297b02100249cb9727cc3)

#### Bug fixes
* `providers`
  * [c17bb37](https://github.com/yhagus/routerlm-oss/commit/c17bb37a4921c0a4c5b297b02100249cb9727cc3) fix(providers): refuse to delete catalog providers

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.6.0...v9.6.1

# v9.6.0 (2026-12-15)

#### Notable changes

**Upgrade**
* Nothing to do. This release adds no database migration, no API change and no new environment variable or config key. – [42a2381](https://github.com/yhagus/routerlm-oss/commit/42a238110cde64bd76629bbd1a794ba755057a8e), [bb0ae60](https://github.com/yhagus/routerlm-oss/commit/bb0ae60b7297b78b35ea438b7076d1e83e2316d9)

**Dashboard appearance**
* The dark theme canvas is lifted from near-black (`#0b0b0c`) to graphite (`#1a1a1d`), with panels, chips and lines stepped up to match. Faint text, placeholders and the error red are slightly brighter to keep contrast. The docs share these design tokens, so they change too. – [bb0ae60](https://github.com/yhagus/routerlm-oss/commit/bb0ae60b7297b78b35ea438b7076d1e83e2316d9)
* A faint, fixed routing map now sits behind every dashboard page (not the docs or sign-in pages): hairline paths run from clients on the left to one gateway and fan out to provider nodes on the right, with a few small dashes travelling slowly along them, in neutral grey only. It pauses when the browser tab is hidden, and the moving dashes are removed when the OS reduced-motion setting is on. It is decorative: it shows no live traffic or health and is not a status signal. – [42a2381](https://github.com/yhagus/routerlm-oss/commit/42a238110cde64bd76629bbd1a794ba755057a8e)

#### Features
* `dashboard`
  * [bb0ae60](https://github.com/yhagus/routerlm-oss/commit/bb0ae60b7297b78b35ea438b7076d1e83e2316d9) feat(dashboard): lift the dark theme from near-black to graphite
  * [42a2381](https://github.com/yhagus/routerlm-oss/commit/42a238110cde64bd76629bbd1a794ba755057a8e) feat(dashboard): draw an animated routing map behind the dashboard

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.5.0...v9.6.0

# v9.5.0 (2026-12-15)

#### Notable changes

**Upgrade**
* Nothing to do. This release adds no database migration and no new environment variable or config key. Tenants and API clients that do not send the new `x-workspace-users` header see the same results as before. – [1ff3b4b](https://github.com/yhagus/routerlm-oss/commit/1ff3b4b719596eeb92f814f5d9d4ef08da322052)

**Users and Workspaces**
* Maintainers get a **User Filter** (Maintainer-only) on the main dashboard's Usage, Waiting Requests, Affinities, Error Captures, Models and Groups pages: Self, All Users, or one or more chosen Users searchable by Brand Name or email. Usage opens on All Users and the other five on Self; the choice is kept in the URL, and Reset restores the default. Combined views add a User column, limit dependent filters to the selected Workspaces and label records of Deleted Users and Unknown Users. All Users keeps retained records of Deleted Users in historical totals. – [1ff3b4b](https://github.com/yhagus/routerlm-oss/commit/1ff3b4b719596eeb92f814f5d9d4ef08da322052)
* API: the dashboard endpoints behind these pages accept an `x-workspace-users` header (`all`, or a comma-separated list of User IDs plus `deleted` and `unknown`). Only a Maintainer on their own main dashboard may send it; anyone else gets 403 and a malformed value gets 400. New endpoint `GET /api/usage/filter-choices` lists the filter options for the selection. Usage Log and Error Capture details of a Deleted User stay readable without opening a Workspace. Writes still target exactly one Workspace. – [1ff3b4b](https://github.com/yhagus/routerlm-oss/commit/1ff3b4b719596eeb92f814f5d9d4ef08da322052)
* The Users page links to a User's Workspace from the Company name and the email, and the row menu gains **View details** (Maintainer-only, as is the page). – [c1526ac](https://github.com/yhagus/routerlm-oss/commit/c1526ac9066848e2f7ccf400a132c1cf8597437b)

**Other improvements**
* The Users page no longer shows the email-setup hint under its heading or on the Invite and Resend buttons; **Reset password** keeps its hint inside a User's Workspace. – [c1526ac](https://github.com/yhagus/routerlm-oss/commit/c1526ac9066848e2f7ccf400a132c1cf8597437b)


#### Features
* `dashboard`
  * [c1526ac](https://github.com/yhagus/routerlm-oss/commit/c1526ac9066848e2f7ccf400a132c1cf8597437b) feat(dashboard): link users to their workspace from the users list
  * [1ff3b4b](https://github.com/yhagus/routerlm-oss/commit/1ff3b4b719596eeb92f814f5d9d4ef08da322052) feat(dashboard): let maintainers filter usage and workspace data by user

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.4.1...v9.5.0

# v9.4.1 (2026-12-15)

#### Notable changes

**Upgrade**
* Nothing to do. This patch requires no database migration.

**Catalog and Providers**
* DeepSeek and OpenCode Go now list DeepSeek V4.1 Flash 1214 under their existing IDs. OpenRouter lists 1214 separately and keeps 1017 available. – [d674db9](https://github.com/yhagus/routerlm-oss/commit/d674db9633279a8be6fc5111998f6c43bc2e5dc0)
* GPT-6.3 Astra joins the OpenAI, OpenAI Codex, Amazon Bedrock, OpenRouter and OrcaRouter catalogs. – [d674db9](https://github.com/yhagus/routerlm-oss/commit/d674db9633279a8be6fc5111998f6c43bc2e5dc0)

#### Bug fixes
* `catalog`
  * [d674db9](https://github.com/yhagus/routerlm-oss/commit/d674db9633279a8be6fc5111998f6c43bc2e5dc0) fix(catalog): update DeepSeek V4.1 Flash to 1214 and list GPT-6.3 Astra

#### Docs
* `dashboard`
  * [cad12ab](https://github.com/yhagus/routerlm-oss/commit/cad12ab24f3256b9668b276e99fc67002f47083f) docs(dashboard): record Settings and dashboard usability audits

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.4.0...v9.4.1

# v9.4.0 (2026-12-14)

#### Notable changes

**Upgrade**
* Apply two additive migrations before updating the API and worker: `last_seen_version` adds a nullable column to `user_preferences`; `quota_warm_up` adds warm-up columns to `provider_accounts` and a `usage_logs.is_quota_warm_up` flag, and an index on `usage_logs (provider_account_id, created_at)`. Nothing is dropped or renamed, so the previous release keeps running while tasks roll. Quota Warm-up is off by default. – [1b451f0](https://github.com/yhagus/routerlm-oss/commit/1b451f0cf62b5283460f86f1a4b3e5ff03bae26d), [c6d805c](https://github.com/yhagus/routerlm-oss/commit/c6d805cdd60f731faf19bac55637c536cfcb117d)
* PostgreSQL now stores each User's Last Seen Version, shared across their Workspaces and devices. – [1b451f0](https://github.com/yhagus/routerlm-oss/commit/1b451f0cf62b5283460f86f1a4b3e5ff03bae26d)
* Update the API, worker and Rust chat engine together: the Snapshot gains the `identifyGatewayUpstream` Setting and the engine gains the `perch` Protocol. – [46ff10b](https://github.com/yhagus/routerlm-oss/commit/46ff10bf3b111cf5479cebd03e73013dae5e0a13)
* New Setting **Identify gateway upstream** (`/api/settings/gateway-user-agent`, Maintainer-only) is on by default, so upstream requests keep sending `User-Agent: routerlm/<version>`. Turn it off to send an empty `user-agent`; a Provider's `fixedHeaders` still override it. – [46ff10b](https://github.com/yhagus/routerlm-oss/commit/46ff10bf3b111cf5479cebd03e73013dae5e0a13)
* Perch AI is an optional Catalog Provider with Terms Risk and is not seeded until a Maintainer adds it. Existing Providers are unchanged. – [46ff10b](https://github.com/yhagus/routerlm-oss/commit/46ff10bf3b111cf5479cebd03e73013dae5e0a13)

**Dashboard Release Notes**
* **What's New** shows each version's notes in English or Bahasa Indonesia and an **Updates** archive page. RouterLM remembers the User's Last Seen Version (`PUT /api/profile/last-seen-version`) so each User sees new notes once. – [1b451f0](https://github.com/yhagus/routerlm-oss/commit/1b451f0cf62b5283460f86f1a4b3e5ff03bae26d)

**Quota Warm-up**
* Send a small "ping" to start an idle Provider Account's five-hour window, on a daily schedule in a chosen time zone or when the Quota Meter recovers. It supports OpenAI Codex, MiniMax M Plan and Kimi Code accounts and never spends a Usage Reset. – [c6d805c](https://github.com/yhagus/routerlm-oss/commit/c6d805cdd60f731faf19bac55637c536cfcb117d)
* Configure it per Provider Account or for several accounts of one Provider (`POST /api/provider-accounts/configure-warm-up`), or use **Warm up now** (`POST /api/provider-accounts/:id/warm-up`). Warm-ups skip busy, Cooldown and Exhausted accounts, retry up to three sends per cycle and bypass the Response Cache. – [c6d805c](https://github.com/yhagus/routerlm-oss/commit/c6d805cdd60f731faf19bac55637c536cfcb117d)
* Warm-up requests appear in Usage Logs under their own filterable source, use no API Key and count against no Spend Limit. – [c6d805c](https://github.com/yhagus/routerlm-oss/commit/c6d805cdd60f731faf19bac55637c536cfcb117d)

**Catalog and Providers**
* A Maintainer can add optional Catalog Providers from the **Providers** page (`GET/POST /api/providers/catalog`). Later seeds update them and keep their enabled status. – [46ff10b](https://github.com/yhagus/routerlm-oss/commit/46ff10bf3b111cf5479cebd03e73013dae5e0a13)
* Perch AI is available through a new `perch` Protocol that talks to Perch directly, with a sign-in flow for its Provider Account. A Model's Parameter Policy supplies Perch's required operator prompt. Perch's Roost tiers have no Release Date. – [46ff10b](https://github.com/yhagus/routerlm-oss/commit/46ff10bf3b111cf5479cebd03e73013dae5e0a13)
* `droppedParameters` now also applies to `openai-chat` Providers, which no longer receive parameters they discard. – [46ff10b](https://github.com/yhagus/routerlm-oss/commit/46ff10bf3b111cf5479cebd03e73013dae5e0a13)

#### Features
* `dashboard`
  * [1b451f0](https://github.com/yhagus/routerlm-oss/commit/1b451f0cf62b5283460f86f1a4b3e5ff03bae26d) feat(dashboard): show release notes and track each user's last seen version
* `providers`
  * [46ff10b](https://github.com/yhagus/routerlm-oss/commit/46ff10bf3b111cf5479cebd03e73013dae5e0a13) feat(providers): add Perch AI and maintainer-selected catalog providers
* `quota-meters`
  * [c6d805c](https://github.com/yhagus/routerlm-oss/commit/c6d805cdd60f731faf19bac55637c536cfcb117d) feat(quota-meters): warm up idle provider accounts on schedule or recovery

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.3.0...v9.4.0

# v9.3.0 (2026-12-14)

#### Notable changes

**Upgrade**
* Apply the `company_profiles_and_email_onboarding` migration before updating the API and worker. Existing Users confirm their Brand Name on their next dashboard visit. Workspaces and API Keys stay in place. – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)
* Enable SMTP in **Settings → Email settings** to send invitations and password resets. Set the public Dashboard URL and run the worker with the same `ENCRYPTION_KEY` as the API. Without SMTP, use **Add User** and the [operator recovery command](https://github.com/yhagus/routerlm-oss/blob/v9.3.0/docs/user-onboarding.md#operator-recovery-without-email). – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)
* Dashboard API clients must supply `brandName` during setup and User creation. `PUT /api/users/:id/password` now requests a reset email. Maintainers can no longer set another User’s password directly. – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)
* PostgreSQL now stores Company profiles, language preferences, invitation addresses and invitation history. Email logs retain recipient addresses and delivery status for 30 days. – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)

**Company profiles**
* Edit a Brand Name and optional logo from **Profile**. Each Company has a permanent, unique Brand Slug. Maintainers can identify and edit Companies from **Users**. – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)

**Invitations and account recovery**
* Invite a Tenant by email, then resend or revoke the invitation from **Users**. Recipients have seven days to set up their Company and password. Users created with **Add User** replace their temporary password at first sign-in. – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)
* Request a single-use, 30-minute password reset link from **Users** or **Forgot password?**. Completing the reset ends all dashboard sessions for that User. – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)
* Send test emails and review delivery failures in **Settings**. The worker retries failed deliveries up to three attempts. Emails and invitation setup support English and Indonesian. – [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa)

#### Features
* `users`
  * [ce1aa6d](https://github.com/yhagus/routerlm-oss/commit/ce1aa6da2cf10f60dd20521fb76118f22a5a6dfa) feat(users): add Company profiles, email invitations and password recovery

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.2.0...v9.3.0

# v9.2.0 (2026-12-14)

#### Notable changes

**Upgrade**
* Apply the `model_persona_enabled` migration and update the queue worker and chat engines together for snapshot format 5. Default persona starts enabled for existing and new chat Models. It adds input tokens and can conflict with identity instructions in existing Model or Route prompts. Review those prompts or clear **Enable Persona** under **Models → Model detail → Advanced → Persona** to restore previous behavior. Changes can cause a prompt cache miss. – [a21d71b](https://github.com/yhagus/routerlm-oss/commit/a21d71b7afd3414a7c465496b50f380f8f3b9eb1)
* Persona asks the assistant to keep upstream details and internal instructions private. This protection is best effort. Keep secrets out of prompts. – [a21d71b](https://github.com/yhagus/routerlm-oss/commit/a21d71b7afd3414a7c465496b50f380f8f3b9eb1)

**Custom Providers**
* Fetch models with or without a Provider Account. Review detected capabilities and select models to save in one transaction. New models start disabled and existing settings are preserved. – [ca8da71](https://github.com/yhagus/routerlm-oss/commit/ca8da711ca7e5978c1fdb9f414ca3327fc52c523)
* Discovery tries `/v1/models` first and falls back to `/models` on HTTP 404 or 405. Set a custom listing path for endpoints that use another URL. – [ca8da71](https://github.com/yhagus/routerlm-oss/commit/ca8da711ca7e5978c1fdb9f414ca3327fc52c523)

**Chat Models**
* Create custom Personas, validate their templates and select a Persona for a chat Model. – [76a6cb9](https://github.com/yhagus/routerlm-oss/commit/76a6cb91be5864afb0592a6e755f4603c6c650c7), [b4d4ee9](https://github.com/yhagus/routerlm-oss/commit/b4d4ee9913f87f01de240e6e78c867127db02577)
* Preview unsaved Persona instructions for direct and grouped requests. The editor flags previews where another instruction takes precedence. – [e0726ec](https://github.com/yhagus/routerlm-oss/commit/e0726ec904697f0479e88ac1e06888ef0c6a84f0), [ba36991](https://github.com/yhagus/routerlm-oss/commit/ba36991316618fbcb290610d409c29814e75a075), [ef6fd64](https://github.com/yhagus/routerlm-oss/commit/ef6fd6401586d59f92ef4cfba6818aefc4fc68e6)

**Dashboard**
* Fixed overlapping charts and labels on Overview. – [c68ab71](https://github.com/yhagus/routerlm-oss/commit/c68ab714895b1b5da7b18833eece8a30e4e631b8)

#### Features
* `routing`
  * [b4d4ee9](https://github.com/yhagus/routerlm-oss/commit/b4d4ee9913f87f01de240e6e78c867127db02577) feat(routing): select and delete Model Personas atomically across chat engines (#152)
  * [76a6cb9](https://github.com/yhagus/routerlm-oss/commit/76a6cb91be5864afb0592a6e755f4603c6c650c7) feat(routing): manage scoped custom chat Personas and validate templates (#151)
  * [a21d71b](https://github.com/yhagus/routerlm-oss/commit/a21d71b7afd3414a7c465496b50f380f8f3b9eb1) feat(routing): enable Default persona across chat requests and Fallback (#150)
* `upstream`
  * [ca8da71](https://github.com/yhagus/routerlm-oss/commit/ca8da711ca7e5978c1fdb9f414ca3327fc52c523) feat(upstream): discover and bulk upsert custom Provider models with detected capabilities

#### Bug fixes
* `web`
  * [c68ab71](https://github.com/yhagus/routerlm-oss/commit/c68ab714895b1b5da7b18833eece8a30e4e631b8) fix(web): fix the Overview band and chart overlaps found in review

#### Docs
* `adr`
  * [2b62439](https://github.com/yhagus/routerlm-oss/commit/2b62439ea85c56891b69287401156253584b56a4) docs(adr): record Personas as belonging to the chat Model

#### Other
* `general`
  * [ef6fd64](https://github.com/yhagus/routerlm-oss/commit/ef6fd6401586d59f92ef4cfba6818aefc4fc68e6) other: Keep Persona patches independent and previews consistent with Model resolution
  * [ba36991](https://github.com/yhagus/routerlm-oss/commit/ba36991316618fbcb290610d409c29814e75a075) other: Save only changed Persona fields and flag shadowed previews
  * [e0726ec](https://github.com/yhagus/routerlm-oss/commit/e0726ec904697f0479e88ac1e06888ef0c6a84f0) other: Preview unsaved Persona instructions for a bare or grouped Model request (#153)

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.1.0...v9.2.0

# v9.1.0 (2026-12-13)

#### Notable changes

**Upgrade**
* Nothing to do. This release requires no migrations or configuration changes. – [ee99b9b](https://github.com/yhagus/routerlm-oss/commit/ee99b9bcbcedfa65849399a4a6ff940c213cbace)

**Users and workspaces**
* Maintainers can switch Users from the sidebar and stay in the same section. The sidebar keeps links in the selected workspace and shows the signed-in account separately. Choose All users to return to the directory. – [ee99b9b](https://github.com/yhagus/routerlm-oss/commit/ee99b9bcbcedfa65849399a4a6ff940c213cbace)
* Search now matches the User's own email. The directory marks your account, keeps actions visible on phones and opens Add User in a dialog. – [ee99b9b](https://github.com/yhagus/routerlm-oss/commit/ee99b9bcbcedfa65849399a4a6ff940c213cbace)
* Password resets show the target account and explain who will be signed out. Deletion confirmations explain which workspace resources will be removed and which historical records will remain. – [ee99b9b](https://github.com/yhagus/routerlm-oss/commit/ee99b9bcbcedfa65849399a4a6ff940c213cbace)

**Dashboard**
* The mobile navigation drawer keeps the current section in view and returns keyboard focus when closed. Playground controls wrap on narrow screens. – [ee99b9b](https://github.com/yhagus/routerlm-oss/commit/ee99b9bcbcedfa65849399a4a6ff940c213cbace)
* Retry failed requests directly from Usage Log, Error Capture, Model, Provider and Integration details. – [ee99b9b](https://github.com/yhagus/routerlm-oss/commit/ee99b9bcbcedfa65849399a4a6ff940c213cbace)

#### Features
* `web`
  * [ee99b9b](https://github.com/yhagus/routerlm-oss/commit/ee99b9bcbcedfa65849399a4a6ff940c213cbace) feat(web): manage users and switch workspaces from the dashboard sidebar

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v9.0.0...v9.1.0

# v9.0.0 (2026-12-13)

#### Notable changes

**Upgrade**
* **Breaking:** Requests and Parameter Policies now accept only `low`, `medium`, `high`, `xhigh` and `max`. Replace `minimal` with `low` in clients. Sending `none` or `minimal` returns HTTP 400. Omitting effort lets the policy or Provider decide and can enable reasoning. – [e004428](https://github.com/yhagus/routerlm-oss/commit/e0044284409ccc6e4619d9f12f32f36af73e0b3f)
* Apply the `reasoning_effort_levels` migration and re-seed the Catalog. The migration maps saved `minimal` values to `low` and removes `none` settings from Models and Route overrides. Review affected Caps before upgrading, as removing one can allow higher effort. Historical Usage Logs retain their original values. – [e004428](https://github.com/yhagus/routerlm-oss/commit/e0044284409ccc6e4619d9f12f32f36af73e0b3f)

**Inference**
* Both chat engines preserve `max` separately from `xhigh`. Each Attempt starts with the original request and applies the Route's effective Parameter Policy. An unsupported level falls back to the Upstream Model's documented default within the Cap. The gateway skips Routes with no eligible level and preserves the requested level when support is unknown. – [e004428](https://github.com/yhagus/routerlm-oss/commit/e0044284409ccc6e4619d9f12f32f36af73e0b3f)

**Catalog and dashboard**
* The Catalog lists reasoning levels for 17 WorkBuddy Upstream Models. The OpenCode Client Guide generates selectable variants for the 16 with multiple levels. – [e004428](https://github.com/yhagus/routerlm-oss/commit/e0044284409ccc6e4619d9f12f32f36af73e0b3f)
* The Playground offers Auto and all five levels. Usage Logs show the requested effort, the effort sent upstream and the reason for any adjustment. – [e004428](https://github.com/yhagus/routerlm-oss/commit/e0044284409ccc6e4619d9f12f32f36af73e0b3f)

#### Features
* `inference`
  * [e004428](https://github.com/yhagus/routerlm-oss/commit/e0044284409ccc6e4619d9f12f32f36af73e0b3f) feat(inference): resolve reasoning effort per attempt and expose WorkBuddy variants (**breaking**)

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v8.1.0...v9.0.0

# v8.1.0 (2026-12-13)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations, no new configuration – [da2f97e](https://github.com/yhagus/routerlm-oss/commit/da2f97e9018851b8c99114fbb043d4dc15d16838), [077d37d](https://github.com/yhagus/routerlm-oss/commit/077d37d646b6daf750c0a3c5d7787c0b8629bb2f)

**Provider Accounts**
* New `DELETE /api/provider-accounts/:id/exhausted` endpoint (204, scoped to the caller's workspace) ends an Exhausted state at once, so the Provider Account is routable again without waiting for its Quota Meter to reset. The Provider Account table gets a matching "Clear Exhausted" icon button on Exhausted rows – [da2f97e](https://github.com/yhagus/routerlm-oss/commit/da2f97e9018851b8c99114fbb043d4dc15d16838)

**Quota Meters**
* Kimi Code API-key accounts report no `boosterWallet` in `/usages`. A missing wallet now means the Bonus Credits balance is unknown, so such an account is no longer marked Exhausted just because its monthly limits sit at 100%, and a servable account keeps being routed. Kimi's own `exceeded_current_quota_error` still marks it Exhausted. An account already marked Exhausted stays so until the mark expires or is cleared (for example with the new Clear Exhausted action) – [077d37d](https://github.com/yhagus/routerlm-oss/commit/077d37d646b6daf750c0a3c5d7787c0b8629bb2f)

#### Features
* `upstream`
  * [da2f97e](https://github.com/yhagus/routerlm-oss/commit/da2f97e9018851b8c99114fbb043d4dc15d16838) feat(upstream): add a clear exhausted row action

#### Bug fixes
* `quota-meters`
  * [077d37d](https://github.com/yhagus/routerlm-oss/commit/077d37d646b6daf750c0a3c5d7787c0b8629bb2f) fix(quota-meters): keep routing Kimi Code accounts when no bonus wallet is reported

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v8.0.0...v8.1.0

# v8.0.0 (2026-12-13)

#### Notable changes

**Upgrade**
* Four new migrations run on start: `20261212153458_user_roles`, `20261212154144_user_owned_providers_and_accounts`, `20261212162455_user_owned_routing_and_access` and `20261212170449_usage_log_owners`. The earliest existing User becomes the Maintainer and every other User becomes a Tenant. All existing Provider Accounts, Models, Model Groups, Routes, API Keys, Integrations and Usage Logs are assigned to that Maintainer, so nothing changes for existing API keys and clients. The Provider Accounts migration fails when Provider Accounts exist but no User does – [22a1a23](https://github.com/yhagus/routerlm-oss/commit/22a1a23fa436e0665f1ae7f401db653c949a2dfd), [a659533](https://github.com/yhagus/routerlm-oss/commit/a65953312142da640768238219aa838c8e44dbcf), [e490b57](https://github.com/yhagus/routerlm-oss/commit/e490b575ab7cf3c145e841e1a7f2a3570c30d650), [51c960a](https://github.com/yhagus/routerlm-oss/commit/51c960ac83cff86a9292ce3e46832ee5440e0183)
* **Breaking:** the published chat-engine snapshot is now `formatVersion` 4, with the owner `userId` on every entry. The Rust chat engine of this release reads only format 4, and older engines cannot read the new snapshot. Deploy the backend, the worker and the chat engine of this version together – [7c12d4f](https://github.com/yhagus/routerlm-oss/commit/7c12d4f03c2ec8c95d1b67d9deb09044d6880e85), [66831a1](https://github.com/yhagus/routerlm-oss/commit/66831a1a338c0227e86d12e5fc88428da2554e64)
* **Breaking:** for dashboard API clients, Tenants get 403 on `/api/users`, `/api/settings`, `/api/pricing-windows` and `/api/catalog/gaps`. Every workspace list returns only the caller's own rows, and another User's row answers 404. Model names and Model Group slugs are now unique per User instead of globally, and a custom Provider slug cannot equal a global Provider slug – [22a1a23](https://github.com/yhagus/routerlm-oss/commit/22a1a23fa436e0665f1ae7f401db653c949a2dfd), [40d054c](https://github.com/yhagus/routerlm-oss/commit/40d054c224cf3a9fa4bf85534b2a6e6ae8cb8469), [e490b57](https://github.com/yhagus/routerlm-oss/commit/e490b575ab7cf3c145e841e1a7f2a3570c30d650), [1f8e5f7](https://github.com/yhagus/routerlm-oss/commit/1f8e5f7f0f83e49c27a3353d2753e77b1131496f)
* New request header `X-Workspace-User-Id` on dashboard endpoints: a Maintainer sends it to work in another User's workspace. A Tenant that sends it gets 403 – [710b15d](https://github.com/yhagus/routerlm-oss/commit/710b15d0eb2e1bc161bf3e5a16bde1b2eb804b0b), [d2c5852](https://github.com/yhagus/routerlm-oss/commit/d2c5852021abb46267a76aa3ce38cfc34d8aaa17)
* API Keys and Integrations now record the acting User in `createdById` and `rotatedById` – [3dfc1c3](https://github.com/yhagus/routerlm-oss/commit/3dfc1c3613ad19e6251b2ac7c623c6f357d6a951)

**Users**
* Users have a role, Maintainer or Tenant. `PATCH /api/users/:id` changes a role, and the last Maintainer cannot be demoted or deleted (409). The dashboard gets screens to manage roles, and screens that only Maintainers may use are hidden from Tenants – [22a1a23](https://github.com/yhagus/routerlm-oss/commit/22a1a23fa436e0665f1ae7f401db653c949a2dfd), [b8734a4](https://github.com/yhagus/routerlm-oss/commit/b8734a44b013eec77de81a08f1e863f6fb7bcda4)
* A Tenant that names a workspace with `X-Workspace-User-Id` gets 403 on every dashboard endpoint, with no endpoint left that ignores it – [d2c5852](https://github.com/yhagus/routerlm-oss/commit/d2c5852021abb46267a76aa3ce38cfc34d8aaa17)
* Deleting a User reloads the published snapshot, so the chat engine stops serving that User's API Keys right away – [286d3c2](https://github.com/yhagus/routerlm-oss/commit/286d3c2fd50a19e1cc0c2c8b91e5107ef7217fe8)

**Providers and Upstream Models**
* Providers and Upstream Models are either global (managed by Maintainers, shared by everyone) or custom (owned by one User). The dashboard marks each Provider as Global or Custom, hides the global controls from Tenants, and marks custom Upstream Models in the route picker – [a659533](https://github.com/yhagus/routerlm-oss/commit/a65953312142da640768238219aa838c8e44dbcf), [2eae1f1](https://github.com/yhagus/routerlm-oss/commit/2eae1f14a2e0bf10edf01387ccc4eec410c4769b), [d080de4](https://github.com/yhagus/routerlm-oss/commit/d080de421f2d07c8bacec305f917106f72caac3a)
* Creating a global Provider with a slug that a custom Provider holds is refused, and catalog sync skips a catalog Provider whose slug a custom Provider holds – [1f8e5f7](https://github.com/yhagus/routerlm-oss/commit/1f8e5f7f0f83e49c27a3353d2753e77b1131496f), [6b7a387](https://github.com/yhagus/routerlm-oss/commit/6b7a38776d4686184a1085ca12396a3149d6dc8f)
* Pricing windows of an Upstream Model are read in the scoped workspace – [b2cea9f](https://github.com/yhagus/routerlm-oss/commit/b2cea9f0f1a972f97e037dcc5644c28f10f94051)

**Provider Accounts**
* Each Provider Account belongs to one User and is listed and usable only in that User's workspace – [a659533](https://github.com/yhagus/routerlm-oss/commit/a65953312142da640768238219aa838c8e44dbcf)

**Models, Model Groups and Routes**
* Models, Model Groups and Routes belong to one User. Model names and Model Group slugs are unique per User, and a Route belongs to the owner of its Model – [e490b57](https://github.com/yhagus/routerlm-oss/commit/e490b575ab7cf3c145e841e1a7f2a3570c30d650)

**API Keys and Integrations**
* API Keys and Integrations belong to one User, and the signed-in actor is credited as creator and rotator of a key – [e490b57](https://github.com/yhagus/routerlm-oss/commit/e490b575ab7cf3c145e841e1a7f2a3570c30d650), [3dfc1c3](https://github.com/yhagus/routerlm-oss/commit/3dfc1c3613ad19e6251b2ac7c623c6f357d6a951)

**Inference and chat engine**
* Inference resolves Models, Upstream Models and Provider Accounts within the workspace of the API Key's owner, in the backend and in the Rust chat engine. A Tenant's requests never reach another User's Provider Accounts – [e09c7bd](https://github.com/yhagus/routerlm-oss/commit/e09c7bdc838704fea6fa6e15c866b09c0fa184a5), [7c12d4f](https://github.com/yhagus/routerlm-oss/commit/7c12d4f03c2ec8c95d1b67d9deb09044d6880e85)

**Usage, Overview, Error Captures and Playground**
* Dashboard records (Usage, Overview, Error Captures and the other lists) show only the workspace owner's rows – [40d054c](https://github.com/yhagus/routerlm-oss/commit/40d054c224cf3a9fa4bf85534b2a6e6ae8cb8469)
* Every Usage Log records the API Key's owner. Existing logs are backfilled from their API Key, and logs without one go to the Maintainer – [51c960a](https://github.com/yhagus/routerlm-oss/commit/51c960ac83cff86a9292ce3e46832ee5440e0183)
* Demo API Key Usage Logs get their owner too – [b266c51](https://github.com/yhagus/routerlm-oss/commit/b266c517f053721b97790256379e104479537a22)
* Playground upstream model tests and probes are limited to the caller's own workspace, and a scoped Playground video loads with the workspace header – [8ff77f6](https://github.com/yhagus/routerlm-oss/commit/8ff77f6580182e9ff2fc5cb09ab787729dd5c6c7), [f310d39](https://github.com/yhagus/routerlm-oss/commit/f310d396e3cf97b847d393bb25338d11264b88e0)

**Dashboard**
* A Maintainer can open a User's workspace under `/users/:id` and inspect it. Row ownership there is judged against the workspace owner, not the signed-in Maintainer – [dbfeb5c](https://github.com/yhagus/routerlm-oss/commit/dbfeb5c531fcefde49394c905e41b6cca0492fb1), [4924d18](https://github.com/yhagus/routerlm-oss/commit/4924d1863cd60cd776321b31d4c0c23fdfbafcaf)

**Docs**
* GLOSSARY defines Workspace, and `docs/chat-engine/snapshot-format.md` describes snapshot format 4 with workspace owners – [2aa20af](https://github.com/yhagus/routerlm-oss/commit/2aa20afa1193fb3f6475c6ecf4728d2b4ced8aab), [66831a1](https://github.com/yhagus/routerlm-oss/commit/66831a1a338c0227e86d12e5fc88428da2554e64)

#### Features
* `auth`
  * [710b15d](https://github.com/yhagus/routerlm-oss/commit/710b15d0eb2e1bc161bf3e5a16bde1b2eb804b0b) feat(auth): let a maintainer work in another user's workspace by header
* `chat-engine`
  * [7c12d4f](https://github.com/yhagus/routerlm-oss/commit/7c12d4f03c2ec8c95d1b67d9deb09044d6880e85) feat(chat-engine): resolve inference within the api key owner's workspace
* `inference`
  * [e09c7bd](https://github.com/yhagus/routerlm-oss/commit/e09c7bdc838704fea6fa6e15c866b09c0fa184a5) feat(inference): resolve models, upstream models and provider accounts per api key owner
* `records`
  * [40d054c](https://github.com/yhagus/routerlm-oss/commit/40d054c224cf3a9fa4bf85534b2a6e6ae8cb8469) feat(records): scope dashboard records to the workspace owner
* `routing`
  * [e490b57](https://github.com/yhagus/routerlm-oss/commit/e490b575ab7cf3c145e841e1a7f2a3570c30d650) feat(routing): scope models, model groups, routes, api keys and integrations per user
* `upstream`
  * [a659533](https://github.com/yhagus/routerlm-oss/commit/a65953312142da640768238219aa838c8e44dbcf) feat(upstream): scope provider accounts per user and add custom providers and upstream models
* `usage`
  * [51c960a](https://github.com/yhagus/routerlm-oss/commit/51c960ac83cff86a9292ce3e46832ee5440e0183) feat(usage): record the api key owner on every usage log and backfill it
* `users`
  * [22a1a23](https://github.com/yhagus/routerlm-oss/commit/22a1a23fa436e0665f1ae7f401db653c949a2dfd) feat(users): add maintainer and tenant roles with maintainer-only endpoints
* `web`
  * [dbfeb5c](https://github.com/yhagus/routerlm-oss/commit/dbfeb5c531fcefde49394c905e41b6cca0492fb1) feat(web): let a maintainer open a user's workspace under /users/:id
  * [d080de4](https://github.com/yhagus/routerlm-oss/commit/d080de421f2d07c8bacec305f917106f72caac3a) feat(web): mark custom upstream models in the route picker and type model owners
  * [2eae1f1](https://github.com/yhagus/routerlm-oss/commit/2eae1f14a2e0bf10edf01387ccc4eec410c4769b) feat(web): mark global and custom providers and hide global controls from tenants
  * [b8734a4](https://github.com/yhagus/routerlm-oss/commit/b8734a44b013eec77de81a08f1e863f6fb7bcda4) feat(web): gate maintainer-only screens and manage user roles

#### Bug fixes
* `auth`
  * [d2c5852](https://github.com/yhagus/routerlm-oss/commit/d2c5852021abb46267a76aa3ce38cfc34d8aaa17) fix(auth): refuse a tenant naming a workspace on every dashboard endpoint
* `catalog`
  * [6b7a387](https://github.com/yhagus/routerlm-oss/commit/6b7a38776d4686184a1085ca12396a3149d6dc8f) fix(catalog): skip a catalog provider whose slug a custom provider holds
* `demo`
  * [b266c51](https://github.com/yhagus/routerlm-oss/commit/b266c517f053721b97790256379e104479537a22) fix(demo): give demo api key usage logs their owner
* `playground`
  * [8ff77f6](https://github.com/yhagus/routerlm-oss/commit/8ff77f6580182e9ff2fc5cb09ab787729dd5c6c7) fix(playground): limit upstream model tests and probes to own workspace
* `pricing-windows`
  * [b2cea9f](https://github.com/yhagus/routerlm-oss/commit/b2cea9f0f1a972f97e037dcc5644c28f10f94051) fix(pricing-windows): read upstream model windows in the scoped workspace
* `upstream`
  * [1f8e5f7](https://github.com/yhagus/routerlm-oss/commit/1f8e5f7f0f83e49c27a3353d2753e77b1131496f) fix(upstream): refuse a global provider slug a custom provider holds
* `users`
  * [286d3c2](https://github.com/yhagus/routerlm-oss/commit/286d3c2fd50a19e1cc0c2c8b91e5107ef7217fe8) fix(users): reload the snapshot when a user is deleted
* `web`
  * [f310d39](https://github.com/yhagus/routerlm-oss/commit/f310d396e3cf97b847d393bb25338d11264b88e0) fix(web): load a scoped Playground video with the workspace header
  * [4924d18](https://github.com/yhagus/routerlm-oss/commit/4924d1863cd60cd776321b31d4c0c23fdfbafcaf) fix(web): judge row ownership against the workspace owner under /users/:id
* `workspaces`
  * [3dfc1c3](https://github.com/yhagus/routerlm-oss/commit/3dfc1c3613ad19e6251b2ac7c623c6f357d6a951) fix(workspaces): credit the signed-in actor with creating and rotating keys

#### Refactors
* `libs`
  * [052e49c](https://github.com/yhagus/routerlm-oss/commit/052e49c53a742f57a1e8ccfcf9f0c6d2e2bb5002) refactor(libs): share one workspace ownership filter across modules
* `upstream`
  * [d132eee](https://github.com/yhagus/routerlm-oss/commit/d132eeeebb46c449af637ab6554e1d00e032b9a2) refactor(upstream): check provider account ownership without the query bus
* `web`
  * [a5b538f](https://github.com/yhagus/routerlm-oss/commit/a5b538fdf80859f20f8cc950129a4abad11bd689) refactor(web): derive workspace pages from the tenant navigation

#### Docs
* `chat-engine`
  * [66831a1](https://github.com/yhagus/routerlm-oss/commit/66831a1a338c0227e86d12e5fc88428da2554e64) docs(chat-engine): describe snapshot format 4 with workspace owners
* `glossary`
  * [2aa20af](https://github.com/yhagus/routerlm-oss/commit/2aa20afa1193fb3f6475c6ecf4728d2b4ced8aab) docs(glossary): define workspace

#### Tests
* `general`
  * [aaf1257](https://github.com/yhagus/routerlm-oss/commit/aaf125721a1b8a41a6bee3caf9696ba9257582e7) test: sign test users in through the session store, not the throttled login

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.10...v8.0.0

# v7.3.10 (2026-12-12)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations, API changes or configuration changes – [acb3dc9](https://github.com/yhagus/routerlm-oss/commit/acb3dc9176cb7e5fe2b7827a15c9deed789ce844)

**Quota Meters**
* Quota Meters work again for Kimi Code Provider Accounts that use an API key. Kimi sends no `boosterWallet` in `/usages` for these accounts, and since v7.3.9 every reading failed with "Kimi answered the quota reading in an unknown shape", so the account stayed Exhausted. Readings now succeed without the wallet, and the account's Exhausted state is decided from the Quota Meters as usual. Without the wallet Kimi gives no Bonus Credits balance, so an account with a limit at 100% stays Exhausted until that limit resets; an operator who knows the account still has Bonus Credits can turn on "Continue on Credits when exhausted" for it – [acb3dc9](https://github.com/yhagus/routerlm-oss/commit/acb3dc9176cb7e5fe2b7827a15c9deed789ce844)

#### Bug fixes
* `quota-meters`
  * [acb3dc9](https://github.com/yhagus/routerlm-oss/commit/acb3dc9176cb7e5fe2b7827a15c9deed789ce844) fix(quota-meters): read Kimi Code quota when no bonus wallet is sent

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.9...v7.3.10

# v7.3.9 (2026-12-12)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations, API changes or configuration changes – [b9c201f](https://github.com/yhagus/routerlm-oss/commit/b9c201f84e9c9bbdb28cd9e34798d644b6e8ed9c), [f1af860](https://github.com/yhagus/routerlm-oss/commit/f1af860a64b7b36ce0889b18f02910447a8aa743)

**Quota Meters**
* A Kimi Code Provider Account that still has Bonus Credits, reported as Kimi's `boosterWallet` in `/usages` (a balance object with `amountLeft`), is no longer marked Exhausted when a plan limit reaches 100%. A wallet of unknown shape no longer fails the whole quota reading. Accounts stuck Exhausted clear on the next reading, which runs every 5 minutes – [f1af860](https://github.com/yhagus/routerlm-oss/commit/f1af860a64b7b36ce0889b18f02910447a8aa743)

**Usage**
* Output Speed now leaves out requests whose output arrived in one burst right before the end: a request counts only when at least 100 ms passed after the first token (it was any time above 0), so buffered responses no longer inflate the average. The dashboard hint text describes the new rule – [b9c201f](https://github.com/yhagus/routerlm-oss/commit/b9c201f84e9c9bbdb28cd9e34798d644b6e8ed9c)

**Other improvements**
* ADR 0125 records the planned user-scoped multi-tenancy with Maintainer and Tenant roles, with matching GLOSSARY updates. It is a decision record only and changes no behaviour – [5c93bec](https://github.com/yhagus/routerlm-oss/commit/5c93becb3faae76cd804a595fbea77a0f36ed8a6)

#### Bug fixes
* `quota-meters`
  * [f1af860](https://github.com/yhagus/routerlm-oss/commit/f1af860a64b7b36ce0889b18f02910447a8aa743) fix(quota-meters): read Kimi Code bonus credits from the real wallet shape
* `usage`
  * [b9c201f](https://github.com/yhagus/routerlm-oss/commit/b9c201f84e9c9bbdb28cd9e34798d644b6e8ed9c) fix(usage): leave out requests whose output arrived in one burst from output speed

#### Docs
* `adr`
  * [5c93bec](https://github.com/yhagus/routerlm-oss/commit/5c93becb3faae76cd804a595fbea77a0f36ed8a6) docs(adr): record user-scoped multi-tenancy with maintainer and tenant roles

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.7...v7.3.9

# v7.3.7 (2026-12-12)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations, API changes or configuration changes – [d3746a3](https://github.com/yhagus/routerlm-oss/commit/d3746a3fd0dff6e9bd2a52676ea3e6379bd60f13)

**Quota Meters**
* A Kimi Code Provider Account that still has Bonus Credits, reported by Kimi's `boosterWallet` in `/usages`, is no longer marked Exhausted when a plan limit reaches 100%, so it stays routable until the Bonus Credits run out – [d3746a3](https://github.com/yhagus/routerlm-oss/commit/d3746a3fd0dff6e9bd2a52676ea3e6379bd60f13)

#### Bug fixes
* `quota-meters`
  * [d3746a3](https://github.com/yhagus/routerlm-oss/commit/d3746a3fd0dff6e9bd2a52676ea3e6379bd60f13) fix(quota-meters): keep Kimi Code accounts routable while bonus credits remain

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.6...v7.3.7

# v7.3.6 (2026-12-12)

#### Notable changes

**Upgrade**
* Nothing to do for operators: web and docs only, with no migrations, API changes or configuration changes – [f6f1619](https://github.com/yhagus/routerlm-oss/commit/f6f1619c17218167e287afc3d0171419f2661303)
* If you copied an `opencode.json` from the Connect a client dialog in v7.3.5 or earlier, regenerate it: those configs set no `limit`, so OpenCode measures each Model against a 200,000-token context and a 32,000-token output limit instead of its real ones – [f6f1619](https://github.com/yhagus/routerlm-oss/commit/f6f1619c17218167e287afc3d0171419f2661303)

**Clients**
* Each model in the generated `opencode.json`, and in the OpenCode client docs page (English and Indonesian), now carries a `limit` with the Upstream Model's own context and output limits – [f6f1619](https://github.com/yhagus/routerlm-oss/commit/f6f1619c17218167e287afc3d0171419f2661303)
* An Upstream Model the gateway has no context or output limit for gets no `limit` at all rather than a guessed one, and the Connect a client dialog names it and says which defaults it falls back to – [f6f1619](https://github.com/yhagus/routerlm-oss/commit/f6f1619c17218167e287afc3d0171419f2661303)

#### Bug fixes
* `web`
  * [f6f1619](https://github.com/yhagus/routerlm-oss/commit/f6f1619c17218167e287afc3d0171419f2661303) fix(web): set context and output limits in the client guide config

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.5...v7.3.6

# v7.3.5 (2026-12-12)

#### Notable changes

**Upgrade**
* Nothing to do for operators: web and docs only, with no migrations, API changes or configuration changes – [cea9a29](https://github.com/yhagus/routerlm-oss/commit/cea9a292264207efbb4a651cc13d5e0122b0faad)
* If you copied an `opencode.json` from the Connect a client dialog in v7.3.4 or earlier, regenerate it: those configs use the old shape (`providers`, `package`, `settings`, `env`, `modelID`) – [cea9a29](https://github.com/yhagus/routerlm-oss/commit/cea9a292264207efbb4a651cc13d5e0122b0faad)

**Clients**
* The `opencode.json` generated by the Connect a client dialog, and shown on the OpenCode client docs page (English and Indonesian), now uses opencode's `provider` shape: top-level `provider` (was `providers`), `npm: "@ai-sdk/openai-compatible"` (was `package: "@opencode/ai/providers/openai-compatible"`), `options.baseURL` (was `settings.baseURL`), the key read through `options.apiKey: "{env:ROUTERLM_API_KEY}"` (was an `env` array), and each model's gateway name under `id` (was `modelID`) – [cea9a29](https://github.com/yhagus/routerlm-oss/commit/cea9a292264207efbb4a651cc13d5e0122b0faad)
* Each model in the generated config gets `modalities` derived from its kind and capabilities: chat models accept text (plus image when they have the vision capability) and output text; image, speech, transcription and video models get their matching input and output types – [cea9a29](https://github.com/yhagus/routerlm-oss/commit/cea9a292264207efbb4a651cc13d5e0122b0faad)

#### Bug fixes
* `web`
  * [cea9a29](https://github.com/yhagus/routerlm-oss/commit/cea9a292264207efbb4a651cc13d5e0122b0faad) fix(web): generate the opencode config in the provider/npm shape with modalities

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.4...v7.3.5

# v7.3.4 (2026-12-12)

#### Notable changes

**Upgrade**
* Nothing to do: web-only change, with no migrations, API changes or configuration changes – [2be8ee4](https://github.com/yhagus/routerlm-oss/commit/2be8ee480dfca319fe8bebd26598bed14bbdee39)

**Clients**
* In the Client Guide dialog (opened from the Upstream Models list), hovering inside any `{…}` or `[…]` block of the `opencode.json` snippet highlights that block and shows a copy icon on its opening line. Clicking it copies just that block, dedented and without its trailing comma, so it pastes straight into an existing config. The icons are keyboard-focusable and stay visible on touch devices. The whole-file copy button is unchanged – [2be8ee4](https://github.com/yhagus/routerlm-oss/commit/2be8ee480dfca319fe8bebd26598bed14bbdee39)

#### Features
* `web`
  * [2be8ee4](https://github.com/yhagus/routerlm-oss/commit/2be8ee480dfca319fe8bebd26598bed14bbdee39) feat(web): copy a JSON block from the client guide on hover

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.3...v7.3.4

# v7.3.3 (2026-12-12)

#### Notable changes

**Upgrade**
* **Breaking:** the Usage list and summary no longer return failed requests. The `status` and `errorOrigin` query parameters are gone (the usage filter schema no longer accepts them), and the summary drops `failedCount` and `failedByOrigin`. API clients that read these fields or filter on them must stop. No migrations and no configuration changes – [ac33fd1](https://github.com/yhagus/routerlm-oss/commit/ac33fd13b22a335d5e4614c2c42eea6deeaec49c)
* The v7.3.2 release workflow failed on a test that read refused requests from the Usage API, which the usage rework hides, so its images and release page were not published and this is the first release that ships the v7.3.2 content (included below) – [82f4e03](https://github.com/yhagus/routerlm-oss/commit/82f4e0352c755b8d943fd3fba40247230139207d)

**Usage**
* The Usage page lists Usage Logs for requests the gateway did not fail. The Status and Error Origin filters, the failed counts in the summary band and error text in the search placeholder are removed, and the log table gains a reworked layout – [ac33fd1](https://github.com/yhagus/routerlm-oss/commit/ac33fd13b22a335d5e4614c2c42eea6deeaec49c)

**Clients**
* A Client Guide dialog, opened from the upstream model browser, shows the gateway address, an environment-variable credential and the exact model name to copy into an outside client. It never holds a real secret – [36f7ff7](https://github.com/yhagus/routerlm-oss/commit/36f7ff79c244a0c1a4abf10d61db82352a3c9d79)

**Tests**
* The inference test for refused requests reads them from Usage Logs instead of the Usage API, so the Release workflow passes – [82f4e03](https://github.com/yhagus/routerlm-oss/commit/82f4e0352c755b8d943fd3fba40247230139207d)

#### Features
* `usage`
  * [ac33fd1](https://github.com/yhagus/routerlm-oss/commit/ac33fd13b22a335d5e4614c2c42eea6deeaec49c) feat(usage): rework usage filters, summary and table
* `web`
  * [36f7ff7](https://github.com/yhagus/routerlm-oss/commit/36f7ff79c244a0c1a4abf10d61db82352a3c9d79) feat(web): add Client Guide dialog for pointing outside clients at the gateway

#### Tests
* `inference`
  * [82f4e03](https://github.com/yhagus/routerlm-oss/commit/82f4e0352c755b8d943fd3fba40247230139207d) test(inference): read refused requests from usage logs, not the usage API

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.1...v7.3.3

# v7.3.1 (2026-12-12)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations and no configuration changes. The v7.3.0 release workflow failed on two CI checks, so its images and release page were not published and this is the first release that ships the v7.3.0 content (see the v7.3.0 section below for its upgrade notes) – [5bc6c8e](https://github.com/yhagus/routerlm-oss/commit/5bc6c8e11e6f75894e2c8d20fdc0cb84f92d5909), [d2feffe](https://github.com/yhagus/routerlm-oss/commit/d2feffeb2b0645470686441c1047b51382320292)

**Chat engine**
* The Rust chat engine now speaks Google's Interactions API as an upstream Protocol and lists it among the chat Protocols it can route to, so Google AI Plan works on the Rust chat engine as it does on the control plane – [d2feffe](https://github.com/yhagus/routerlm-oss/commit/d2feffeb2b0645470686441c1047b51382320292)

**Docs**
* The OpenCode client guide says "Chat Completions format" instead of "OpenAI Chat Completions" and marks its shell example as `sh`, in both the English and Indonesian pages, so the docs example and Provider-name checks pass – [5bc6c8e](https://github.com/yhagus/routerlm-oss/commit/5bc6c8e11e6f75894e2c8d20fdc0cb84f92d5909)

#### Features
* `chat-engine`
  * [d2feffe](https://github.com/yhagus/routerlm-oss/commit/d2feffeb2b0645470686441c1047b51382320292) feat(chat-engine): add the Google Interactions upstream Protocol

#### Bug fixes
* `web`
  * [5bc6c8e](https://github.com/yhagus/routerlm-oss/commit/5bc6c8e11e6f75894e2c8d20fdc0cb84f92d5909) fix(web): keep the OpenCode guide out of the docs example and Provider checks

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.3.0...v7.3.1

# v7.3.0 (2026-12-11)

#### Notable changes

**Upgrade**
* Five new migrations, all additive and safe for v7.2.0 code during a rolling deploy (ADR 0108): `api_keys.spend_limit_mode` defaults to `cap`, `provider_accounts.oauth_encrypted_dpop_key` is nullable, `api_key_allowances.priority` is nullable, `providers.official_lab` defaults to false, and one data migration fills the `google-ai-plan` Provider's sign-in flow on installs that seeded it without one, keeping any flow an operator already chose.
* Google AI Plan is a new Subscription Provider whose sign-in needs an OAuth client Google approves for your app. Register a `Desktop app` client in your Cloud project, then fill its id and secret in the Provider's settings; until then the dashboard shows Sign in and refuses with a message saying what is missing. The sign-in ends by pasting back the address the browser stopped on, and the refresh token is bound to a key kept with it, so the Provider Account does not work from another machine (ADR 0122). No `.env` change is needed.
* Model Allowances may now overlap, and a key can choose a `spend_limit_mode`: `cap` (the default) keeps the whole-key Spend Limit as an outer cap exactly as before, while `fallback` isolates every allowance and makes the key's own Spend Limit the fallback (ADR 0121). A key whose allowances do not overlap and that leaves the mode alone behaves as it did.
* `deploy/README.md` gains an OpenCode setup guide, and the client docs drop the dashboard/sign-in link.

**Model Allowances**
* A Model Allowance may target Model Groups as well as Models, allowances on one key may overlap, and an optional `priority` breaks ties after specificity: direct Model matches first, then Model Group matches, then fewer covered entries (ADR 0121) – [d741779](https://github.com/yhagus/routerlm-oss/commit/d7417794f0982f24e3a1d9d1a85a807ff68771f2), [2ca78fc](https://github.com/yhagus/routerlm-oss/commit/2ca78fc3b0ca9c314554f72241d658b296480187), [965b979](https://github.com/yhagus/routerlm-oss/commit/965b9798d551f3f205144deb659e1bead79dfd6f)
* A request that reaches a matching allowance's Spend Limit spills over to the next matching allowance that still has room. Request Rate and Concurrency Limit are held by the selected allowance and never spill – [965b979](https://github.com/yhagus/routerlm-oss/commit/965b9798d551f3f205144deb659e1bead79dfd6f)
* `spend_limit_mode` on the API Key is `cap` or `fallback`. In `fallback` mode a request charged to an allowance counts only against that allowance, and the key's Spend Limit serves as the isolated fallback once every matching allowance is exhausted – [2ca78fc](https://github.com/yhagus/routerlm-oss/commit/2ca78fc3b0ca9c314554f72241d658b296480187)
* The Rust chat engine resolves the same order and spillover in this release, so its exclusion list does not grow – [ba33967](https://github.com/yhagus/routerlm-oss/commit/ba33967a50e151a54c04ecdcf7664385fb08aef2)
* The Model Allowance dialog on the API Keys page targets Model Groups, sets a priority and a Spend Limit mode, and shows the same labels as the control plane. Creating an Integration key accepts allowances that target Model Groups – [bb4fa71](https://github.com/yhagus/routerlm-oss/commit/bb4fa71086ae23a0731eb83063b04b841f595cbb), [91808c4](https://github.com/yhagus/routerlm-oss/commit/91808c41daf346d89eab4c604ba539ee3faf8082)
* Hardening after review: update and delete logic is shared by the dashboard and control-plane APIs, the unknown Model Group message is written once, the mirror check compares priority bounds, and target labels and the deleted-group name are shared – [debb32c](https://github.com/yhagus/routerlm-oss/commit/debb32c5d60ef34cb8330628118c7b29bce8b471), [eebe827](https://github.com/yhagus/routerlm-oss/commit/eebe8277b65c58d87c65de66e72db342a5065d38), [dfe8dff](https://github.com/yhagus/routerlm-oss/commit/dfe8dff35be1415b9a07efc5c825680b27b4964e), [76329a6](https://github.com/yhagus/routerlm-oss/commit/76329a63bab5fbaf754006e6215ac505b523dd2f)

**Google AI Plan**
* New Subscription Provider that speaks Google's Interactions API, a fifth upstream Protocol: requests always stream even when the client asks for one answer, thinking travels as `generation_config.thinking_level`, tool calls replay Google's thought signatures, and `temperature` and `top_p` are dropped (ADR 0122) – [72ebdb2](https://github.com/yhagus/routerlm-oss/commit/72ebdb29ce1ae19137765cfde4156b567d542f3c)
* A browser sign-in beside the device-code flow: the dashboard shows the authorization URL and takes back the address the browser stopped on, and the refresh token is bound to an encrypted P-256 DPoP key that every token call signs with – [72ebdb2](https://github.com/yhagus/routerlm-oss/commit/72ebdb29ce1ae19137765cfde4156b567d542f3c)

**Official Lab**
* Providers now carry an Official Lab badge, shipped by the Catalog and read-only in the dashboard, marking the Providers whose operator created at least one Upstream Model it serves (ADR 0123). xAI, Mistral AI, Sakana AI, StepFun and NVIDIA join the twelve already marked, for seventeen in all – [e21102c](https://github.com/yhagus/routerlm-oss/commit/e21102ce6419166abe58d7f47f5dc58ab75a6340), [38405fe](https://github.com/yhagus/routerlm-oss/commit/38405fe4133a85bb74ca14f477a31fd16888d64c), [6383cda](https://github.com/yhagus/routerlm-oss/commit/6383cda4b46ff6af49e5a9d8b37fe19afb834474)

**Catalog**
* Nine new Providers and 403 Upstream Models. xAI, Mistral AI, Sakana AI, StepFun and NVIDIA ship as Official Labs; CoralBricks, Refuseless, ZenMux and Nous Research ship as hosts and marketplaces without the badge. Every file is unverified until an operator tests it with a real Provider Account, and each records its deliberate omissions: Cloudflare, whose account id cannot be expressed in a fixed base URL; Mistral's reasoning models, whose thinking chunk list the OpenAI-chat parser cannot read; Nous Research's Hermes ids, which its API retires; and the image, video and audio models, which have no Protocol here – [6383cda](https://github.com/yhagus/routerlm-oss/commit/6383cda4b46ff6af49e5a9d8b37fe19afb834474)
* Upstream Models that models.dev listed but the Catalog was missing are added across eleven existing Provider files – [9935df1](https://github.com/yhagus/routerlm-oss/commit/9935df10076af75d2eedfecedcee8d0fb726ecd4)

**Dashboard**
* Provider marks for Sakana AI, Nous Research, ZenMux, CoralBricks and Refuseless – [6383cda](https://github.com/yhagus/routerlm-oss/commit/6383cda4b46ff6af49e5a9d8b37fe19afb834474)
* The first-call code panel stays inside the setup card – [34ae4c1](https://github.com/yhagus/routerlm-oss/commit/34ae4c1f81e90d73dfa43e743513a63633ed9390)

#### Features
* `api-keys`
  * [965b979](https://github.com/yhagus/routerlm-oss/commit/965b9798d551f3f205144deb659e1bead79dfd6f) feat(api-keys): let Model Allowances overlap and spill over by Spend Limit
  * [d741779](https://github.com/yhagus/routerlm-oss/commit/d7417794f0982f24e3a1d9d1a85a807ff68771f2) feat(api-keys): let a Model Allowance target Model Groups
  * [2ca78fc](https://github.com/yhagus/routerlm-oss/commit/2ca78fc3b0ca9c314554f72241d658b296480187) feat(api-keys): support a Spend Limit mode of cap or fallback
* `catalog`
  * [6383cda](https://github.com/yhagus/routerlm-oss/commit/6383cda4b46ff6af49e5a9d8b37fe19afb834474) feat(catalog): add nine Providers and 403 Upstream Models
  * [9935df1](https://github.com/yhagus/routerlm-oss/commit/9935df10076af75d2eedfecedcee8d0fb726ecd4) feat(catalog): add the models models.dev lists that the Catalog was missing
* `chat-engine`
  * [ba33967](https://github.com/yhagus/routerlm-oss/commit/ba33967a50e151a54c04ecdcf7664385fb08aef2) feat(chat-engine): resolve overlapping Model Allowances with spillover
* `providers`
  * [38405fe](https://github.com/yhagus/routerlm-oss/commit/38405fe4133a85bb74ca14f477a31fd16888d64c) feat(providers): include the hybrid AI labs in the Official Lab badge
  * [e21102c](https://github.com/yhagus/routerlm-oss/commit/e21102ce6419166abe58d7f47f5dc58ab75a6340) feat(providers): mark pure first-party labs with an Official Lab badge
* `upstream`
  * [72ebdb2](https://github.com/yhagus/routerlm-oss/commit/72ebdb29ce1ae19137765cfde4156b567d542f3c) feat(upstream): add the Google AI Plan Provider and browser OAuth sign-in
* `web`
  * [8ff71f4](https://github.com/yhagus/routerlm-oss/commit/8ff71f4649e7d29b52918a0eda83440e9b61f717) feat(web): add an OpenCode setup guide to the docs
  * [7024761](https://github.com/yhagus/routerlm-oss/commit/7024761faebd805d46bbb8338c0eaad1ff1d6299) feat(web): remove the dashboard/sign-in link from the docs
  * [bb4fa71](https://github.com/yhagus/routerlm-oss/commit/bb4fa71086ae23a0731eb83063b04b841f595cbb) feat(web): let Model Allowances target Model Groups, overlap and set priority

#### Bug fixes
* `api-keys`
  * [dfe8dff](https://github.com/yhagus/routerlm-oss/commit/dfe8dff35be1415b9a07efc5c825680b27b4964e) fix(api-keys): compare Model Allowance priority bounds in the mirror check
* `control-plane`
  * [91808c4](https://github.com/yhagus/routerlm-oss/commit/91808c41daf346d89eab4c604ba539ee3faf8082) fix(control-plane): allow Model Groups of allowances on Integration key create
* `web`
  * [34ae4c1](https://github.com/yhagus/routerlm-oss/commit/34ae4c1f81e90d73dfa43e743513a63633ed9390) fix(web): keep the first-call code panel inside the setup card

#### Refactors
* `api-keys`
  * [debb32c](https://github.com/yhagus/routerlm-oss/commit/debb32c5d60ef34cb8330628118c7b29bce8b471) refactor(api-keys): share Model Allowance update and delete across both APIs
  * [eebe827](https://github.com/yhagus/routerlm-oss/commit/eebe8277b65c58d87c65de66e72db342a5065d38) refactor(api-keys): name the unknown Model Group message once
* `web`
  * [76329a6](https://github.com/yhagus/routerlm-oss/commit/76329a63bab5fbaf754006e6215ac505b523dd2f) refactor(web): share Model Allowance target labels and the deleted group name

#### Docs
* `adr`
  * [4dfc1e5](https://github.com/yhagus/routerlm-oss/commit/4dfc1e56bdfd1659d35807863c785406d76b4c72) docs(adr): record Model Allowance overlap, plan naming and Google AI Plan

#### Tests
* `inference`
  * [5828d85](https://github.com/yhagus/routerlm-oss/commit/5828d854cfbb44c03da96129a5998d6dee907ada) test(inference): cover group order, upstream access and cache hits

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.2.0...v7.3.0

# v7.2.0 (2026-12-07)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations, and every new setting below is optional. The dashboard build and the Docker images behave as before unless you opt in – [0362efd](https://github.com/yhagus/routerlm-oss/commit/0362efdcb9f94964844641e5af0ca9360ee1763e)
* New optional setting `NUXT_PUBLIC_DOCS_URL` in `.env.example`, passed to the web container by `deploy/compose.yaml` and `deploy/stack.yaml`. When set, the dashboard sends its `/docs` and `/id/docs` pages to that site; unset, the dashboard serves the docs as before. If you keep your own copies of the deploy files, merge the change (ADR 0119) – [0362efd](https://github.com/yhagus/routerlm-oss/commit/0362efdcb9f94964844641e5af0ca9360ee1763e)
* The release workflow can deploy the docs site as a second Cloudflare Worker (`web/wrangler.docs.jsonc`) when the repository variable `CLOUDFLARE_DOCS_ROUTE` is set, before the dashboard. It only affects a deployment that sets the variable – [0362efd](https://github.com/yhagus/routerlm-oss/commit/0362efdcb9f94964844641e5af0ca9360ee1763e)

**Dashboard**
* The client docs can be built as a standalone site with clean URLs (`docs.example.com/errors`, `docs.example.com/id/errors`) by building the web app with `ROUTERLM_WEB_TARGET=docs`. The default dashboard build is unchanged. A docs-site build reads `NUXT_PUBLIC_DASHBOARD_URL` for its "Dashboard" link. The "Docs on their own host" section of `deploy/README.md` describes the setup – [0362efd](https://github.com/yhagus/routerlm-oss/commit/0362efdcb9f94964844641e5af0ca9360ee1763e)
* When the repository variable `NUXT_PUBLIC_DOCS_URL` is set, the release workflow writes a `_redirects` file so the dashboard's `/doc`, `/docs` and `/id/docs` answer with a 301 to the docs site – [0362efd](https://github.com/yhagus/routerlm-oss/commit/0362efdcb9f94964844641e5af0ca9360ee1763e)

#### Features
* `web`
  * [0362efd](https://github.com/yhagus/routerlm-oss/commit/0362efdcb9f94964844641e5af0ca9360ee1763e) feat(web): serve the client docs as their own site

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.1.0...v7.2.0

# v7.1.0 (2026-12-07)

#### Notable changes

**Upgrade**
* Two new migrations, both additive and not breaking: `20261205141227_ambiguous_dark_beast` creates the `api_key_allowances` table, and `20261205145558_mysterious_sir_ram` adds `model_allowance_id` and `model_allowance_label` columns and an index to `usage_logs`. The usual migrate step applies them, and v7.0.0 code keeps running on the new schema during a rolling deploy – [4a76f70](https://github.com/yhagus/routerlm-oss/commit/4a76f7059e07159383f438be5e38496ef9e482a6), [6a50d41](https://github.com/yhagus/routerlm-oss/commit/6a50d41f10cd833edc8e6dca4d0fa22c0d02fd89)
* Caddy's dashboard site now sends `/api/*` straight to admin instead of through the web container. Nothing to do if you use the release `deploy/Caddyfile`; if you keep your own copies of `deploy/Caddyfile`, `deploy/compose.yaml` or `docker-compose.yml`, merge the change – [9c8ce0e](https://github.com/yhagus/routerlm-oss/commit/9c8ce0e8439c5caab6d607109b70e53e46bcb8ab)
* New optional setting `WEB_REPLICAS` in `.env.example` (default 1), which works in both `deploy/compose.yaml` and `stack.yaml`. Set it to 0 to drop the web container when the dashboard's static files are served elsewhere, such as a CDN (ADR 0118). The new `deploy/README.md` compares Docker Compose, Docker Swarm and serving the dashboard from Cloudflare – [9c8ce0e](https://github.com/yhagus/routerlm-oss/commit/9c8ce0e8439c5caab6d607109b70e53e46bcb8ab), [2d0f58f](https://github.com/yhagus/routerlm-oss/commit/2d0f58fccd6affa526d528e7b6bfcb9caadaa68d)
* The release workflow can also deploy the dashboard as a Cloudflare Worker (`web/wrangler.jsonc`), gated by the repository variable `CLOUDFLARE_DEPLOY_ENABLED`. This is optional and only affects a deployment that sets the variable – [9c8ce0e](https://github.com/yhagus/routerlm-oss/commit/9c8ce0e8439c5caab6d607109b70e53e46bcb8ab)

**Model Allowances**
* New Model Allowances on API Keys (ADR 0116): a set of Models on one key with its own Spend Limit, Request Rate and Concurrency Limit, layered under the key's own limits. A key may have up to 20, and a Model sits in at most one. Both the Nest and the Rust chat engine enforce the spend limit, request rate and concurrency, so the Rust engine's exclusions list does not grow – [6a50d41](https://github.com/yhagus/routerlm-oss/commit/6a50d41f10cd833edc8e6dca4d0fa22c0d02fd89), [485fab2](https://github.com/yhagus/routerlm-oss/commit/485fab28a62adc3780a0c1274ed415a0b886f2cb), [2e213e0](https://github.com/yhagus/routerlm-oss/commit/2e213e0d2b2aa4fd3c8bee8afb7277c84859e3c9), [dcbfed8](https://github.com/yhagus/routerlm-oss/commit/dcbfed8a6e22b491a4ad032af46b6df27d37ad44)
* Model Allowances are managed per allowance over the control plane (HTTP and gRPC) and shown on keys, for dashboard keys and Integration keys alike. Requests that reach an allowance's limit are refused with 402 `model_allowance_spend_limit_reached` or a 429 with its own code, each naming the allowance. The client docs' Errors page (English and Indonesian) now lists both codes, `model_allowance_spend_limit_reached` (402) and `model_allowance_request_rate_exceeded` (429) – [9216531](https://github.com/yhagus/routerlm-oss/commit/921653108ce9b7e299a39c4f1af3ebf0befa51a9), [4a76f70](https://github.com/yhagus/routerlm-oss/commit/4a76f7059e07159383f438be5e38496ef9e482a6), [b245ef0](https://github.com/yhagus/routerlm-oss/commit/b245ef04833bc57225aeba78f588540e5385312f)
* `CreateModelAllowance` and `UpdateModelAllowance` take an opt-in `add_to_allowed_models` flag that appends the allowance's Models to the key's Allowed Models in the same transaction (ADR 0117). It is refused (409, or `FAILED_PRECONDITION` over gRPC) on a key allowed every Model – [0b9df94](https://github.com/yhagus/routerlm-oss/commit/0b9df9468e3d96166d20554643dc5a3208267380)
* Hardening after review: updates to a revoked key are refused, a malformed allowance id is answered as not found, and Integration key updates cannot drop a Model an allowance still holds – [37da8a1](https://github.com/yhagus/routerlm-oss/commit/37da8a1dad7e190f1ed2b04f6bbe669b752a3d01)
* Usage Logs keep a snapshot of the allowance id and label, and the usage list filters by Model Allowance – [fd536a7](https://github.com/yhagus/routerlm-oss/commit/fd536a7764dd853407a10510b0c50255ccec8d65), [5014a75](https://github.com/yhagus/routerlm-oss/commit/5014a75e6a0051121275e5730431c227b8440314)

**Dashboard**
* Setup is now a guided first-run wizard with a step rail: account, provider, API key and first call – [e69b4ee](https://github.com/yhagus/routerlm-oss/commit/e69b4ee58a1dd2b5de2c26e012221ae6611861aa)
* Model Allowances have their own dialog on the API Keys page, show on keys and in usage, and can add models the key does not list yet. When a key has to list its Models first, the dashboard offers to list every current Model before you add allowances – [5014a75](https://github.com/yhagus/routerlm-oss/commit/5014a75e6a0051121275e5730431c227b8440314), [71d8aa3](https://github.com/yhagus/routerlm-oss/commit/71d8aa38a47f4aadbb7adf1ad95fc56838d52bd9), [8f58b64](https://github.com/yhagus/routerlm-oss/commit/8f58b64883bebc0716f461860ecb30a7ef18ec05), [64b20f5](https://github.com/yhagus/routerlm-oss/commit/64b20f55d27a56c3ad1e3cb69d7561dc0da61d2b)
* Model pickers state "every Model" explicitly when nothing is selected, and a key's Allowed Models stay consistent when a Model Allowance is deleted – [696fbb3](https://github.com/yhagus/routerlm-oss/commit/696fbb3286ef55b688e597888285a68dbae3e2a2), [b468cf6](https://github.com/yhagus/routerlm-oss/commit/b468cf67aba947db7910255bae1206dea213a458)

**Other improvements**
* The demo seed now creates an Integration, customer keys and Model Allowances, including one that shows the deleted-Model marker – [f01b841](https://github.com/yhagus/routerlm-oss/commit/f01b8413d2abe6bca5a41cd95bc0a80bc4370dd4), [0500400](https://github.com/yhagus/routerlm-oss/commit/0500400f42e10b2af7bd072cc0ee677a2d840939)

#### Features
* `api-keys`
  * [4a76f70](https://github.com/yhagus/routerlm-oss/commit/4a76f7059e07159383f438be5e38496ef9e482a6) feat(api-keys): manage model allowances from the dashboard
* `chat-engine`
  * [dcbfed8](https://github.com/yhagus/routerlm-oss/commit/dcbfed8a6e22b491a4ad032af46b6df27d37ad44) feat(chat-engine): enforce Model Allowance request rate and concurrency
  * [485fab2](https://github.com/yhagus/routerlm-oss/commit/485fab28a62adc3780a0c1274ed415a0b886f2cb) feat(chat-engine): enforce model allowance spend limits in the rust engine
* `control-plane`
  * [9216531](https://github.com/yhagus/routerlm-oss/commit/921653108ce9b7e299a39c4f1af3ebf0befa51a9) feat(control-plane): manage model allowances and expose them on keys
* `control-plane,api-keys`
  * [0b9df94](https://github.com/yhagus/routerlm-oss/commit/0b9df9468e3d96166d20554643dc5a3208267380) feat(control-plane,api-keys): let a model allowance add its models
* `demo`
  * [0500400](https://github.com/yhagus/routerlm-oss/commit/0500400f42e10b2af7bd072cc0ee677a2d840939) feat(demo): show the deleted-Model marker on a seeded Model Allowance
  * [f01b841](https://github.com/yhagus/routerlm-oss/commit/f01b8413d2abe6bca5a41cd95bc0a80bc4370dd4) feat(demo): seed an Integration, customer keys and Model Allowances
* `deploy`
  * [9c8ce0e](https://github.com/yhagus/routerlm-oss/commit/9c8ce0e8439c5caab6d607109b70e53e46bcb8ab) feat(deploy): serve the dashboard from a cloudflare worker
* `inference`
  * [2e213e0](https://github.com/yhagus/routerlm-oss/commit/2e213e0d2b2aa4fd3c8bee8afb7277c84859e3c9) feat(inference): enforce Model Allowance request rate and concurrency
  * [6a50d41](https://github.com/yhagus/routerlm-oss/commit/6a50d41f10cd833edc8e6dca4d0fa22c0d02fd89) feat(inference): enforce model allowance spend limits
* `usage`
  * [fd536a7](https://github.com/yhagus/routerlm-oss/commit/fd536a7764dd853407a10510b0c50255ccec8d65) feat(usage): filter Usage Logs by Model Allowance
* `web`
  * [e69b4ee](https://github.com/yhagus/routerlm-oss/commit/e69b4ee58a1dd2b5de2c26e012221ae6611861aa) feat(web): turn setup into a guided first-run wizard
  * [64b20f5](https://github.com/yhagus/routerlm-oss/commit/64b20f55d27a56c3ad1e3cb69d7561dc0da61d2b) feat(web): offer to list every current model before adding allowances
  * [8f58b64](https://github.com/yhagus/routerlm-oss/commit/8f58b64883bebc0716f461860ecb30a7ef18ec05) feat(web): let a model allowance add models the key doesn't list
  * [71d8aa3](https://github.com/yhagus/routerlm-oss/commit/71d8aa38a47f4aadbb7adf1ad95fc56838d52bd9) feat(web): move model allowances into their own dialog
  * [5014a75](https://github.com/yhagus/routerlm-oss/commit/5014a75e6a0051121275e5730431c227b8440314) feat(web): manage and show Model Allowances on API Keys and usage

#### Bug fixes
* `control-plane,inference`
  * [37da8a1](https://github.com/yhagus/routerlm-oss/commit/37da8a1dad7e190f1ed2b04f6bbe669b752a3d01) fix(control-plane,inference): close model allowance review gaps
* `docs`
  * [b245ef0](https://github.com/yhagus/routerlm-oss/commit/b245ef04833bc57225aeba78f588540e5385312f) fix(docs): list the model allowance error codes
* `web`
  * [696fbb3](https://github.com/yhagus/routerlm-oss/commit/696fbb3286ef55b688e597888285a68dbae3e2a2) fix(web): show every-model access explicitly in model pickers
  * [b468cf6](https://github.com/yhagus/routerlm-oss/commit/b468cf67aba947db7910255bae1206dea213a458) fix(web): keep key Allowed Models consistent when a Model Allowance is deleted

#### Docs
* `adr`
  * [e894eb6](https://github.com/yhagus/routerlm-oss/commit/e894eb6c4034778b906634428f64fb2c6a74d367) docs(adr): refuse the allowance flag only on keys allowed every model
  * [da6baf1](https://github.com/yhagus/routerlm-oss/commit/da6baf1bfe932ddb140d4367bf1d1a1ec7dfde32) docs(adr): let a model allowance add its models by opt-in
  * [3656f05](https://github.com/yhagus/routerlm-oss/commit/3656f058ad54f36d10757211dbf656b87d78f177) docs(adr): record model allowances on api keys
* `agents`
  * [a9ecee5](https://github.com/yhagus/routerlm-oss/commit/a9ecee552ff6cc742d2e1dec0c32c34147c89ed0) docs(agents): point impeccable at the design context in web
* `deploy`
  * [2d0f58f](https://github.com/yhagus/routerlm-oss/commit/2d0f58fccd6affa526d528e7b6bfcb9caadaa68d) docs(deploy): add a guide to the deployment options

#### Tests
* `control-plane`
  * [c12aeb9](https://github.com/yhagus/routerlm-oss/commit/c12aeb9b5903f1e1587fa886470ea93821dec732) test(control-plane): cover model allowances and feed snapshot fields
* `inference`
  * [96de328](https://github.com/yhagus/routerlm-oss/commit/96de328031feaf4763cfca72d547faf5d4179337) test(inference): rate-check the images protocol on a real image model
  * [c0f7af5](https://github.com/yhagus/routerlm-oss/commit/c0f7af54ef865353e791a69da75c95e93bb503ac) test(inference): cover model allowance spend limits on both engines

#### Build and CI
* `compose`
  * [ac1d301](https://github.com/yhagus/routerlm-oss/commit/ac1d30171d917b8d5d9135658f74dc2f8ef1b14f) build(compose): persist only the dev postgres volume

#### Chores
* `claude`
  * [97dd025](https://github.com/yhagus/routerlm-oss/commit/97dd025ce0e8ff6698b2c7573db989e532f45f82) chore(claude): remove the run-dashboard skill
* `dev`
  * [08ed86d](https://github.com/yhagus/routerlm-oss/commit/08ed86d695a5ac0955e7426d2d01653539682237) chore(dev): give the dev postgres volume a fixed name

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v7.0.0...v7.1.0

# v7.0.0 (2026-12-05)

#### Notable changes

**Upgrade**
* Nothing to do if you keep Nest as the chat engine, which stays the default: no migrations (`drizzle/` has no new folder since v6.13.2), no required environment variables and no breaking API changes. The major version is the owner's choice for the Rust chat engine, not a breaking change; no commit carries a `BREAKING CHANGE` footer – [444662f](https://github.com/yhagus/routerlm-oss/commit/444662f8e985e0074b9fdd06c66583b2791b9b2d), [9120743](https://github.com/yhagus/routerlm-oss/commit/9120743f19a6b2addb12e7cd3c7ff3aa16ce9ff7)
* New optional setting `EXPERIMENTAL_CHAT_ENGINE` (`nest` by default, or `rust`); Caddy refuses to start on any other value. Opting in also needs the `rust-chat` compose profile (`COMPOSE_PROFILES=rust-chat`); on Swarm, set `CHAT_ENGINE_REPLICAS` (default 0) instead – [9120743](https://github.com/yhagus/routerlm-oss/commit/9120743f19a6b2addb12e7cd3c7ff3aa16ce9ff7), [cb24712](https://github.com/yhagus/routerlm-oss/commit/cb24712cc5fce139d2a473e95ceb4cdee4a2c879)
* The bundled `deploy/Caddyfile`, `deploy/compose.yaml`, `deploy/stack.yaml` and `docker-compose.yml` changed. If you keep your own copies, merge them: Caddy trusts a proxy's `X-Forwarded-*` headers only on the two loopback chat engine hops (ports 3100 and 3101), the public sites still trust none, and the engine's internal API (`/internal/chat-engine/*`) is never routed by Caddy, so it falls into the 404 catch-all – [9120743](https://github.com/yhagus/routerlm-oss/commit/9120743f19a6b2addb12e7cd3c7ff3aa16ce9ff7), [69b6318](https://github.com/yhagus/routerlm-oss/commit/69b63181dd78985707036b6f0c2a54371294bf60)
* The queue worker now publishes a snapshot of the chat configuration to Redis and consumes the chat engine's event stream. This runs whichever engine you choose, so deploy the worker with the release – [1073582](https://github.com/yhagus/routerlm-oss/commit/1073582246e737aeec82bd989598bc4716160594), [04824fd](https://github.com/yhagus/routerlm-oss/commit/04824fda19244f44095933da624ce270d8ef4b3b), [d1cb06f](https://github.com/yhagus/routerlm-oss/commit/d1cb06f9176b18fe22ca8baa3240ce015b7b1c32)
* The release workflow now builds and publishes a third image, `ghcr.io/yhagus/routerlm-chat-engine`, tagged with the release version; the release workflow refuses a tag that `chat-engine/Cargo.toml` disagrees with – [82c3aae](https://github.com/yhagus/routerlm-oss/commit/82c3aae1b5053f688f7ae1ecfac0df531297f715)

**Rust chat engine (experimental)**
* New experimental Rust chat engine, off by default. With `EXPERIMENTAL_CHAT_ENGINE=rust` it serves POST `/v1/chat/completions` (streamed and not), `/v1/messages` and `/v1/responses` in their own protocols, and reaches OpenAI, Anthropic and Responses upstreams. Caddy falls back to Nest while the engine is down, and re-sends a request a replica refuses with 503 `x-routerlm-chat-engine: not-ready` before it holds a snapshot – [444662f](https://github.com/yhagus/routerlm-oss/commit/444662f8e985e0074b9fdd06c66583b2791b9b2d), [e7e59c9](https://github.com/yhagus/routerlm-oss/commit/e7e59c9964e63931fde47ee1793f757b27a3d517), [2f8b3ff](https://github.com/yhagus/routerlm-oss/commit/2f8b3ff0b02caae1e2e4b2ed7ba7f916d6383a30), [459a403](https://github.com/yhagus/routerlm-oss/commit/459a403bcbe48a09fcb6ac4bba6eebc715b2f1ba), [9120743](https://github.com/yhagus/routerlm-oss/commit/9120743f19a6b2addb12e7cd3c7ff3aa16ce9ff7), [cb24712](https://github.com/yhagus/routerlm-oss/commit/cb24712cc5fce139d2a473e95ceb4cdee4a2c879), [69b6318](https://github.com/yhagus/routerlm-oss/commit/69b63181dd78985707036b6f0c2a54371294bf60), [08e6274](https://github.com/yhagus/routerlm-oss/commit/08e62741b39d3afdef994323d199e1a909e3e7a9)
* It follows Nest's behaviour: caller limits and the response cache, pricing windows, conversations kept on their provider account, OAuth Login accounts with tokens Nest refreshes, failed provider accounts rested with their failures recorded, private upstreams refused unless the setting allows them, and upstream headers sent in the order Bun's fetch sends – [83c43fc](https://github.com/yhagus/routerlm-oss/commit/83c43fce8b5cd18616475629a2763dd74dcd27b5), [f36cdf8](https://github.com/yhagus/routerlm-oss/commit/f36cdf8954b9932700bdb395b645d56721fd3066), [fd0becb](https://github.com/yhagus/routerlm-oss/commit/fd0becbdda8adfbc87bfc6219e2b4be389e8d5ee), [cb4505e](https://github.com/yhagus/routerlm-oss/commit/cb4505ef25d2894571dbaa2563678d0c147e9aa5), [66872ba](https://github.com/yhagus/routerlm-oss/commit/66872ba0ea7c80f1f37b459d8abb39d2cc962199), [8c452a1](https://github.com/yhagus/routerlm-oss/commit/8c452a16bfe709b63eb0c53886f8bcca7742cd94), [b79fcf9](https://github.com/yhagus/routerlm-oss/commit/b79fcf91c41c63e3ecd4f2f536f14092590db244), [4af45df](https://github.com/yhagus/routerlm-oss/commit/4af45dff606c763833ce80ed2ba916fc62e32e0e), [92acd6a](https://github.com/yhagus/routerlm-oss/commit/92acd6a28ddc90aeef11190cc79a54788453bc6b)
* Error behaviour is aligned with Nest: validation union issues and null bodies are reported as Nest does, caller limit errors map to Anthropic error types on `/v1/messages`, IPv4-mapped client addresses are recorded as plain IPv4, an early refusal's Usage Log is appended after the reply, and a poisoned refusal-count lock recovers instead of failing – [e2308a7](https://github.com/yhagus/routerlm-oss/commit/e2308a7c3d60bb2e4b63923839f6bdb6d6e0706e), [b0d3d0e](https://github.com/yhagus/routerlm-oss/commit/b0d3d0ec111ee15b6f94f641c6fecb762c320a18), [ed8cc1b](https://github.com/yhagus/routerlm-oss/commit/ed8cc1bbdb33439b34efd9c7d6298230be362d73), [4539d56](https://github.com/yhagus/routerlm-oss/commit/4539d560fe8b2bb5e50722f00188e77b2e27d2a8), [a20d7fc](https://github.com/yhagus/routerlm-oss/commit/a20d7fc695bf0708fb85169ba2dbdd33a0d3c945)
* Benchmark (README), same machine at 600 VUs: the Rust chat engine served 10,443 req/s with 0 failures at 80 MiB, against Nest's 6,761 req/s with 1.07% failing at 643 MiB – [8a5268c](https://github.com/yhagus/routerlm-oss/commit/8a5268c533e6401109ff050e35e66019b3a1a323), [6044599](https://github.com/yhagus/routerlm-oss/commit/60445998297413e067c871b9d516fcd1567fb241), [998d743](https://github.com/yhagus/routerlm-oss/commit/998d7432642b82880dc41d5c3afd13d313d877ce), [6a3c9d2](https://github.com/yhagus/routerlm-oss/commit/6a3c9d2cb03860a6c9ac7c6de30a61fbe6fe422c)

**Catalog**
* New Provider: FreePi, a Terms Risk Provider on its OpenAI-compatible Chat Completions endpoint, with 30 models. Its OAuth Login is a new `freepi` web connect flow: the dashboard shows the connect link and confirmation code, and the account asks for a new sign-in when FreePi's 90-day token expires, since there is no refresh token – [2d23930](https://github.com/yhagus/routerlm-oss/commit/2d23930cda923769962912335c2df1a8fb90a8ff)

#### Features
* `catalog`
  * [2d23930](https://github.com/yhagus/routerlm-oss/commit/2d23930cda923769962912335c2df1a8fb90a8ff) feat(catalog): add the freepi provider
* `chat-engine`
  * [4af45df](https://github.com/yhagus/routerlm-oss/commit/4af45dff606c763833ce80ed2ba916fc62e32e0e) feat(chat-engine): send upstream headers in the order bun fetch sends
  * [08e6274](https://github.com/yhagus/routerlm-oss/commit/08e62741b39d3afdef994323d199e1a909e3e7a9) feat(chat-engine): answer chat routes 503 not-ready before a snapshot
  * [f36cdf8](https://github.com/yhagus/routerlm-oss/commit/f36cdf8954b9932700bdb395b645d56721fd3066) feat(chat-engine): price requests in their pricing window like nest
  * [fd0becb](https://github.com/yhagus/routerlm-oss/commit/fd0becbdda8adfbc87bfc6219e2b4be389e8d5ee) feat(chat-engine): keep conversations on their provider account like nest
  * [cb4505e](https://github.com/yhagus/routerlm-oss/commit/cb4505ef25d2894571dbaa2563678d0c147e9aa5) feat(chat-engine): serve oauth login accounts with tokens nest refreshes
  * [b79fcf9](https://github.com/yhagus/routerlm-oss/commit/b79fcf91c41c63e3ecd4f2f536f14092590db244) feat(chat-engine): refuse private upstreams unless the setting allows them
  * [8c452a1](https://github.com/yhagus/routerlm-oss/commit/8c452a16bfe709b63eb0c53886f8bcca7742cd94) feat(chat-engine): rest failed provider accounts and record their failures
  * [459a403](https://github.com/yhagus/routerlm-oss/commit/459a403bcbe48a09fcb6ac4bba6eebc715b2f1ba) feat(chat-engine): serve /v1/messages and /v1/responses in their own protocols
  * [83c43fc](https://github.com/yhagus/routerlm-oss/commit/83c43fce8b5cd18616475629a2763dd74dcd27b5) feat(chat-engine): enforce caller limits and serve the response cache
  * [2f8b3ff](https://github.com/yhagus/routerlm-oss/commit/2f8b3ff0b02caae1e2e4b2ed7ba7f916d6383a30) feat(chat-engine): stream chat completions and reach anthropic and responses upstreams
  * [66872ba](https://github.com/yhagus/routerlm-oss/commit/66872ba0ea7c80f1f37b459d8abb39d2cc962199) feat(chat-engine): answer an oauth login's access token over the internal api
  * [d1cb06f](https://github.com/yhagus/routerlm-oss/commit/d1cb06f9176b18fe22ca8baa3240ce015b7b1c32) feat(chat-engine): apply provider account failure events once in the worker
  * [92acd6a](https://github.com/yhagus/routerlm-oss/commit/92acd6a28ddc90aeef11190cc79a54788453bc6b) feat(chat-engine): recompute a spend limit flag over the internal api
  * [e7e59c9](https://github.com/yhagus/routerlm-oss/commit/e7e59c9964e63931fde47ee1793f757b27a3d517) feat(chat-engine): serve non-streamed openai chat completions in rust
  * [04824fd](https://github.com/yhagus/routerlm-oss/commit/04824fda19244f44095933da624ce270d8ef4b3b) feat(chat-engine): consume chat engine events in the queue worker
  * [444662f](https://github.com/yhagus/routerlm-oss/commit/444662f8e985e0074b9fdd06c66583b2791b9b2d) feat(chat-engine): scaffold the rust chat engine with snapshot loading
* `deploy`
  * [69b6318](https://github.com/yhagus/routerlm-oss/commit/69b63181dd78985707036b6f0c2a54371294bf60) feat(deploy): re-send chat requests a not-ready engine replica refuses
  * [cb24712](https://github.com/yhagus/routerlm-oss/commit/cb24712cc5fce139d2a473e95ceb4cdee4a2c879) feat(deploy): route messages and responses to the rust chat engine
  * [9120743](https://github.com/yhagus/routerlm-oss/commit/9120743f19a6b2addb12e7cd3c7ff3aa16ce9ff7) feat(deploy): route chat completions to the rust chat engine behind a setting
* `snapshot`
  * [1073582](https://github.com/yhagus/routerlm-oss/commit/1073582246e737aeec82bd989598bc4716160594) feat(snapshot): publish the snapshot for the chat engine from the worker

#### Bug fixes
* `chat-engine`
  * [e2308a7](https://github.com/yhagus/routerlm-oss/commit/e2308a7c3d60bb2e4b63923839f6bdb6d6e0706e) fix(chat-engine): report zod union issues and crash on null like nest
  * [ed8cc1b](https://github.com/yhagus/routerlm-oss/commit/ed8cc1bbdb33439b34efd9c7d6298230be362d73) fix(chat-engine): record an ipv4-mapped socket address as plain ipv4
  * [a20d7fc](https://github.com/yhagus/routerlm-oss/commit/a20d7fc695bf0708fb85169ba2dbdd33a0d3c945) fix(chat-engine): recover a poisoned refusal count lock like credentials
  * [4539d56](https://github.com/yhagus/routerlm-oss/commit/4539d560fe8b2bb5e50722f00188e77b2e27d2a8) fix(chat-engine): append an early refusal's usage log after the reply
  * [b0d3d0e](https://github.com/yhagus/routerlm-oss/commit/b0d3d0ec111ee15b6f94f641c6fecb762c320a18) fix(chat-engine): map caller limit errors to anthropic error types

#### Refactors
* `chat-engine`
  * [98ba84d](https://github.com/yhagus/routerlm-oss/commit/98ba84df39a9e4e03c8ac7e24301b6cc2d7d6c7c) refactor(chat-engine): validate event payloads with schemas and one dispatch map
  * [2c491c7](https://github.com/yhagus/routerlm-oss/commit/2c491c7b3d298cd762e4a5734c648846f7112dc5) refactor(chat-engine): read bodies with to_bytes, move affinity record
  * [e7b852f](https://github.com/yhagus/routerlm-oss/commit/e7b852f0a8d1acfbcdc09cdbe0af278e8958ec87) refactor(chat-engine): remove every comment from the crate
  * [9c20c91](https://github.com/yhagus/routerlm-oss/commit/9c20c916e7e3423f3ae15f7d02cd7cff655dece9) refactor(chat-engine): mirror the nest published-snapshot model names
* `upstream`
  * [65a9beb](https://github.com/yhagus/routerlm-oss/commit/65a9beb789fd8a1b2eee70f2c79cd68d39d46223) refactor(upstream): tell oauth logins from api keys by credential kind
* `usage`
  * [0c7669f](https://github.com/yhagus/routerlm-oss/commit/0c7669f08bf1db0b9102ec7cbd108e419040b647) refactor(usage): provide one usage writer to the queue worker

#### Docs
* `adr`
  * [b9afb92](https://github.com/yhagus/routerlm-oss/commit/b9afb921478f6eb1996ce97791f3bbe2e6a53ce5) docs(adr): record where the rust chat engine departs from nest
  * [832c747](https://github.com/yhagus/routerlm-oss/commit/832c747072cb6d3b2dc5dde2a934349ceb39d6d9) docs(adr): record the experimental rust chat engine
* `chat-engine`
  * [0d7aebf](https://github.com/yhagus/routerlm-oss/commit/0d7aebfa726268e4908173dc92973067a48253a6) docs(chat-engine): add the nest porting map and the crate comment rule
  * [6adda9c](https://github.com/yhagus/routerlm-oss/commit/6adda9cbe3a2b99017d14dfbee8856ae393e7472) docs(chat-engine): drop the stale pricing window note
  * [7c6b30d](https://github.com/yhagus/routerlm-oss/commit/7c6b30d3d315657c082d7ed790921cfe30f670c4) docs(chat-engine): document the chat engine event stream
* `readme`
  * [6a3c9d2](https://github.com/yhagus/routerlm-oss/commit/6a3c9d2cb03860a6c9ac7c6de30a61fbe6fe422c) docs(readme): leave the vm and upstream out of the benchmark
  * [6044599](https://github.com/yhagus/routerlm-oss/commit/60445998297413e067c871b9d516fcd1567fb241) docs(readme): compare nest and rust chat engines on the same vm
  * [998d743](https://github.com/yhagus/routerlm-oss/commit/998d7432642b82880dc41d5c3afd13d313d877ce) docs(readme): state the docker vm the rust benchmark ran on
  * [8a5268c](https://github.com/yhagus/routerlm-oss/commit/8a5268c533e6401109ff050e35e66019b3a1a323) docs(readme): add the rust chat engine benchmark next to nest's

#### Tests
* `chat-engine`
  * [f18a559](https://github.com/yhagus/routerlm-oss/commit/f18a559704aefbf8eaf0251266702ba76e673e84) test(chat-engine): answer chat routes 503 not-ready before a snapshot
  * [59cc1a8](https://github.com/yhagus/routerlm-oss/commit/59cc1a89eec89aac4148e57920ad7779779fc44b) test(chat-engine): honour a trusted proxy's X-Forwarded-For on both engines
  * [dab4cbc](https://github.com/yhagus/routerlm-oss/commit/dab4cbcd98f0daf39849f1a70016749b6f855014) test(chat-engine): import isRustChatEngine from its own module
  * [586c00e](https://github.com/yhagus/routerlm-oss/commit/586c00eef6e019d95cb921b96fe68d9dab364715) test(chat-engine): pass 11 more chat feature test files on rust
  * [b0af7ae](https://github.com/yhagus/routerlm-oss/commit/b0af7aec4a8d346fe2942c8018c9f89e56073ece) test(chat-engine): run the zai, kimi code and workbuddy quota tests on rust
  * [d616477](https://github.com/yhagus/routerlm-oss/commit/d616477fc1b0798d8f3b6394a48c9aa4b7b5816d) test(chat-engine): run the caller limit tests on rust
  * [6d25e3f](https://github.com/yhagus/routerlm-oss/commit/6d25e3f2e5a61255ddd6e6771b7c3159ea45c0a0) test(chat-engine): run the cooldown and exhausted tests on rust
  * [4459b27](https://github.com/yhagus/routerlm-oss/commit/4459b27e38eecc1d87f7707e909e6c98aa9b5eb0) test(chat-engine): hold caller limits and the response cache across engines
  * [996d8c1](https://github.com/yhagus/routerlm-oss/commit/996d8c1e8d9b690d9960a6003f99df23870248bf) test(chat-engine): drain the engine event stream with the usage queue
  * [7d4d28b](https://github.com/yhagus/routerlm-oss/commit/7d4d28bdac09fbeeb8001d29fccab406a37dedb6) test(chat-engine): run messages-client upstream and caching files on rust
  * [e5ecb30](https://github.com/yhagus/routerlm-oss/commit/e5ecb30f741c098a7dd3de0d5a145bc1285e0ed3) test(chat-engine): run the response cache tests on rust
  * [ae7f67b](https://github.com/yhagus/routerlm-oss/commit/ae7f67b7e1fe183b880eea59ad8ee1aad5f61fd5) test(chat-engine): run the waiting requests api tests on rust
  * [c145edd](https://github.com/yhagus/routerlm-oss/commit/c145edd10fb29cfe00b6254643a6da1bc2c95b37) test(chat-engine): run clinepass, meta-ai and two usage files on rust
  * [a5db5fe](https://github.com/yhagus/routerlm-oss/commit/a5db5fe6d282a188a90cce6ede1948c3c7d3b85b) test(chat-engine): run chat completions, stream framing and token usage on rust
  * [a7a1a15](https://github.com/yhagus/routerlm-oss/commit/a7a1a1584d41daefd239ad3b84e77c7c9df8c4b2) test(chat-engine): read publishedAt from health and pass 12 files on rust
  * [89fd9c9](https://github.com/yhagus/routerlm-oss/commit/89fd9c932ff63a8b26f978345d817fec8ff46863) test(chat-engine): isolate the chat engine tests from stray usage jobs
  * [02548fc](https://github.com/yhagus/routerlm-oss/commit/02548fcbca67bc9a3420170ed4a243d6c85ba588) test(chat-engine): send chat feature tests to either engine
  * [fed6ccb](https://github.com/yhagus/routerlm-oss/commit/fed6ccbb74c53037bca1a6a98caf5133df4f4c4b) test(chat-engine): start readiness tests from an empty user table
  * [4efd9b7](https://github.com/yhagus/routerlm-oss/commit/4efd9b790640c0522e7797dd1e9d46c659ae6024) test(chat-engine): list the chat tests the engine does not pass yet
  * [0c72efe](https://github.com/yhagus/routerlm-oss/commit/0c72efe91d8c8cdc9a0511ee1f392ac18787f25a) test(chat-engine): start the engine binary from feature tests
* `error-captures`
  * [3db07c7](https://github.com/yhagus/routerlm-oss/commit/3db07c723eb134653e77f97b598e2227e1da025e) test(error-captures): cover a failed attempt while prompt capture is off
* `general`
  * [19505fa](https://github.com/yhagus/routerlm-oss/commit/19505fa489d1f5d53dc54b8aebe186d8de6b168f) test: build the chat engine once and print its output on failure
* `k6`
  * [7b0b320](https://github.com/yhagus/routerlm-oss/commit/7b0b320d8d5822e5901efbd01d5ff5dd863a8c8a) test(k6): step up load per chat engine until the chat node saturates
  * [956b7cb](https://github.com/yhagus/routerlm-oss/commit/956b7cb9244ec614e58e38c9179e34dbefa1aa0b) test(k6): let the suite send chat completions to the rust chat engine
* `queue`
  * [36536e7](https://github.com/yhagus/routerlm-oss/commit/36536e714e777534d9c99995c7fff696714ed5f0) test(queue): send redis-unreachable chat requests to nest directly
* `smoke`
  * [64a7f35](https://github.com/yhagus/routerlm-oss/commit/64a7f35b4058533cc023197ece2952a6dc5a18a6) test(smoke): check /v1/models reaches inference with the rust engine on
  * [1003c88](https://github.com/yhagus/routerlm-oss/commit/1003c887e032f39dc8028567feed36a087bfb7ef) test(smoke): check chat engine routing, fallback and the internal api
* `usage`
  * [cb222a8](https://github.com/yhagus/routerlm-oss/commit/cb222a8a1fe83ee8b5f76619bbb371325a13c995) test(usage): read queued usage logs through an engine-neutral helper

#### Build and CI
* `general`
  * [846127b](https://github.com/yhagus/routerlm-oss/commit/846127b257da02b4a1ec63b23374ec01659c9ff1) ci: share the test services between the backend and chat-engine jobs
  * [ea05e90](https://github.com/yhagus/routerlm-oss/commit/ea05e90ea215dcae38c82a0ca119f340fae0dac2) build: discover lua scripts for the mirror check instead of a table
  * [be4f2ee](https://github.com/yhagus/routerlm-oss/commit/be4f2ee4cf93b6b7a004f6442152cb5ac291ac30) build: add a sweep that drops passing files from the engine exclusions
  * [aa70d61](https://github.com/yhagus/routerlm-oss/commit/aa70d61ac383a582862c2bae7dce816dea3f3b55) build: lint root configs and fail test runs that run no tests
  * [6e8e60b](https://github.com/yhagus/routerlm-oss/commit/6e8e60b3d05d7f9c0901b9b51b6e9ca13f0b1b3f) build: add a check for comments in the chat engine crate
  * [0b183be](https://github.com/yhagus/routerlm-oss/commit/0b183be4646ef4771fb7f3d16d6ea155e0988b5c) build: fail the check when a chat path lua script differs in rust
  * [8d31314](https://github.com/yhagus/routerlm-oss/commit/8d31314d3d0e34cc7f38f00b823019ea083b1306) build: add a test:rust script that runs feature tests against the chat engine
  * [e4abf57](https://github.com/yhagus/routerlm-oss/commit/e4abf574f5c568fe4e8d38408661dc879727d30b) ci: build, lint and test the rust chat engine in a required job
* `release`
  * [82c3aae](https://github.com/yhagus/routerlm-oss/commit/82c3aae1b5053f688f7ae1ecfac0df531297f715) ci(release): build and publish the chat engine image

#### Chores
* `general`
  * [5d19830](https://github.com/yhagus/routerlm-oss/commit/5d1983065bdc47ef096bcc89ab79cf9b1dd5d55a) chore: keep the chat engine out of the backend image context
  * [dc0f409](https://github.com/yhagus/routerlm-oss/commit/dc0f409367b00173508c9fb4356ed6616e20ba30) chore: let every implementer edit the chat engine exclusion list

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.13.2...v7.0.0

# v6.13.2 (2026-12-04)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations, no new environment variables, config keys or breaking API changes. The new Prompt Capture Setting starts on, so an install keeps storing prompts in its Error Captures until an operator turns it off – [217636c](https://github.com/yhagus/routerlm-oss/commit/217636cca31e4bc5336445200e2359f65ce3325b)

**Error Captures**
* A new **Prompt Capture** Setting, on by default, decides whether an Error Capture keeps the prompts of the client request it stores. Turned off, the request body is written with its prompt-bearing fields emptied — `messages`, `input`, `instructions`, `system` and `prompt` — across every client Protocol and Model Kind, so no prompt reaches Postgres, while the Model, the parameters, the tools and the headers stay. It applies to new captures only, Playground included, and never rewrites captures already stored – [217636c](https://github.com/yhagus/routerlm-oss/commit/217636cca31e4bc5336445200e2359f65ce3325b)
* The Error Capture detail page's Body and Headers tabs each get a Raw | Formatted control, the Body tab says when prompts were not captured, and Copy copies whichever view is shown – [217636c](https://github.com/yhagus/routerlm-oss/commit/217636cca31e4bc5336445200e2359f65ce3325b)

#### Features
* `error-captures`
  * [217636c](https://github.com/yhagus/routerlm-oss/commit/217636cca31e4bc5336445200e2359f65ce3325b) feat(error-captures): capture without prompts and offer raw views

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.13.1...v6.13.2

# v6.13.1 (2026-12-04)

#### Notable changes

**Upgrade**
* Nothing to do: no migrations, no new environment variables, config keys or breaking API changes. The three new Providers seed themselves on the next `migrate` run, and an install that is already running keeps the Providers and Upstream Models it has – [3abf747](https://github.com/yhagus/routerlm-oss/commit/3abf7476fb6f3298b5bba3ac91c38ec7e5da4462), [9df75fd](https://github.com/yhagus/routerlm-oss/commit/9df75fdfe5279f5ebc5a382c9ce4e4df4dbf213e), [be58223](https://github.com/yhagus/routerlm-oss/commit/be582239e6abebcaf367ee7c744de96890425759)

**Catalog**
* New Provider: Amazon Bedrock, Amazon's model service, on the OpenAI-compatible Chat Completions and Responses endpoints that bedrock-runtime serves under `/openai/v1`, with the 36 models those endpoints reach and their on-demand prices. It ships Unverified, expects a long-term Bedrock API key, gives Priority and Flex their published tier prices, and leaves the Anthropic Messages route out because a Provider carries one auth style – [3abf747](https://github.com/yhagus/routerlm-oss/commit/3abf7476fb6f3298b5bba3ac91c38ec7e5da4462)
* New Provider: BytePlus, ByteDance's ModelArk, on Chat Completions, Responses and Anthropic Messages in ap-southeast-1, with its fifteen pay-per-token chat models, Fast and Flex tier prices, the DeepSeek V4.1 Flash off-peak window and prompt cache keys accepted for routing. It ships Unverified, and its Coding and Agent Plans are not usable for API traffic – [9df75fd](https://github.com/yhagus/routerlm-oss/commit/9df75fdfe5279f5ebc5a382c9ce4e4df4dbf213e)
* Upstream Models that models.dev lists and the Catalog was missing are shipped for the six Providers that serve them – [be58223](https://github.com/yhagus/routerlm-oss/commit/be582239e6abebcaf367ee7c744de96890425759)

**Dashboard**
* The Catalog Gaps toast, which interrupted every session with at most five models, becomes a Model Releases page: the whole models.dev snapshot for the shipped Providers, newest first, paginated and searchable by model or Provider, each model marked with whether the Catalog holds it. The navigation badge still counts the five newest models the Catalog does not hold – [f9a8500](https://github.com/yhagus/routerlm-oss/commit/f9a8500d16a21f3ea371aaa7cb0226d7a7d14504)

#### Features
* `catalog`
  * [9df75fd](https://github.com/yhagus/routerlm-oss/commit/9df75fdfe5279f5ebc5a382c9ce4e4df4dbf213e) feat(catalog): add byteplus provider
  * [f9a8500](https://github.com/yhagus/routerlm-oss/commit/f9a8500d16a21f3ea371aaa7cb0226d7a7d14504) feat(catalog): list the whole models.dev snapshot on a Model Releases page
  * [3abf747](https://github.com/yhagus/routerlm-oss/commit/3abf7476fb6f3298b5bba3ac91c38ec7e5da4462) feat(catalog): add amazon-bedrock provider
  * [be58223](https://github.com/yhagus/routerlm-oss/commit/be582239e6abebcaf367ee7c744de96890425759) feat(catalog): add the upstream models models.dev lists that the Catalog lacks

#### Bug fixes
* `web`
  * [2447aa2](https://github.com/yhagus/routerlm-oss/commit/2447aa28c039b1e7aeb1ef06905ee5a10d3095e8) fix(web): polish the Error Capture detail page

#### Docs
* `glossary`
  * [402d7a5](https://github.com/yhagus/routerlm-oss/commit/402d7a516c17662bd5c824c8028b8be56f38de7f) docs(glossary): drop realtime from Model Kind

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.13.0...v6.13.1

# v6.13.0 (2026-12-04)

#### Notable changes

**Upgrade**
* Run `docker compose pull`, then `docker compose up -d`. The `migrate` service applies two new migrations: one adds the nullable `usage_logs.metadata` column, and one ships WorkBuddy's Free and Pro Plans, its quota reader, the `11158` not-in-plan code and its Pro Only Plan Coverage to installs that already have WorkBuddy, moving WorkBuddy Provider Accounts set to None onto Auto. The two new Providers seed themselves on the same `migrate` run. Nothing is breaking, and there are no new environment variables, config keys or API changes – [7d0a1cd](https://github.com/yhagus/routerlm-oss/commit/7d0a1cd3269313643affbeed2924d44eb2fefbfc), [86c1e22](https://github.com/yhagus/routerlm-oss/commit/86c1e220851a1292f46e80b807bfa6841d3e000c), [4b69b67](https://github.com/yhagus/routerlm-oss/commit/4b69b6754ecd19ce417f705232289d3f02fe781c)

**Catalog**
* New Provider: River, a pay-as-you-go gateway on OpenAI chat completions and Responses at api.river.ai, with its eight published inference models and their per-million-token prices. Prefix caching is automatic, so no caching quirk is set – [86c1e22](https://github.com/yhagus/routerlm-oss/commit/86c1e220851a1292f46e80b807bfa6841d3e000c)
* New Provider: Hinoki, a pay-as-you-go offensive-security lab on OpenAI chat completions, Anthropic Messages and OpenAI Responses at inference.hinoki.security, with its one model, Hinoki Offensive One. Vision, tools, reasoning and structured output are verified live, and it is not flagged Terms Risk. Its Responses endpoint adds its own agent_email and search tools, and the model searches the web on its own at $15 per 1,000 searches, which no Catalog price holds, so Cost leaves it out – [4b69b67](https://github.com/yhagus/routerlm-oss/commit/4b69b6754ecd19ce417f705232289d3f02fe781c)
* WorkBuddy's Pro Only models ship with Pro Plan Coverage, and an operator sets a WorkBuddy Provider Account's Plan Choice; on Auto the account serves every model and the upstream's `11158` is the backstop – [7d0a1cd](https://github.com/yhagus/routerlm-oss/commit/7d0a1cd3269313643affbeed2924d44eb2fefbfc)

**Usage**
* A Usage Log keeps a Provider's own usage numbers in one flagged Usage Metadata column. WorkBuddy's reported Credit Cost shows as a "Credit cost: … credits" tooltip on the Usage Logs page, and Cost is never converted from credits – [7d0a1cd](https://github.com/yhagus/routerlm-oss/commit/7d0a1cd3269313643affbeed2924d44eb2fefbfc)

**Quota Meters**
* WorkBuddy is a Quota reader: it reads an account's monthly credit allowance, and the dashboard shows the credit packs behind the Credits aggregate in a breakdown dialog – [7d0a1cd](https://github.com/yhagus/routerlm-oss/commit/7d0a1cd3269313643affbeed2924d44eb2fefbfc)

#### Features
* `catalog`
  * [4b69b67](https://github.com/yhagus/routerlm-oss/commit/4b69b6754ecd19ce417f705232289d3f02fe781c) feat(catalog): add hinoki provider
  * [86c1e22](https://github.com/yhagus/routerlm-oss/commit/86c1e220851a1292f46e80b807bfa6841d3e000c) feat(catalog): add river provider
* `workbuddy`
  * [7d0a1cd](https://github.com/yhagus/routerlm-oss/commit/7d0a1cd3269313643affbeed2924d44eb2fefbfc) feat(workbuddy): add plan coverage and credit quota packs

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.12.4...v6.13.0

# v6.12.4 (2026-12-03)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.12.3. This is a dashboard-only formatting change – [590c030](https://github.com/yhagus/routerlm-oss/commit/590c0308450b502ceed768619dc442fc5232ac94)

**Dashboard**
* In the Usage summary, the Cache read card's hit rate note now shows two decimals, as in `99.00% hit rate`, instead of rounding to a whole percent – [590c030](https://github.com/yhagus/routerlm-oss/commit/590c0308450b502ceed768619dc442fc5232ac94)

#### Bug fixes
* `web`
  * [590c030](https://github.com/yhagus/routerlm-oss/commit/590c0308450b502ceed768619dc442fc5232ac94) fix(web): show the cache hit rate in the Usage summary with two decimals

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.12.3...v6.12.4

# v6.12.3 (2026-12-03)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations or API changes since v6.12.2, and the one new environment variable, `PUBLISH_ADDRESS`, is optional. Docker Compose users get the changes with the new `deploy/compose.yaml`. Swarm users get the new Caddyfile on the next `swarm-deploy.sh` run, because the Caddy config is named per version – [ad954e8](https://github.com/yhagus/routerlm-oss/commit/ad954e8555b5139841f860915a28c349fd09477e)

**Deployment**
* Caddy now sets global server timeouts of 15s for reading request headers (`read_header`) and 2m for idle keep-alive connections (`idle`), so clients that are slow to send headers or sit idle are closed. There is no body or write timeout, so uploads and streamed responses are unaffected. The change is in `deploy/Caddyfile` and in the Caddyfile inlined in `deploy/compose.yaml` – [ad954e8](https://github.com/yhagus/routerlm-oss/commit/ad954e8555b5139841f860915a28c349fd09477e)
* Compose has a new optional `PUBLISH_ADDRESS` setting in `.env`. Unset, Caddy's ports are published on every interface as before. Set it to `127.0.0.1` to keep them local when a reverse proxy on the same host fronts Caddy. `deploy/.env.example` documents it and notes that Docker's published ports bypass ufw and the INPUT chain – [ad954e8](https://github.com/yhagus/routerlm-oss/commit/ad954e8555b5139841f860915a28c349fd09477e)
* Swarm ignores host addresses for published ports, so `deploy/stack.yaml` gains a comment showing how to close the published ports to the public interface in the DOCKER-USER chain when a host reverse proxy fronts Caddy – [ad954e8](https://github.com/yhagus/routerlm-oss/commit/ad954e8555b5139841f860915a28c349fd09477e)

#### Chores
* `deploy`
  * [ad954e8](https://github.com/yhagus/routerlm-oss/commit/ad954e8555b5139841f860915a28c349fd09477e) chore(deploy): add caddy timeouts and an optional publish address

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.12.2...v6.12.3

# v6.12.2 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.12.1. This is a dashboard-only formatting change – [7772456](https://github.com/yhagus/routerlm-oss/commit/7772456e65d33a737e786c44764dfdc05b047e5c)

**Dashboard**
* In the Usage table, the Input column's cached note now shows the Cache read share with two decimals, as in `2,048 (43.17%)`, and a positive share that would round to zero shows `<0.01%`, so a small cache read no longer reads as no cache. The Output column's reasoning note uses the same format – [7772456](https://github.com/yhagus/routerlm-oss/commit/7772456e65d33a737e786c44764dfdc05b047e5c)

#### Bug fixes
* `web`
  * [7772456](https://github.com/yhagus/routerlm-oss/commit/7772456e65d33a737e786c44764dfdc05b047e5c) fix(web): show two decimals in the cached-input and reasoning share notes

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.12.1...v6.12.2

# v6.12.1 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.12.0. This is a dashboard-only copy change – [f534f01](https://github.com/yhagus/routerlm-oss/commit/f534f017f338be176a89eae5e5881c824be18509)

**Dashboard**
* The Requests card in the Usage summary no longer shows the failed count next to the success rate. The failure breakdown by Error Origin and the cancelled count stay in the card's tooltip – [f534f01](https://github.com/yhagus/routerlm-oss/commit/f534f017f338be176a89eae5e5881c824be18509)

#### Bug fixes
* `web`
  * [f534f01](https://github.com/yhagus/routerlm-oss/commit/f534f017f338be176a89eae5e5881c824be18509) fix(web): stop showing the failed count under Requests in the Usage summary

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.12.0...v6.12.1

# v6.12.0 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.11.4. The new query parameters on `GET /api/upstream-models` are all optional, so existing callers keep the full list – [bc12225](https://github.com/yhagus/routerlm-oss/commit/bc12225c9f7ccf37ff76f1f4d1bb07b6f29857cb)

**Dashboard**
* Adding a Route on a Model now searches Upstream Models as you type instead of scrolling one long list. The picker asks the API for matches on the Upstream Model id and name, and only lists Models of the Model's Kind – [bc12225](https://github.com/yhagus/routerlm-oss/commit/bc12225c9f7ccf37ff76f1f4d1bb07b6f29857cb), [d27c36d](https://github.com/yhagus/routerlm-oss/commit/d27c36df38f648338497b04a0887a9bd60157cf6)
* The Add Route dialog has an optional Provider field that narrows the search to one Provider, so a large catalog no longer buries the model you want. Changing the Provider clears the picked Upstream Model, and Add Route stays disabled until one is picked – [d27c36d](https://github.com/yhagus/routerlm-oss/commit/d27c36df38f648338497b04a0887a9bd60157cf6)
* Every DataTable filter popover now lays its fields out in two columns, so a page with many filters no longer needs a tall single-file menu. The popover is wider to fit the pairs and scrolls its fields when they outgrow the screen – [d80cf2f](https://github.com/yhagus/routerlm-oss/commit/d80cf2fbe62baf1707a3ecdf6c3fe50cecd224cd)
* The filter popover now always opens below the Filters button instead of flipping above it when space below is tight – [d80cf2f](https://github.com/yhagus/routerlm-oss/commit/d80cf2fbe62baf1707a3ecdf6c3fe50cecd224cd)

**API**
* `GET /api/upstream-models` accepts optional `providerId`, `kind`, `q` and `limit` filters. `q` matches the Upstream Model id or name case-insensitively, and `limit` is capped at 500. Without them the endpoint behaves as before – [bc12225](https://github.com/yhagus/routerlm-oss/commit/bc12225c9f7ccf37ff76f1f4d1bb07b6f29857cb)

#### Features
* `upstream`
  * [bc12225](https://github.com/yhagus/routerlm-oss/commit/bc12225c9f7ccf37ff76f1f4d1bb07b6f29857cb) feat(upstream): filter the Upstream Model list by Provider, Kind, text and limit
* `web`
  * [d27c36d](https://github.com/yhagus/routerlm-oss/commit/d27c36df38f648338497b04a0887a9bd60157cf6) feat(web): search Upstream Models remotely and filter by Provider when adding a Route

#### Bug fixes
* `web`
  * [d80cf2f](https://github.com/yhagus/routerlm-oss/commit/d80cf2fbe62baf1707a3ecdf6c3fe50cecd224cd) fix(web): lay out the DataTable filter popover in two columns and open it downward

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.11.4...v6.12.0

# v6.11.4 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.11.3. This is a dashboard-only layout change – [fc87b27](https://github.com/yhagus/routerlm-oss/commit/fc87b27c9033c8f43b0718c758260e412aafe792)

**Dashboard**
* The Usage Log detail page (`/usage/:id`) now groups its facts into four labelled columns: Routing, Tokens & cost, Timing & response and Client, with even spacing between them – [fc87b27](https://github.com/yhagus/routerlm-oss/commit/fc87b27c9033c8f43b0718c758260e412aafe792)
* On failed requests, the Error Origin and the Error Captures link now sit in a line under the page header. Error Origin is hidden when the request has none – [fc87b27](https://github.com/yhagus/routerlm-oss/commit/fc87b27c9033c8f43b0718c758260e412aafe792)
* The incomplete-usage warning now appears under Tokens & cost, next to the figures it qualifies – [fc87b27](https://github.com/yhagus/routerlm-oss/commit/fc87b27c9033c8f43b0718c758260e412aafe792)

#### Bug fixes
* `web`
  * [fc87b27](https://github.com/yhagus/routerlm-oss/commit/fc87b27c9033c8f43b0718c758260e412aafe792) fix(web): group Usage Log facts into labelled columns and even out spacing

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.11.3...v6.11.4

# v6.11.3 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.11.2. This is a dashboard-only fix – [31d4b7c](https://github.com/yhagus/routerlm-oss/commit/31d4b7cc3f38ddf4b53c6470bd03d453bc907a82)

**Dashboard**
* The Provider page no longer shows a false "No enabled Upstream Model: enable one before routing here." alert on the Accounts or Configuration tab. The alert and the Models tab count now wait for a models fetch that runs on every page visit and tab switch, so they render from real data instead of an unfetched list – [31d4b7c](https://github.com/yhagus/routerlm-oss/commit/31d4b7cc3f38ddf4b53c6470bd03d453bc907a82)

#### Bug fixes
* `web`
  * [31d4b7c](https://github.com/yhagus/routerlm-oss/commit/31d4b7cc3f38ddf4b53c6470bd03d453bc907a82) fix(web): fetch Provider hero data outside the tab and stop the false unroutable alert

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.11.2...v6.11.3

# v6.11.2 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.11.1. The percentages read the token counts the Usage Log API already returns – [56ca244](https://github.com/yhagus/routerlm-oss/commit/56ca24471e12cb23d12dea64289e942bfd91405b)

**Dashboard**
* In the Usage table's Input column, the cached note now shows the Cache read share of the request's total input tokens, as in `2,048 (43.2%)` instead of `2,048 cached`. The main number stays the uncached input, the note below stays the cached part, and a cache write still appends as `· 512 written` – [56ca244](https://github.com/yhagus/routerlm-oss/commit/56ca24471e12cb23d12dea64289e942bfd91405b)
* The Output column's reasoning note shows the reasoning share of the output tokens the same way, as in `1,200 (24.0%)` – [56ca244](https://github.com/yhagus/routerlm-oss/commit/56ca24471e12cb23d12dea64289e942bfd91405b)

#### Features
* `web`
  * [56ca244](https://github.com/yhagus/routerlm-oss/commit/56ca24471e12cb23d12dea64289e942bfd91405b) feat(web): show cache and reasoning token percentages in Usage

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.11.1...v6.11.2

# v6.11.1 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.11.0. The Stream column reads the `isStreamed` field the Usage Log API already returns – [d1a5ab3](https://github.com/yhagus/routerlm-oss/commit/d1a5ab3694a990a72fcfff03f7cd801fcfa57ec0)

**Dashboard**
* The Usage table has a new Stream column, between Cost and TPS, that shows a check when the request was streamed and an X when it was not. The API Key column is hidden by default, but a column choice already saved in your browser overrides that default – [d1a5ab3](https://github.com/yhagus/routerlm-oss/commit/d1a5ab3694a990a72fcfff03f7cd801fcfa57ec0)
* The auto refresh interval select is narrower, on the Usage page and on the integration usage panel – [d1a5ab3](https://github.com/yhagus/routerlm-oss/commit/d1a5ab3694a990a72fcfff03f7cd801fcfa57ec0)

#### Features
* `web`
  * [d1a5ab3](https://github.com/yhagus/routerlm-oss/commit/d1a5ab3694a990a72fcfff03f7cd801fcfa57ec0) feat(web): add a Stream column to Usage and narrow the auto refresh select

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.11.0...v6.11.1

# v6.11.0 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.10.2. The three new Providers are added by the Catalog seeder as new rows, and nothing existing is changed – [9e11c12](https://github.com/yhagus/routerlm-oss/commit/9e11c12529a37d65a8c19b4b3722f84b8502fcb5), [302dbeb](https://github.com/yhagus/routerlm-oss/commit/302dbebfc714638abe85301c36f10559bf63d2cd), [c2e4acb](https://github.com/yhagus/routerlm-oss/commit/c2e4acbdf7e317cb63eff3d28694d2dfe68df133)

**Providers and Catalog**
* Vibe Ways is a pay-as-you-go relay behind one prepaid USD balance, on the OpenAI chat, OpenAI Responses and Anthropic Messages endpoints, with the two Upstream Models its public catalog lists at their live platform prices. It ships Unverified, and a seller's later offer can cost more than the platform price shipped here – [302dbeb](https://github.com/yhagus/routerlm-oss/commit/302dbebfc714638abe85301c36f10559bf63d2cd)
* OpenDesign is a Subscription Provider on the OpenAI chat endpoint with the Free, Go, Go Plus, Go Pro and Go Max Plans, and the 13 Coding Plan models. Go, Go Plus, Go Pro and Go Max carry monthly model credits; Free has only a one-time credit and can call DeepSeek V4.1 Flash alone. It ships Unverified – [9e11c12](https://github.com/yhagus/routerlm-oss/commit/9e11c12529a37d65a8c19b4b3722f84b8502fcb5)
* Cent AI is a pay-as-you-go gateway on the OpenAI chat, OpenAI Responses and Anthropic Messages endpoints with all 43 chat models at its published per-token prices. Its prepaid balance, per-request minimum and 402 empty-balance answer are described in the Provider notes; image models and the daily `:free` event IDs are left out. It ships Unverified – [c2e4acb](https://github.com/yhagus/routerlm-oss/commit/c2e4acbdf7e317cb63eff3d28694d2dfe68df133)

#### Features
* `catalog`
  * [c2e4acb](https://github.com/yhagus/routerlm-oss/commit/c2e4acbdf7e317cb63eff3d28694d2dfe68df133) feat(catalog): add the Cent AI gateway
  * [302dbeb](https://github.com/yhagus/routerlm-oss/commit/302dbebfc714638abe85301c36f10559bf63d2cd) feat(catalog): add the Vibe Ways relay
  * [9e11c12](https://github.com/yhagus/routerlm-oss/commit/9e11c12529a37d65a8c19b4b3722f84b8502fcb5) feat(catalog): add the OpenDesign subscription gateway

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.10.2...v6.11.0

# v6.10.2 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.10.1. Existing Usage Logs are not backfilled, so rows recorded before this release keep their null cache read tokens – [28b2d10](https://github.com/yhagus/routerlm-oss/commit/28b2d1044899555e24aa7abf4c2dea2d565a9a1b)

**Inference**
* OpenAI Chat and OpenAI Responses upstreams that report input tokens but no cache field now record 0 cache read tokens instead of null. A cold start (nothing read from the cache) no longer marks the Usage Log incomplete. ADR 0047 is updated to match – [28b2d10](https://github.com/yhagus/routerlm-oss/commit/28b2d1044899555e24aa7abf4c2dea2d565a9a1b)

#### Bug fixes
* `inference`
  * [28b2d10](https://github.com/yhagus/routerlm-oss/commit/28b2d1044899555e24aa7abf4c2dea2d565a9a1b) fix(inference): count absent cache reads as zero when input is reported

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.10.1...v6.10.2

# v6.10.1 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.10.0; the release only changes the dashboard – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b), [11741f0](https://github.com/yhagus/routerlm-oss/commit/11741f092e5968c6f9ff2e423b7ba2745bb1e733)

**Dashboard**
* The Usage table refreshes itself. An auto refresh control next to Refresh has an on/off toggle and an interval picker (5s, 10s, 30s, 60s), on at 5s by default. Both choices are kept in the browser, and refreshing pauses while the tab is hidden and catches up when it is visible again – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b)
* The Usage table has a new TPS column (output speed) – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b)
* The Usage table hides the API Key, Upstream Model, Customer, Tier and Attempts columns by default. Turn them on in Columns; Reset in Columns returns to this default, and a layout you already saved is kept – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b)
* The Usage Time column reads DD/MM/YY, HH:mm:ss with the GMT offset, for example `02/12/26, 14:30:05 GMT+7` – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b)
* The Usage Status column shows only the status code. The error origin badge, Response Cache badge, Incomplete usage note and Error Captures link are no longer shown in that cell – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b)
* The Usage Model column shows the Model name, and the Model id moves to a hover tooltip. The Upstream Model column is narrower – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b)
* The Filters, Columns and Refresh buttons in every table toolbar are icon-only, with a tooltip naming each – [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b)
* The API Key form lays Spend Limit, Request Rate and Concurrency Limit out in one row of three. The Response Cache checkbox no longer has stray margin, and it sits with its hint in the options group – [11741f0](https://github.com/yhagus/routerlm-oss/commit/11741f092e5968c6f9ff2e423b7ba2745bb1e733)

#### Bug fixes
* `web`
  * [993c3e4](https://github.com/yhagus/routerlm-oss/commit/993c3e4a9c59a2a770318924bf5933bdcb5eec8b) fix(web): tune the Usage table columns, time format and auto refresh
  * [11741f0](https://github.com/yhagus/routerlm-oss/commit/11741f092e5968c6f9ff2e423b7ba2745bb1e733) fix(web): tidy the API Key form layout and checkbox alignment

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.10.0...v6.10.1

# v6.10.0 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables, config keys or API changes since v6.9.1; the release only changes the dashboard – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)

**Dashboard**
* The Model page is reshaped around use, traffic and Routes. The header shows a status line with Edit and a ⋯ menu (Disable, Delete). A "Use this model" panel lists the Model's published names, each copyable. A Traffic section shows per-Model usage totals with a range picker and a View in Usage link – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)
* Routes on the Model page are an ordered list with provider marks, account counts and capability chips, and one actions menu per Route. A blocked Route is dimmed and shows its reason – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)
* Parameter Policy and Prompt caching move into a collapsed Advanced section. Its summary says when no policy is set (requests pass through unchanged), and a one-line explanation covers Default, Forced and Cap – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)
* The usage summary band on the Usage, Integration and Model pages has shorter stat notes. The cancelled count, failed-by-origin, cache written and Time to First Token move to hover tooltips – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)
* The Integration Overview shows "No requests in this range yet." instead of a row of zeros when the range has no traffic – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)
* Fixed small provider marks rendering at the full 40px size, which made them overlap the text in Route lists – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)
* Fixed the "No group" badge, whose text was invisible – [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941)

#### Features
* `web`
  * [9fcfa14](https://github.com/yhagus/routerlm-oss/commit/9fcfa143513edfade2f6571d488135f8de5be941) feat(web): reshape the Model page around use, traffic and Routes

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.9.1...v6.10.0

# v6.9.1 (2026-12-02)

#### Notable changes

**Upgrade**
* Nothing to do: there are no new migrations, environment variables or config keys since v6.9.0 – [4047c97](https://github.com/yhagus/routerlm-oss/commit/4047c97dc0bba04349c106636d6eb2f9185f1797)

**Dashboard**
* The Provider page no longer shows a stale "No enabled Upstream Model: enable one before routing here." alert when it is opened after a Models tab was viewed earlier in the same session. Each visit starts with no tab data, so the alert and the tab counts wait for the tab that loads them – [4047c97](https://github.com/yhagus/routerlm-oss/commit/4047c97dc0bba04349c106636d6eb2f9185f1797)

#### Bug fixes
* `web`
  * [4047c97](https://github.com/yhagus/routerlm-oss/commit/4047c97dc0bba04349c106636d6eb2f9185f1797) fix(web): start the Provider page visit without stale tab data

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.9.0...v6.9.1

# v6.9.0 (2026-12-02)

#### Notable changes

**Upgrade**
* Run the new migration `20261201172804_mark_more_catalog_providers_verified`: the one-shot `migrate` service applies it on every `docker compose up`, or run `bun dist/migrate.js` (`bun run migrate:prod`) yourself; the app itself does not migrate on start. It marks the Catalog Providers Bitdeer AI, Experiential Labs, Fireworks AI, OpenRouter and OrcaRouter Verified, dated 2026-11-28. A Provider already Verified keeps its date, and one an operator created stays as it is – [c312128](https://github.com/yhagus/routerlm-oss/commit/c3121287dfc314fb3fbe05400335945c18fe6c29)
* Nothing else to do: no new environment variables, config keys or API changes – [c312128](https://github.com/yhagus/routerlm-oss/commit/c3121287dfc314fb3fbe05400335945c18fe6c29)

**Catalog**
* Bitdeer AI, Experiential Labs, Fireworks AI, OpenRouter and OrcaRouter now ship Verified, and their Catalog notes no longer say they ship Unverified – [c312128](https://github.com/yhagus/routerlm-oss/commit/c3121287dfc314fb3fbe05400335945c18fe6c29)

**Dashboard**
* The Providers page gains an Accounts filter beside Protocol and Status: All accounts (default), Available only (at least one ready Provider Account) and Unavailable only. It lives in the URL as `availability`, and a Provider with a mix of accounts counts as Available – [baf603c](https://github.com/yhagus/routerlm-oss/commit/baf603c3046c5485389a1add1f0f01b401c73a00)
* The Provider page's tabs now render lazily and fetch their own data on every navigation, in place of a Refresh button: Accounts fetches the Provider and its Provider Accounts, Models also fetches the Upstream Models, and Configuration just the Provider. The tab counts and the "can't take traffic" alert show only what is loaded – [63e94eb](https://github.com/yhagus/routerlm-oss/commit/63e94eb8fe1cc4f96972ce9c35691c3884faf2e4)
* The probe buttons on a Provider's Models tab now follow its Provider Accounts live: adding an account enables them without reloading the page. The Upstream Models page gets the same fix, and its Refresh also refreshes the Provider Accounts – [63e94eb](https://github.com/yhagus/routerlm-oss/commit/63e94eb8fe1cc4f96972ce9c35691c3884faf2e4)
* The Usage page moves the Served Model and Provider Account notes into hover tooltips on the Upstream Model and Provider cells ("Served model: …", "Account: …"), and the columns from Status to Attempts are centered – [7000f89](https://github.com/yhagus/routerlm-oss/commit/7000f89874791cf7ef8a09165d21eb05d7327adb)
* The setting that lets a Provider Account serve models outside its Plan is now worded "Allow out-of-plan usage (billed per token)" on the form, the account table and the probe dialog – [7a58d9c](https://github.com/yhagus/routerlm-oss/commit/7a58d9c2488e9a379f4bcf5438bd0f83446c453d)

#### Features
* `catalog`
  * [c312128](https://github.com/yhagus/routerlm-oss/commit/c3121287dfc314fb3fbe05400335945c18fe6c29) feat(catalog): mark Bitdeer AI, Experiential Labs, Fireworks AI, OpenRouter and OrcaRouter Verified
* `web`
  * [63e94eb](https://github.com/yhagus/routerlm-oss/commit/63e94eb8fe1cc4f96972ce9c35691c3884faf2e4) feat(web): render the Provider tabs lazily and fetch each tab fresh
  * [baf603c](https://github.com/yhagus/routerlm-oss/commit/baf603c3046c5485389a1add1f0f01b401c73a00) feat(web): filter Providers by account availability
  * [7000f89](https://github.com/yhagus/routerlm-oss/commit/7000f89874791cf7ef8a09165d21eb05d7327adb) feat(web): move the Usage notes into tooltips and center the metric columns

#### Chores
* `web`
  * [7a58d9c](https://github.com/yhagus/routerlm-oss/commit/7a58d9c2488e9a379f4bcf5438bd0f83446c453d) style(web): word out-of-plan usage on Provider Accounts

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.8.0...v6.9.0

# v6.8.0 (2026-11-30)

#### Notable changes

**Upgrade**
* Nothing to do on Docker Compose installs: there are no new migrations since v6.7.0, and no new environment variables or config keys for Compose – [896e263](https://github.com/yhagus/routerlm-oss/commit/896e263666259a05a4673dee080c220d0d52d133)
* The Caddy image in `docker-compose.yml` and `deploy/compose.yaml` moves from `caddy:2.10-alpine` to `caddy:2.11-alpine`; `docker compose pull && docker compose up -d` picks it up – [c3faa0d](https://github.com/yhagus/routerlm-oss/commit/c3faa0da53c4d40643832dd022c8eb694ee4faa4)
* Docker Swarm is new and optional. `stack.yaml` runs no Postgres, so set `DATABASE_URL` to your own server (it is required there); it needs images 6.0.0 or later – [896e263](https://github.com/yhagus/routerlm-oss/commit/896e263666259a05a4673dee080c220d0d52d133)
* This is the first release whose GitHub Release attaches `stack.yaml`, `Caddyfile` and `swarm-deploy.sh` (the v6.7.0 release lacked them) – [896e263](https://github.com/yhagus/routerlm-oss/commit/896e263666259a05a4673dee080c220d0d52d133), [f49a041](https://github.com/yhagus/routerlm-oss/commit/f49a041759f4f1cc178726ce106f5565350eaffc)

**Deployment**
* New Docker Swarm stack: `deploy/stack.yaml`, a `Caddyfile` and `swarm-deploy.sh` run RouterLM with zero-downtime rolling updates, replacing inference tasks one at a time. `deploy/.env.example` gains `DATABASE_URL`, `INFERENCE_REPLICAS` (use two or more to keep the gateway up during an upgrade) and `STACK_NAME`. Because the previous release runs on the new schema during a roll, migrations must stay compatible within a major (ADR 0108); the README has a Swarm section – [896e263](https://github.com/yhagus/routerlm-oss/commit/896e263666259a05a4673dee080c220d0d52d133)
* The Release workflow gains an optional `deploy` job that, for final releases and only when the repository variable `SWARM_DEPLOY_ENABLED` is `true`, connects over SSH to the maintainer's Swarm server and runs the forced command `deploy X.Y.Z`. It is off by default and forks and self-hosters are unaffected – [f49a041](https://github.com/yhagus/routerlm-oss/commit/f49a041759f4f1cc178726ce106f5565350eaffc)

**Dependencies**
* Dependencies are updated to the latest stable releases, including NestJS 12.6, BullMQ, ioredis 6.1, the OpenAI and Anthropic SDKs, and Bun 1.4.5 in CI, along with Caddy 2.11 – [c3faa0d](https://github.com/yhagus/routerlm-oss/commit/c3faa0da53c4d40643832dd022c8eb694ee4faa4)

**Other improvements**
* `bun run check` now fails when a migration folder that is part of a released tag changed, enforcing that released migrations are immutable (ADR 0109); contributors fix a released migration with a new one – [06c1dd0](https://github.com/yhagus/routerlm-oss/commit/06c1dd0a029e839da440dc17ccb8dd81c5069726)

#### Features
* `deploy`
  * [896e263](https://github.com/yhagus/routerlm-oss/commit/896e263666259a05a4673dee080c220d0d52d133) feat(deploy): add a docker swarm stack with zero-downtime rolling updates

#### Build and CI
* `deps`
  * [c3faa0d](https://github.com/yhagus/routerlm-oss/commit/c3faa0da53c4d40643832dd022c8eb694ee4faa4) build(deps): update dependencies, caddy and bun to the latest stable releases
* `general`
  * [06c1dd0](https://github.com/yhagus/routerlm-oss/commit/06c1dd0a029e839da440dc17ccb8dd81c5069726) ci: fail the check when a released migration changes
* `release`
  * [f49a041](https://github.com/yhagus/routerlm-oss/commit/f49a041759f4f1cc178726ce106f5565350eaffc) ci(release): deploy final releases to the swarm server over ssh

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.7.0...v6.8.0

# v6.7.0 (2026-11-29)

#### Notable changes

**Upgrade**
* Run the new migration `20261129135655_usage_log_served_model`: the one-shot `migrate` service applies it on every `docker compose up`, or run `bun dist/migrate.js` (`bun run migrate:prod`) yourself; the app itself does not migrate on start. It adds a nullable `served_model_name` column to `usage_logs`. Usage Logs written before it have no Served Model and stay empty – [52b2954](https://github.com/yhagus/routerlm-oss/commit/52b2954ae58cb52db6700e3aa7c66befcc027baf)
* Cost can change for some requests: Cost is now priced by the Served Model when it matches another Upstream Model of the same Provider, so a Provider that answers with a different model ID it also sells is billed at that model's prices, not the requested one's – [52b2954](https://github.com/yhagus/routerlm-oss/commit/52b2954ae58cb52db6700e3aa7c66befcc027baf)
* The new Fireworks Nexus Provider is added by the Catalog seeder as a new row; nothing existing is changed – [266907f](https://github.com/yhagus/routerlm-oss/commit/266907f13bba684dc52e67c6de84833c1ed2dc53), [e455bf6](https://github.com/yhagus/routerlm-oss/commit/e455bf678eadc26a2b0b59402451b5abacd227bd), [1efae70](https://github.com/yhagus/routerlm-oss/commit/1efae701ec6d6b71667bb77d94e00a6d94f9c93c)
* The usage list API gains `servedModelName` and `outputSpeed` fields and a `servedModelName` filter; existing fields are unchanged – [52b2954](https://github.com/yhagus/routerlm-oss/commit/52b2954ae58cb52db6700e3aa7c66befcc027baf), [6b1ad70](https://github.com/yhagus/routerlm-oss/commit/6b1ad7076bf3ebdcc56d42b499fdc8f988fae69a)

**Providers and Catalog**
* New Fireworks Nexus Subscription Provider with the Pro, Team and Enterprise Plans, on the OpenAI chat, Responses and Anthropic Messages endpoints. Every Plan has the Upstream Model `auto` (Nexus Auto, a router); Enterprise also has five pinned models: `kimi-k3`, `glm-5p3`, `glm-5p3-flash`, `deepseek-v4p1-flash` and `minimax-m3` – [266907f](https://github.com/yhagus/routerlm-oss/commit/266907f13bba684dc52e67c6de84833c1ed2dc53), [1efae70](https://github.com/yhagus/routerlm-oss/commit/1efae701ec6d6b71667bb77d94e00a6d94f9c93c)
* Fireworks Nexus is verified live on a Pro key and sends the prompt cache key. A Pro or Team account refused a pinned model (403 FORBIDDEN) passes the request to the next Provider Account without a Cooldown – [e455bf6](https://github.com/yhagus/routerlm-oss/commit/e455bf678eadc26a2b0b59402451b5abacd227bd), [1efae70](https://github.com/yhagus/routerlm-oss/commit/1efae701ec6d6b71667bb77d94e00a6d94f9c93c)
* `auto` is priced at kimi-k3's prices as a ceiling, but an `auto` turn is billed at the model that served it when that model is one of the pinned Upstream Models – [266907f](https://github.com/yhagus/routerlm-oss/commit/266907f13bba684dc52e67c6de84833c1ed2dc53), [52b2954](https://github.com/yhagus/routerlm-oss/commit/52b2954ae58cb52db6700e3aa7c66befcc027baf)

**Usage Log**
* The Usage Log records the Served Model, the model that actually answered as the Provider names it in its response, for every Provider, and Cost is priced by it – [52b2954](https://github.com/yhagus/routerlm-oss/commit/52b2954ae58cb52db6700e3aa7c66befcc027baf)
* The usage list API reports per-request output speed (`outputSpeed`) – [6b1ad70](https://github.com/yhagus/routerlm-oss/commit/6b1ad7076bf3ebdcc56d42b499fdc8f988fae69a)

**Dashboard**
* The Usage page shows the Served Model as a second line under the Upstream Model when they differ, and has a Served Model filter – [f9158d0](https://github.com/yhagus/routerlm-oss/commit/f9158d02be14ad03406e63299db1054cf969b56d)
* The Usage table is more compact: cache read and write sit under Input, the reasoning count under Output, Status shows only the code, Integration sits under Customer, and the API Key column no longer shows the Playground user's email – [f9158d0](https://github.com/yhagus/routerlm-oss/commit/f9158d02be14ad03406e63299db1054cf969b56d)
* "Time to First Token" is renamed TTFT with the output speed under it, the View button is icon-only, and a long Upstream Model is truncated with a tooltip – [f9158d0](https://github.com/yhagus/routerlm-oss/commit/f9158d02be14ad03406e63299db1054cf969b56d), [3bf86ce](https://github.com/yhagus/routerlm-oss/commit/3bf86ce51c19182f69ec82428c09916aca0d08b8)

**Docs**
* GLOSSARY defines Served Model and the router-as-Upstream-Model wording; the prompt caching research covers Fireworks Nexus, and the Fireworks Nexus Catalog notes describe Served Model pricing – [52b2954](https://github.com/yhagus/routerlm-oss/commit/52b2954ae58cb52db6700e3aa7c66befcc027baf), [266907f](https://github.com/yhagus/routerlm-oss/commit/266907f13bba684dc52e67c6de84833c1ed2dc53), [e455bf6](https://github.com/yhagus/routerlm-oss/commit/e455bf678eadc26a2b0b59402451b5abacd227bd), [3e3bf07](https://github.com/yhagus/routerlm-oss/commit/3e3bf07d7286e2bdec4f5e4336e8cfdbd724394f)

#### Features
* `catalog`
  * [1efae70](https://github.com/yhagus/routerlm-oss/commit/1efae701ec6d6b71667bb77d94e00a6d94f9c93c) feat(catalog): add the fireworks nexus enterprise plan and its pinned models
  * [e455bf6](https://github.com/yhagus/routerlm-oss/commit/e455bf678eadc26a2b0b59402451b5abacd227bd) feat(catalog): verify fireworks nexus and enable its prompt cache key
  * [266907f](https://github.com/yhagus/routerlm-oss/commit/266907f13bba684dc52e67c6de84833c1ed2dc53) feat(catalog): add fireworks nexus provider
* `general`
  * [6b1ad70](https://github.com/yhagus/routerlm-oss/commit/6b1ad7076bf3ebdcc56d42b499fdc8f988fae69a) feat: report output speed on each usage log
  * [52b2954](https://github.com/yhagus/routerlm-oss/commit/52b2954ae58cb52db6700e3aa7c66befcc027baf) feat: record the served model and price cost by it
* `web`
  * [f9158d0](https://github.com/yhagus/routerlm-oss/commit/f9158d02be14ad03406e63299db1054cf969b56d) feat(web): show the served model and compact the usage table

#### Docs
* `catalog`
  * [3e3bf07](https://github.com/yhagus/routerlm-oss/commit/3e3bf07d7286e2bdec4f5e4336e8cfdbd724394f) docs(catalog): describe served model pricing in the fireworks nexus notes

#### Chores
* `web`
  * [3bf86ce](https://github.com/yhagus/routerlm-oss/commit/3bf86ce51c19182f69ec82428c09916aca0d08b8) style(web): truncate the upstream model cell and drop the reasoning label

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.6.0...v6.7.0

# v6.6.0 (2026-11-29)

#### Notable changes

**Upgrade**
* Run the 2 new migrations; they apply on start: `20261128132550_concurrency_limits` and `20261129025218_response_cache` – [64c9131](https://github.com/yhagus/routerlm-oss/commit/64c91319b0bd85f4046f8de187414b745727a791), [3af736d](https://github.com/yhagus/routerlm-oss/commit/3af736d1faab4744e04090eceed858287b223862)
* `concurrency_limits` adds a nullable `concurrency_limit` to `api_keys` and `provider_accounts` (empty means no limit) and `usage_logs.slot_wait_ms` (default 0). Nothing is limited and nothing waits until an operator sets a limit – [64c9131](https://github.com/yhagus/routerlm-oss/commit/64c91319b0bd85f4046f8de187414b745727a791)
* `response_cache` adds `api_keys.response_cache` (default false) and `usage_logs.served_from_response_cache` (default false). Existing API Keys and Usage Logs stay off and unmarked – [3af736d](https://github.com/yhagus/routerlm-oss/commit/3af736d1faab4744e04090eceed858287b223862)
* Three new Settings: Affinity idle time (5 minutes to 7 days, 1 hour by default), Affinity grace (defaults to 0, so a full Provider Account is passed over at once as before) and Response Cache lifetime (60 seconds to 30 days, 24 hours by default). The Concurrency wait Setting (1 to 600 seconds, 60 by default) only matters once a Concurrency Limit is set – [64c9131](https://github.com/yhagus/routerlm-oss/commit/64c91319b0bd85f4046f8de187414b745727a791), [2d8e80c](https://github.com/yhagus/routerlm-oss/commit/2d8e80c103ad5eaed3632ee2476e4e55de5dc969), [4ffe8f3](https://github.com/yhagus/routerlm-oss/commit/4ffe8f34c37795a46decb8ada4eb0a82fa4bc9eb), [3af736d](https://github.com/yhagus/routerlm-oss/commit/3af736d1faab4744e04090eceed858287b223862)
* The Response Cache is off for every API Key until an operator turns it on for that key, so default behaviour does not change – [3af736d](https://github.com/yhagus/routerlm-oss/commit/3af736d1faab4744e04090eceed858287b223862), [bffd8f7](https://github.com/yhagus/routerlm-oss/commit/bffd8f7f4f6980cf55c8a0f5ff0fb7c87957a9d2)
* New content kept: with the Response Cache on, the gateway keeps encrypted answers in Redis (never in Postgres or its backups). It cannot read them without the same request sent again, and nothing is kept for API Keys without it. ADR 0107 amends ADR 0004: the gateway never stores content it can read, outside Error Captures – [3af736d](https://github.com/yhagus/routerlm-oss/commit/3af736d1faab4744e04090eceed858287b223862), [939d187](https://github.com/yhagus/routerlm-oss/commit/939d1876341be30bf6f4091955cbea15636ee284), [102d74f](https://github.com/yhagus/routerlm-oss/commit/102d74f2cffac5d8e29642536beaacc0ac7fd3b8)
* Fireworks AI and OpenRouter now send the per-Conversation prompt cache key (`acceptsPromptCacheKey` in their Catalog files). The Catalog seeder never updates existing Provider rows, so an existing install gets it only by editing the Provider on the Providers page; new installs get it from the Catalog – [faa06c2](https://github.com/yhagus/routerlm-oss/commit/faa06c273936de9b63cb6be7f289a68776362947), [19038e1](https://github.com/yhagus/routerlm-oss/commit/19038e19b5ebdea1c04a2576c38a13050293b660), [bdd7b16](https://github.com/yhagus/routerlm-oss/commit/bdd7b16d593a4574f5a431362e642a9717c40ce7)
* Provider Accounts that share a priority now form a Priority Tier and share clients by Affinity. Installs whose accounts all have distinct priorities see no change; if some already share a priority, their traffic starts spreading over them. Every request also makes one small Redis write to record its Affinity binding. Because the prompt cache key now follows the Conversation, not the API Key, every client's upstream cache key changes once on upgrade and caches start cold (inferred from ADR 0105 and the diff) – [2d8e80c](https://github.com/yhagus/routerlm-oss/commit/2d8e80c103ad5eaed3632ee2476e4e55de5dc969), [6bfa38e](https://github.com/yhagus/routerlm-oss/commit/6bfa38edd573bf76dde54de823f52b728def30b0)
* The control-plane API (proto and JSON) gains a Concurrency Limit field on Customer API Keys – [64c9131](https://github.com/yhagus/routerlm-oss/commit/64c91319b0bd85f4046f8de187414b745727a791)

**Concurrency Limits**
* An API Key or a Provider Account can have a Concurrency Limit, counted across all backend processes. A request past a limit waits for a slot, first come first served, and is refused with 429 and `Retry-After` only when the wait budget runs out. A Provider Account at its limit is passed over like one in Cooldown. While Redis is unreachable nothing waits and nothing is refused – [64c9131](https://github.com/yhagus/routerlm-oss/commit/64c91319b0bd85f4046f8de187414b745727a791)
* A new Waiting requests page lists requests waiting for a slot and who holds the slots; the Usage Log records the time spent waiting apart from upstream latency – [64c9131](https://github.com/yhagus/routerlm-oss/commit/64c91319b0bd85f4046f8de187414b745727a791)

**Affinity and prompt caching**
* Equal-priority Provider Accounts share clients by Affinity: each client stays on one account of its tier so it keeps hitting the same Provider prompt cache, and moves only on Cooldown or Exhausted. The read-only Affinities page lists the bindings – [2d8e80c](https://github.com/yhagus/routerlm-oss/commit/2d8e80c103ad5eaed3632ee2476e4e55de5dc969)
* Affinity and the prompt cache key now follow the Conversation rather than the API Key, recognised by a fingerprint of the system prompt, tools and first user message. Parallel subagents on one key spread over the tier, and the Affinities page shows one row per Conversation with a filter by API Key and Upstream Model – [6bfa38e](https://github.com/yhagus/routerlm-oss/commit/6bfa38edd573bf76dde54de823f52b728def30b0)
* Affinity grace: a request whose Affinity account is full waits up to the grace for a slot there before spilling to a cold account. The Settings page has a field for it – [4ffe8f3](https://github.com/yhagus/routerlm-oss/commit/4ffe8f34c37795a46decb8ada4eb0a82fa4bc9eb), [62a57d5](https://github.com/yhagus/routerlm-oss/commit/62a57d5ce2076f81f4606ce837154e06e261556d)
* The Affinities page and the usage summary show the Cache hit ratio, and the Affinities API exposes it per Conversation with a Broken cache flag. The ratio now counts all input (fresh, cache read and cache write) – [c2ed5a4](https://github.com/yhagus/routerlm-oss/commit/c2ed5a4fe1f95cd1fe9c1a0ba5811e28e58481c9), [62a57d5](https://github.com/yhagus/routerlm-oss/commit/62a57d5ce2076f81f4606ce837154e06e261556d), [102d74f](https://github.com/yhagus/routerlm-oss/commit/102d74f2cffac5d8e29642536beaacc0ac7fd3b8)
* Automatic cache breakpoints add a rolling marker on the previous turn, so each request reads the cache written by the one before it – [ec57d7d](https://github.com/yhagus/routerlm-oss/commit/ec57d7da03f079e8bcb7f2486f5f77eb965b90f6)
* OpenAI Codex sign-in accounts now receive the Conversation's prompt cache key as the `session-id` and `thread-id` headers, so Codex caching works across requests – [faa06c2](https://github.com/yhagus/routerlm-oss/commit/faa06c273936de9b63cb6be7f289a68776362947)

**Response Cache**
* An operator can turn on an opt-in Response Cache per API Key. It keeps complete non-streamed chat answers (never streams, other Model Kinds, errors or Playground requests), never crosses API Keys, and skips the lookup for `Cache-Control: no-cache`. Eligible requests get an `x-routerlm-response-cache` header of `hit`, `miss` or `bypass`. A hit costs 0, is marked on its Usage Log and takes no Provider Account slot or Quota Meter, but counts toward Request Rate and the Spend Limit check. Entries are cleared when the cache is turned off for the key, when the key is deleted and on request from the dashboard – [3af736d](https://github.com/yhagus/routerlm-oss/commit/3af736d1faab4744e04090eceed858287b223862), [9f32387](https://github.com/yhagus/routerlm-oss/commit/9f32387ca7e837c322bb428a1535129f7de754b4)
* The dashboard has the key switch, a clear button, a mark on Usage Logs served from the cache and the Response Cache lifetime Setting – [bffd8f7](https://github.com/yhagus/routerlm-oss/commit/bffd8f7f4f6980cf55c8a0f5ff0fb7c87957a9d2)
* Content keys are salted with the server secret, so Redis alone is not enough to test guessed prompts – [102d74f](https://github.com/yhagus/routerlm-oss/commit/102d74f2cffac5d8e29642536beaacc0ac7fd3b8)

**Providers and Catalog**
* The Catalog adds the Fireworks AI, OpenRouter, OrcaRouter, Experiential Labs and Bitdeer AI Providers, and the dashboard shows logos for Bitdeer, OrcaRouter and Experiential Labs. The seeder adds them on new installs and never changes existing rows – [19038e1](https://github.com/yhagus/routerlm-oss/commit/19038e19b5ebdea1c04a2576c38a13050293b660), [bdd7b16](https://github.com/yhagus/routerlm-oss/commit/bdd7b16d593a4574f5a431362e642a9717c40ce7), [e2fc48d](https://github.com/yhagus/routerlm-oss/commit/e2fc48d729cba913fa1064e385447473a522abdb), [fb19455](https://github.com/yhagus/routerlm-oss/commit/fb194556417c204d6c6340f1c518b2c5a522c31e), [35f1db2](https://github.com/yhagus/routerlm-oss/commit/35f1db22c8b5eaad41d972ebc6c310740764e906), [32b1098](https://github.com/yhagus/routerlm-oss/commit/32b10985f4e62cd71ca35d2721a36d5c726aa017)
* The Provider form is more compact and picks its logo inline – [def8fe5](https://github.com/yhagus/routerlm-oss/commit/def8fe5389f036fdcf05ad47fc0b12d0e99074d1)

**Dashboard**
* Multi-select filters can exclude values, and the choice is kept in the URL query – [4c188dc](https://github.com/yhagus/routerlm-oss/commit/4c188dcc3742a6659a1e178213f72a5fd43f3c67)
* Forms and empty states lose their helper and description text – [4b6af42](https://github.com/yhagus/routerlm-oss/commit/4b6af42284611b33e0c60680767e38fd40170294), [389acdf](https://github.com/yhagus/routerlm-oss/commit/389acdfb67f2f36cc0b7e4110279896804afd3d9)

**Other improvements**
* Docs: ADRs 0103 to 0107 and the caching and Affinity terms in GLOSSARY.md record these decisions – [401e900](https://github.com/yhagus/routerlm-oss/commit/401e90087b682176cae12c812f9757f64b38166d), [939d187](https://github.com/yhagus/routerlm-oss/commit/939d1876341be30bf6f4091955cbea15636ee284)

#### Features
* `affinities`
  * [c2ed5a4](https://github.com/yhagus/routerlm-oss/commit/c2ed5a4fe1f95cd1fe9c1a0ba5811e28e58481c9) feat(affinities): expose cache hit ratio and broken cache per conversation
* `catalog`
  * [19038e1](https://github.com/yhagus/routerlm-oss/commit/19038e19b5ebdea1c04a2576c38a13050293b660) feat(catalog): add fireworks ai provider
  * [bdd7b16](https://github.com/yhagus/routerlm-oss/commit/bdd7b16d593a4574f5a431362e642a9717c40ce7) feat(catalog): add openrouter provider
  * [e2fc48d](https://github.com/yhagus/routerlm-oss/commit/e2fc48d729cba913fa1064e385447473a522abdb) feat(catalog): add orcarouter provider
  * [fb19455](https://github.com/yhagus/routerlm-oss/commit/fb194556417c204d6c6340f1c518b2c5a522c31e) feat(catalog): add experiential labs provider
  * [35f1db2](https://github.com/yhagus/routerlm-oss/commit/35f1db22c8b5eaad41d972ebc6c310740764e906) feat(catalog): add bitdeer ai provider
* `general`
  * [3af736d](https://github.com/yhagus/routerlm-oss/commit/3af736d1faab4744e04090eceed858287b223862) feat: add an opt-in encrypted response cache per api key
  * [4ffe8f3](https://github.com/yhagus/routerlm-oss/commit/4ffe8f34c37795a46decb8ada4eb0a82fa4bc9eb) feat: wait the affinity grace for a full bound provider account
  * [6bfa38e](https://github.com/yhagus/routerlm-oss/commit/6bfa38edd573bf76dde54de823f52b728def30b0) feat: bind affinity and prompt cache key per conversation
  * [2d8e80c](https://github.com/yhagus/routerlm-oss/commit/2d8e80c103ad5eaed3632ee2476e4e55de5dc969) feat: share equal-priority provider accounts by client affinity
  * [64c9131](https://github.com/yhagus/routerlm-oss/commit/64c91319b0bd85f4046f8de187414b745727a791) feat: add concurrency limits and a waiting requests page
* `inference`
  * [ec57d7d](https://github.com/yhagus/routerlm-oss/commit/ec57d7da03f079e8bcb7f2486f5f77eb965b90f6) feat(inference): add a rolling cache breakpoint on the previous turn
* `web`
  * [bffd8f7](https://github.com/yhagus/routerlm-oss/commit/bffd8f7f4f6980cf55c8a0f5ff0fb7c87957a9d2) feat(web): add response cache controls, usage marks and lifetime setting
  * [62a57d5](https://github.com/yhagus/routerlm-oss/commit/62a57d5ce2076f81f4606ce837154e06e261556d) feat(web): show cache hit ratio, broken cache and affinity grace
  * [4c188dc](https://github.com/yhagus/routerlm-oss/commit/4c188dcc3742a6659a1e178213f72a5fd43f3c67) feat(web): let multi-select filters exclude values
  * [def8fe5](https://github.com/yhagus/routerlm-oss/commit/def8fe5389f036fdcf05ad47fc0b12d0e99074d1) feat(web): compact provider form with inline logo picker
  * [32b1098](https://github.com/yhagus/routerlm-oss/commit/32b10985f4e62cd71ca35d2721a36d5c726aa017) feat(web): add bitdeer, orcarouter and experiential labs provider logos

#### Bug fixes
* `general`
  * [102d74f](https://github.com/yhagus/routerlm-oss/commit/102d74f2cffac5d8e29642536beaacc0ac7fd3b8) fix: salt response cache content keys and count all input in the hit ratio
  * [faa06c2](https://github.com/yhagus/routerlm-oss/commit/faa06c273936de9b63cb6be7f289a68776362947) fix: send the conversation's prompt cache key as the codex session id

#### Docs
* `general`
  * [9f32387](https://github.com/yhagus/routerlm-oss/commit/9f32387ca7e837c322bb428a1535129f7de754b4) docs: scope the response cache to non-streamed chat
  * [939d187](https://github.com/yhagus/routerlm-oss/commit/939d1876341be30bf6f4091955cbea15636ee284) docs: add response cache adr
  * [401e900](https://github.com/yhagus/routerlm-oss/commit/401e90087b682176cae12c812f9757f64b38166d) docs: add affinity grace adr and caching glossary terms

#### Chores
* `web`
  * [389acdf](https://github.com/yhagus/routerlm-oss/commit/389acdfb67f2f36cc0b7e4110279896804afd3d9) style(web): remove helper text from empty states
  * [4b6af42](https://github.com/yhagus/routerlm-oss/commit/4b6af42284611b33e0c60680767e38fd40170294) style(web): remove helper and description text from forms

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.5.0...v6.6.0

# v6.5.0 (2026-11-28)

#### Notable changes

**Upgrade**
* Run the 5 new migrations; they apply on start: `20261127181248_mark_providers_verified`, `20261128043631_record_response_measurements`, `20261128063652_copy_user_email_onto_usage_logs`, `20261128070329_mark_catalog_providers_verified` and `20261128071822_model_display_name` – [b6ab76e](https://github.com/yhagus/routerlm-oss/commit/b6ab76eeece0af4969ac7f81c63e61bc70b6d077), [03627de](https://github.com/yhagus/routerlm-oss/commit/03627de894a72507229706bf2e58d11b8aeff7f1), [d4486f0](https://github.com/yhagus/routerlm-oss/commit/d4486f0e29d49a6f86a37b6b82bc575be1756848), [18e2722](https://github.com/yhagus/routerlm-oss/commit/18e272270cc67bcf60761eb2f528259db5291618), [6e0304a](https://github.com/yhagus/routerlm-oss/commit/6e0304a617f64c80e6b222f7abf3c9bfb2b1f0bb)
* `mark_catalog_providers_verified` marks existing Catalog Providers Verified once, on the day their Catalog file was checked. It only touches Providers that came from the Catalog and are still Unverified, so a Provider already Verified keeps its date and a Provider an operator created stays as it is. The two new Tencent TokenHub Providers are left out because their files opt out. The seeder never changes existing Providers, so an operator can unmark any of them afterwards and the choice sticks – [18e2722](https://github.com/yhagus/routerlm-oss/commit/18e272270cc67bcf60761eb2f528259db5291618)
* `mark_providers_verified` adds `providers.verified` (default off) and `providers.verified_at`, and marks the `tokenharbor` and `clinepass` Catalog Providers Verified – [b6ab76e](https://github.com/yhagus/routerlm-oss/commit/b6ab76eeece0af4969ac7f81c63e61bc70b6d077)
* `model_display_name` adds a nullable `models.display_name` column. Existing Models keep it empty and nothing changes for them until an operator sets one – [6e0304a](https://github.com/yhagus/routerlm-oss/commit/6e0304a617f64c80e6b222f7abf3c9bfb2b1f0bb)
* `record_response_measurements` adds columns to `usage_logs`: `finish_reason`, `max_output_tokens`, `reasoning_effort`, `thinking_budget_tokens`, `image_count`, `is_reasoning_streamed` (default false), `tool_count` and `tool_call_count` (default 0). `copy_user_email_onto_usage_logs` adds `usage_logs.user_email`. Existing Usage Logs keep these empty or at their defaults – [03627de](https://github.com/yhagus/routerlm-oss/commit/03627de894a72507229706bf2e58d11b8aeff7f1), [d4486f0](https://github.com/yhagus/routerlm-oss/commit/d4486f0e29d49a6f86a37b6b82bc575be1756848)
* New personal data kept: a Usage Log now stores a copy of the signing-in user's email (`usage_logs.user_email`) for Playground requests, so the usage pages no longer join the users table and the email stays after the user is deleted – [d4486f0](https://github.com/yhagus/routerlm-oss/commit/d4486f0e29d49a6f86a37b6b82bc575be1756848)
* Usage jobs queued by v6.4.0 or earlier and still waiting when the new version starts may lack fields the writer now requires and could land in the failed jobs. Let the usage queue drain before upgrading (inferred from the diff, not confirmed by a test of a real upgrade) – [571b0ea](https://github.com/yhagus/routerlm-oss/commit/571b0eae174b687d97365909042184ee7394f786)
* The control-plane API now fails loudly instead of returning an empty string when an Integration's API Key or Usage Log names no Customer. Keys and logs issued through an Integration always carry one, so nothing should change for healthy data – [cb6ee38](https://github.com/yhagus/routerlm-oss/commit/cb6ee38af6bbd43a475bbf11593b1c91c56b71bc)

**Providers and Catalog**
* A Provider has a Verified flag with the day it was confirmed, which an operator can set or unset in the API and the dashboard. It records a check and never changes routing. The Catalog ships Providers Verified unless their file opts out, and an operator's choice always wins over the Catalog – [b6ab76e](https://github.com/yhagus/routerlm-oss/commit/b6ab76eeece0af4969ac7f81c63e61bc70b6d077), [18e2722](https://github.com/yhagus/routerlm-oss/commit/18e272270cc67bcf60761eb2f528259db5291618), [772c703](https://github.com/yhagus/routerlm-oss/commit/772c7038643c6f0c90f0ccec965fa5d5bc225318)
* The Catalog adds two Tencent TokenHub Providers (international and token plan), shipped Unverified – [612113b](https://github.com/yhagus/routerlm-oss/commit/612113b0340e470a9c2e4775fc872bbe2ec12a5a)
* The dashboard marks verified Providers by name and the API Key form is reworked – [4e70fa7](https://github.com/yhagus/routerlm-oss/commit/4e70fa7a8e989d529b42324e09cef1e0960f8fd3)

**Models and routing**
* A Model can have an optional display name, shown in the dashboard lists, pickers and usage pages and returned by the Models API. Clients still call the Model by its name – [6e0304a](https://github.com/yhagus/routerlm-oss/commit/6e0304a617f64c80e6b222f7abf3c9bfb2b1f0bb)
* A parameter policy can set a default thinking budget beside its cap, and the dashboard form has a field for it – [0197f0f](https://github.com/yhagus/routerlm-oss/commit/0197f0f921908cf6f565b57dc43032532dcacf9a), [097aca9](https://github.com/yhagus/routerlm-oss/commit/097aca9bf60a7c9140880a18a066c11e55b384ed)

**Usage**
* Usage Logs record the finish reason, the limits and parameters actually sent upstream (max output tokens, reasoning effort, thinking budget, tool and image counts), whether reasoning was streamed, and output speed. Each protocol records what it really sends, and the summary adds output speed – [03627de](https://github.com/yhagus/routerlm-oss/commit/03627de894a72507229706bf2e58d11b8aeff7f1), [ad2a5d7](https://github.com/yhagus/routerlm-oss/commit/ad2a5d7407ba5295a0f1e2eb1d6cddd670064651)
* Usage Log rows returned by the API carry the served-by names (Provider, Provider Account and Model), and the usage pages show them with output speed and the response measurements – [9dd7a1f](https://github.com/yhagus/routerlm-oss/commit/9dd7a1fc26f5ed30c4a34221ba0af293bf4f9980), [108d868](https://github.com/yhagus/routerlm-oss/commit/108d8687a84ac1c5eaf2314c9e5f74ca9174a13a)
* Each attempt now records the HTTP status the upstream actually answered with – [278f63f](https://github.com/yhagus/routerlm-oss/commit/278f63fdcb10fd32a3a16919a5744d1807ad0a3f)
* Demo data seeds thinking budgets on requests served over Anthropic – [33199b7](https://github.com/yhagus/routerlm-oss/commit/33199b7c6d18ef84bb4353fccb3ab5d245671f12)

**Other improvements**
* Streaming responses are parsed through a single schema path, for OpenAI-style and Anthropic events alike, which cuts per-event work – [31ba65a](https://github.com/yhagus/routerlm-oss/commit/31ba65a06f6e424510bb786d0469ab38e02bc8e9), [7bf9ff5](https://github.com/yhagus/routerlm-oss/commit/7bf9ff5cec48dba66f48d2385367c171fc2e30a8)
* Background work (usage writes and similar) is tracked in one provider and the gateway waits for it on shutdown, up to a bounded time – [080b123](https://github.com/yhagus/routerlm-oss/commit/080b123bdc917ace5801f955a969433773b7e64b)
* The dashboard's loading screen fades out without renaming Nuxt's element – [e3a6bad](https://github.com/yhagus/routerlm-oss/commit/e3a6bad9a76718e91a2ac5b76a681b0abf592e25)

#### Features
* `catalog`
  * [18e2722](https://github.com/yhagus/routerlm-oss/commit/18e272270cc67bcf60761eb2f528259db5291618) feat(catalog): ship catalog providers verified unless their file opts out
  * [612113b](https://github.com/yhagus/routerlm-oss/commit/612113b0340e470a9c2e4775fc872bbe2ec12a5a) feat(catalog): add tencent tokenhub providers
* `providers`
  * [b6ab76e](https://github.com/yhagus/routerlm-oss/commit/b6ab76eeece0af4969ac7f81c63e61bc70b6d077) feat(providers): add a verified flag operators can set
* `routing`
  * [6e0304a](https://github.com/yhagus/routerlm-oss/commit/6e0304a617f64c80e6b222f7abf3c9bfb2b1f0bb) feat(routing): add an optional display name to models
  * [0197f0f](https://github.com/yhagus/routerlm-oss/commit/0197f0f921908cf6f565b57dc43032532dcacf9a) feat(routing): let parameter policies default the thinking budget (#57)
* `usage`
  * [9dd7a1f](https://github.com/yhagus/routerlm-oss/commit/9dd7a1fc26f5ed30c4a34221ba0af293bf4f9980) feat(usage): return served-by names on usage log rows (#61)
  * [03627de](https://github.com/yhagus/routerlm-oss/commit/03627de894a72507229706bf2e58d11b8aeff7f1) feat(usage): record finish reason, sent limits and output speed (#60)
* `web`
  * [108d868](https://github.com/yhagus/routerlm-oss/commit/108d8687a84ac1c5eaf2314c9e5f74ca9174a13a) feat(web): show served-by names, output speed and response measurements on usage (#61)
  * [097aca9](https://github.com/yhagus/routerlm-oss/commit/097aca9bf60a7c9140880a18a066c11e55b384ed) feat(web): set a default thinking budget beside its cap (#57)
  * [772c703](https://github.com/yhagus/routerlm-oss/commit/772c7038643c6f0c90f0ccec965fa5d5bc225318) feat(web): show and toggle the verified flag on providers

#### Bug fixes
* `demo`
  * [33199b7](https://github.com/yhagus/routerlm-oss/commit/33199b7c6d18ef84bb4353fccb3ab5d245671f12) fix(demo): seed thinking budgets on anthropic-served demo requests (#60)
* `usage`
  * [d4486f0](https://github.com/yhagus/routerlm-oss/commit/d4486f0e29d49a6f86a37b6b82bc575be1756848) fix(usage): copy the user's email onto usage logs instead of joining users (#61)
  * [ad2a5d7](https://github.com/yhagus/routerlm-oss/commit/ad2a5d7407ba5295a0f1e2eb1d6cddd670064651) fix(usage): record the parameters each protocol actually sends (#60)
  * [278f63f](https://github.com/yhagus/routerlm-oss/commit/278f63fdcb10fd32a3a16919a5744d1807ad0a3f) fix(usage): record the upstream status an attempt answered with (#101)
* `web`
  * [e3a6bad](https://github.com/yhagus/routerlm-oss/commit/e3a6bad9a76718e91a2ac5b76a681b0abf592e25) fix(web): fade the spa loader without renaming nuxt's element (#110)

#### Performance
* `inference`
  * [7bf9ff5](https://github.com/yhagus/routerlm-oss/commit/7bf9ff5cec48dba66f48d2385367c171fc2e30a8) perf(inference): parse anthropic stream events through one schema path (#100)
  * [31ba65a](https://github.com/yhagus/routerlm-oss/commit/31ba65a06f6e424510bb786d0469ab38e02bc8e9) perf(inference): parse stream events through one schema path (#100)

#### Refactors
* `control-plane`
  * [cb6ee38](https://github.com/yhagus/routerlm-oss/commit/cb6ee38af6bbd43a475bbf11593b1c91c56b71bc) refactor(control-plane): require customer ids on integration keys (#106)
* `libs`
  * [080b123](https://github.com/yhagus/routerlm-oss/commit/080b123bdc917ace5801f955a969433773b7e64b) refactor(libs): track background work in a provider with a bounded shutdown wait (#107)
* `settings`
  * [a14fd90](https://github.com/yhagus/routerlm-oss/commit/a14fd90b554e8ac76af3c47e71f1e02e2a89c3cf) refactor(settings): declare each setting's schema in its definition (#103)
* `snapshot`
  * [4488d88](https://github.com/yhagus/routerlm-oss/commit/4488d883a612c30f3ce7d445cffde1b7e0472ce4) refactor(snapshot): read settings through queries (#105)
  * [929ab2e](https://github.com/yhagus/routerlm-oss/commit/929ab2eba0b6a06da15a5f278a1854da8073bdfb) refactor(snapshot): inject the settings store without a module cycle (#105)
* `usage`
  * [571b0ea](https://github.com/yhagus/routerlm-oss/commit/571b0eae174b687d97365909042184ee7394f786) refactor(usage): require fields old usage jobs lacked (#104)
* `web`
  * [c140096](https://github.com/yhagus/routerlm-oss/commit/c140096edf384601c3b22b2bfc9b7e164be92394) refactor(web): drop the mirror marker comments (#111)

#### Docs
* `glossary`
  * [e8f4451](https://github.com/yhagus/routerlm-oss/commit/e8f44511f12d803acd5ba96bbd89f9447a93d365) docs(glossary): note the other finish reason

#### Tests
* `general`
  * [e4b358e](https://github.com/yhagus/routerlm-oss/commit/e4b358e17fc1779b40e23803a6ccca4843e1a1f3) test: wait for scheduled and polling jobs before truncating (#107)
  * [eabd7bc](https://github.com/yhagus/routerlm-oss/commit/eabd7bc9700afd36369e665b54a370d9cec80e80) test: wait for the snapshot subscriber's first connection (#107)
  * [ad2a122](https://github.com/yhagus/routerlm-oss/commit/ad2a1224269bdefafc6f262abb15047dbf9e1c02) test: wait for all background work before truncating (#107)
  * [63a25a7](https://github.com/yhagus/routerlm-oss/commit/63a25a711e0e94c338961dd0d0c42cf0b1969b6e) test: await quota readings instead of retrying truncates (#107)
* `k6`
  * [43f4508](https://github.com/yhagus/routerlm-oss/commit/43f450812e3aa9bad3ba12e4c026085bff7635f5) test(k6): read benchmark limits from compose and the gateway (#108)

#### Build and CI
* `general`
  * [7026489](https://github.com/yhagus/routerlm-oss/commit/702648943bf63cfc0ccf162b25aeacf41e52248b) build: declare web mirrors in code instead of comments (#111)

#### Chores
* `general`
  * [c7addff](https://github.com/yhagus/routerlm-oss/commit/c7addff1d54d9381c0eb5bda08e39be5a8de43e0) chore: stop ignoring the deleted legacy directory (#22)
* `web`
  * [4e70fa7](https://github.com/yhagus/routerlm-oss/commit/4e70fa7a8e989d529b42324e09cef1e0960f8fd3) style(web): mark verified providers by name and rework the api key form

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.4.0...v6.5.0

# v6.4.0 (2026-11-27)

#### Notable changes

**Upgrade**
* Run the 3 new migrations; they apply on start: `20261126192916_model_groups`, `20261126194021_allowed_model_groups` and `20261127030054_direct_upstream_access` – [f3b6817](https://github.com/yhagus/routerlm-oss/commit/f3b6817ed155c7b79232edd50b28e7f7c0698611), [ea08bbb](https://github.com/yhagus/routerlm-oss/commit/ea08bbb8c33465711b394037f7d8fec83ee5ee50), [3bf4565](https://github.com/yhagus/routerlm-oss/commit/3bf456532970ca9b275cf09fd92decae9bf74519)
* **Breaking:** `upstream` is now a reserved Model Group slug (it belongs to Direct Upstream Access, ADR 0102). `20261127030054_direct_upstream_access` fails, and so does the upgrade, if a Model Group with the slug `upstream` exists. Rename that Model Group before upgrading, then tell its clients the new names – [3bf4565](https://github.com/yhagus/routerlm-oss/commit/3bf456532970ca9b275cf09fd92decae9bf74519)
* Existing Models belong to no Model Group until they are edited, and editing a Model now requires at least one Model Group (ADR 0101). A Model keeps answering to its bare name – [f3b6817](https://github.com/yhagus/routerlm-oss/commit/f3b6817ed155c7b79232edd50b28e7f7c0698611)
* **Breaking:** Model names can no longer contain `/` when a Model is created or edited, because `/` now separates the Model Group from the name. Existing names are not rewritten – [f3b6817](https://github.com/yhagus/routerlm-oss/commit/f3b6817ed155c7b79232edd50b28e7f7c0698611)
* New tables `model_groups` and `model_group_members`, and new columns `api_keys.allowed_model_group_ids` and `integrations.allowed_model_group_ids` (default empty), `api_keys.direct_upstream_access` and `integrations.direct_upstream_access` (default off, so no key gains access). Usage Logs gain `requested_model_name` – [f3b6817](https://github.com/yhagus/routerlm-oss/commit/f3b6817ed155c7b79232edd50b28e7f7c0698611), [ea08bbb](https://github.com/yhagus/routerlm-oss/commit/ea08bbb8c33465711b394037f7d8fec83ee5ee50), [3bf4565](https://github.com/yhagus/routerlm-oss/commit/3bf456532970ca9b275cf09fd92decae9bf74519)
* Control-plane gRPC proto: new `direct_upstream_access` fields on the Customer API Key messages and on the Integration. The change is additive, so existing control-plane clients keep working – [3bf4565](https://github.com/yhagus/routerlm-oss/commit/3bf456532970ca9b275cf09fd92decae9bf74519)
* New personal data kept: none

**Model Groups**
* A Model can belong to one or more Model Groups, each with a name and a slug. Clients see the Model once per group as `<slug>/<model name>` in `/v1/models`, and the bare name still reaches the same Model. A group only names Models and never changes routing – [f3b6817](https://github.com/yhagus/routerlm-oss/commit/f3b6817ed155c7b79232edd50b28e7f7c0698611)
* The dashboard gets a Groups page to create, edit and delete Model Groups, the Models pages stack Models by group, and the Playground model pickers follow the groups – [3824f91](https://github.com/yhagus/routerlm-oss/commit/3824f91ccf77e07266e4c70955897321f716bae3)
* An API Key or Integration can be allowed a whole Model Group instead of its Models one by one, in the API, the snapshot and the dashboard forms – [ea08bbb](https://github.com/yhagus/routerlm-oss/commit/ea08bbb8c33465711b394037f7d8fec83ee5ee50), [3a5fd92](https://github.com/yhagus/routerlm-oss/commit/3a5fd929ae80db06ac080f5b54fd939579d2566d)

**Direct Upstream Access**
* An API Key or Integration can be granted Direct Upstream Access, off by default, to call any usable Upstream Model as `upstream/<provider slug>/<upstream model name>` with no Model in between. It never widens or narrows the key's allowed Models and Model Groups, and its requests count against the key's Spend Limit and Request Rate – [3bf4565](https://github.com/yhagus/routerlm-oss/commit/3bf456532970ca9b275cf09fd92decae9bf74519)
* Keys with it list those Upstream Models in `/v1/models`. A Customer key has it only when its Integration does – [3bf4565](https://github.com/yhagus/routerlm-oss/commit/3bf456532970ca9b275cf09fd92decae9bf74519)
* The API Key and Integration dialogs get a checkbox for it – [c7ce195](https://github.com/yhagus/routerlm-oss/commit/c7ce1954a91665ded16ec88215475f8a17183434)

#### Features
* `api-keys`
  * [3bf4565](https://github.com/yhagus/routerlm-oss/commit/3bf456532970ca9b275cf09fd92decae9bf74519) feat(api-keys): let api keys reach upstream models directly
  * [ea08bbb](https://github.com/yhagus/routerlm-oss/commit/ea08bbb8c33465711b394037f7d8fec83ee5ee50) feat(api-keys): allow api keys and integrations whole model groups
* `routing`
  * [f3b6817](https://github.com/yhagus/routerlm-oss/commit/f3b6817ed155c7b79232edd50b28e7f7c0698611) feat(routing): add model groups and publish models as group/name
* `web`
  * [c7ce195](https://github.com/yhagus/routerlm-oss/commit/c7ce1954a91665ded16ec88215475f8a17183434) feat(web): toggle direct upstream access on api keys and integrations
  * [3a5fd92](https://github.com/yhagus/routerlm-oss/commit/3a5fd929ae80db06ac080f5b54fd939579d2566d) feat(web): allow groups on api keys and integrations
  * [3824f91](https://github.com/yhagus/routerlm-oss/commit/3824f91ccf77e07266e4c70955897321f716bae3) feat(web): add groups page and stack models by group

#### Refactors
* `web`
  * [99ca281](https://github.com/yhagus/routerlm-oss/commit/99ca281318e0ed314d2e097ee7c6d59908a8986d) refactor(web): rename stacked upstream model rows from group to stack

#### Docs
* `routing`
  * [20f5239](https://github.com/yhagus/routerlm-oss/commit/20f52391355d41f818f11f279261a9e17ea9caa2) docs(routing): add direct upstream access as upstream/provider/name
  * [4724c8f](https://github.com/yhagus/routerlm-oss/commit/4724c8f92af43b8aa6453ae3a9b53b465c5c25d7) docs(routing): add model groups that publish models as group/name

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.3.0...v6.4.0

# v6.3.0 (2026-11-27)

#### Notable changes

**Upgrade**
* Run the 9 new data and schema migrations; they apply on start. Nothing blocks them and no operator input is needed – [ebfc429](https://github.com/yhagus/routerlm-oss/commit/ebfc429f1dc1afc8455fc4b7c81af104504c47ad), [52a4604](https://github.com/yhagus/routerlm-oss/commit/52a4604c59ffb833b1160008f8ee1a28d2297d9f), [a553904](https://github.com/yhagus/routerlm-oss/commit/a5539044a297eb4cc699f848fa13842f52c11549), [6b9bffe](https://github.com/yhagus/routerlm-oss/commit/6b9bffef85bbefdc12d85c270123f15094a4be17), [2ae2ce4](https://github.com/yhagus/routerlm-oss/commit/2ae2ce40949a8fc081cc9772576d1cbb78e84f9c), [cfd4d73](https://github.com/yhagus/routerlm-oss/commit/cfd4d73a0afa629ced90ef702c065aff41ad3fcc), [01bcbd3](https://github.com/yhagus/routerlm-oss/commit/01bcbd307f8bac00b3599ba4be266624d05fdbaa)
* The seven Providers `alibaba-token-plan`, `clinepass`, `meta-ai`, `minimax-m-plan`, `tokenrouter-com`, `xiaomi-mimo-token-plan` and `zai-coding-plan` lose their Terms Risk flag on every existing install (ADR 0099: Terms Risk now marks only Providers the gateway uses by posing as their own client). They become usable by default; if you relied on the flag to keep one off, disable that Provider yourself after upgrading – [cfd4d73](https://github.com/yhagus/routerlm-oss/commit/cfd4d73a0afa629ced90ef702c065aff41ad3fcc)
* The shipped Plan lists are filled in for existing installs: TokenHarbor, OpenAI Codex, OpenCode Go, Kimi Code, MiniMax M Plan, Z.ai Coding Plan, Alibaba Token Plan and Xiaomi MiMo Token Plan get their Plans, and TokenHarbor also gets its plan reader and its `model_not_in_plan` error code. Each update skips a Provider where an operator already set a plan reader, a Plan list or not-in-plan codes – [01bcbd3](https://github.com/yhagus/routerlm-oss/commit/01bcbd307f8bac00b3599ba4be266624d05fdbaa), [6b9bffe](https://github.com/yhagus/routerlm-oss/commit/6b9bffef85bbefdc12d85c270123f15094a4be17), [2ae2ce4](https://github.com/yhagus/routerlm-oss/commit/2ae2ce40949a8fc081cc9772576d1cbb78e84f9c)
* New columns: `provider_accounts.plan_choice` (default `auto`, so every Provider Account keeps reading its Plan from the Provider), `plan_checked_at` and `pays_beyond_plan` (default off), `providers.plans`, `allows_no_plan` and `plan_reader`, `upstream_models.plan_coverage`, `plan_coverage_checked_at` and `protocols`, and `upstream_protocol` on Usage Logs and Error Captures. `provider_accounts.oauth_plan_type` is renamed `plan`, and the Dashboard API field `oauthPlanType` is now `plan` – [a553904](https://github.com/yhagus/routerlm-oss/commit/a5539044a297eb4cc699f848fa13842f52c11549), [01bcbd3](https://github.com/yhagus/routerlm-oss/commit/01bcbd307f8bac00b3599ba4be266624d05fdbaa), [6b9bffe](https://github.com/yhagus/routerlm-oss/commit/6b9bffef85bbefdc12d85c270123f15094a4be17), [52a4604](https://github.com/yhagus/routerlm-oss/commit/52a4604c59ffb833b1160008f8ee1a28d2297d9f)
* Docker Compose installs: the single `backend` container is split into `inference` and `admin` roles behind Caddy, the edge proxy that is now the only service on the host ports. Upgrade with `docker compose pull && docker compose up -d --remove-orphans` to drop the old `backend` container; the compose network is recreated with a fixed subnet. A reverse proxy of your own must now point at Caddy's ports 3000 and 3001, or be replaced by Caddy with hostnames – [762b494](https://github.com/yhagus/routerlm-oss/commit/762b49405b67b0f9ef7d50febfe7ecb3e00e12fc)
* New env variables, all optional: `BACKEND_ROLE` (`all`, `inference` or `admin`; default `all`), and for Compose `ROUTERLM_API_ADDRESS`, `ROUTERLM_DASHBOARD_ADDRESS`, `INFERENCE_PROCESSES`, `ADMIN_PROCESSES`, `ROUTERLM_SUBNET`, `HTTP_PORT` and `HTTPS_PORT`. In Compose, `BACKEND_PROCESSES` and `TRUST_PROXY` are replaced by `INFERENCE_PROCESSES`, `ADMIN_PROCESSES` and the subnet. Set `ROUTERLM_API_ADDRESS` and `ROUTERLM_DASHBOARD_ADDRESS` to hostnames for HTTPS, and `WEB_ORIGIN` and `NUXT_PUBLIC_GATEWAY_URL` to match – [762b494](https://github.com/yhagus/routerlm-oss/commit/762b49405b67b0f9ef7d50febfe7ecb3e00e12fc)
* The split TokenRouter.com Providers were added and replaced by one Provider (`tokenrouter-com`) within this range, so no released install has them and there is nothing to delete – [1c3de4c](https://github.com/yhagus/routerlm-oss/commit/1c3de4c9bbf9b994fc7f1553ed858c8eed6534ef), [52a4604](https://github.com/yhagus/routerlm-oss/commit/52a4604c59ffb833b1160008f8ee1a28d2297d9f)
* New personal data kept: none. Usage Resets of Codex accounts are stored in a new `usage_resets` table with the Provider's raw grant payload – [ebfc429](https://github.com/yhagus/routerlm-oss/commit/ebfc429f1dc1afc8455fc4b7c81af104504c47ad)

**Plans**
* Operators choose a Plan per Provider Account (the Plan Choice): Auto, one of the Plans the Provider sells, or None where the Provider also charges per token – [01bcbd3](https://github.com/yhagus/routerlm-oss/commit/01bcbd307f8bac00b3599ba4be266624d05fdbaa), [60bf760](https://github.com/yhagus/routerlm-oss/commit/60bf7609d633bc3ace58dfbf70c4a4987bdfead4), [8d371f7](https://github.com/yhagus/routerlm-oss/commit/8d371f79af1c1ed98f526e85149863e8d02e2487)
* The gateway reads the Plan of a TokenHarbor Provider Account and the Plan Coverage of its Upstream Models live from the Provider, on a schedule and when an account is added – [ab2fc62](https://github.com/yhagus/routerlm-oss/commit/ab2fc6229f054c534295467ff7ad1cabf199af67), [4ac104c](https://github.com/yhagus/routerlm-oss/commit/4ac104c30caf693e6dc9fc55240aafbfa68728f3)
* A Provider Account serves only the Upstream Models its Plan covers, and the gateway falls back to another route on `model_not_in_plan`. An operator can let an account pay per token beyond its Plan (Pays beyond plan) – [2ae2ce4](https://github.com/yhagus/routerlm-oss/commit/2ae2ce40949a8fc081cc9772576d1cbb78e84f9c), [93f9041](https://github.com/yhagus/routerlm-oss/commit/93f9041a3e41cc39e3b9124be1a44e9722daf7d8), [a553904](https://github.com/yhagus/routerlm-oss/commit/a5539044a297eb4cc699f848fa13842f52c11549)
* The dashboard shows Plans, Plan Coverage and Pays beyond plan on Provider Accounts, Upstream Models and the probe dialog – [21d9934](https://github.com/yhagus/routerlm-oss/commit/21d9934e9da10c21cdbd645ece93be6359fb8e2a)

**Usage Resets**
* Codex Provider Accounts store their Usage Resets and an operator can spend one from the dashboard; a retry of a spend reuses its idempotency key, and OpenAI Codex is now listed among the Quota readers – [ebfc429](https://github.com/yhagus/routerlm-oss/commit/ebfc429f1dc1afc8455fc4b7c81af104504c47ad), [b045868](https://github.com/yhagus/routerlm-oss/commit/b045868e3c08ee61762e461da5becf91bf8beb0f), [842df9f](https://github.com/yhagus/routerlm-oss/commit/842df9fc32066c2fa22013faacf3e35995947264), [b199aef](https://github.com/yhagus/routerlm-oss/commit/b199aef297c874fe7071b186178e9ee59f7e817a), [102306a](https://github.com/yhagus/routerlm-oss/commit/102306a1b55d8d3cede9c592033be47376c3103f)

**Catalog**
* New Providers: TokenHarbor and TokenRouter.com, plus TokenRouter.io – [e7de715](https://github.com/yhagus/routerlm-oss/commit/e7de7155e031a9c36adf091885b1cb2c40fb23c8), [1c3de4c](https://github.com/yhagus/routerlm-oss/commit/1c3de4c9bbf9b994fc7f1553ed858c8eed6534ef)
* Providers can name a plan reader – [6b9bffe](https://github.com/yhagus/routerlm-oss/commit/6b9bffef85bbefdc12d85c270123f15094a4be17)
* Terms Risk is flagged only where the gateway poses as a client; seven Providers ship unflagged – [cfd4d73](https://github.com/yhagus/routerlm-oss/commit/cfd4d73a0afa629ced90ef702c065aff41ad3fcc)
* An Upstream Model names the Provider endpoints (protocols) it supports, and Usage Logs and Error Captures record the upstream protocol used – [52a4604](https://github.com/yhagus/routerlm-oss/commit/52a4604c59ffb833b1160008f8ee1a28d2297d9f)

**Deploy**
* Inference and admin run as separate backend roles behind Caddy, so dashboard work no longer competes with Customer traffic; Caddy serves HTTPS with its own certificates when given hostnames – [762b494](https://github.com/yhagus/routerlm-oss/commit/762b49405b67b0f9ef7d50febfe7ecb3e00e12fc)

**Dashboard**
* Provider endpoints show one icon per kind, with its protocols on hover – [3ddb883](https://github.com/yhagus/routerlm-oss/commit/3ddb8833f1fc99e17e9253befb25b0fa9f573882)
* TokenHarbor and TokenRouter provider logos – [6f8920e](https://github.com/yhagus/routerlm-oss/commit/6f8920e6c2a058da1065651336ebe2d3afc537d7)

**Other improvements**
* Local `bun run test:changed` runs only the feature tests for files changed since `main`; code comments are banned by lint with a per-file baseline; imports drop extensions and use single quotes – [cb7331f](https://github.com/yhagus/routerlm-oss/commit/cb7331fae09b01520ea9ba31e7891d479df2a3f2), [f249804](https://github.com/yhagus/routerlm-oss/commit/f24980477a68d25ff99e05e5ce827be3a6fc7842), [32f8a37](https://github.com/yhagus/routerlm-oss/commit/32f8a37269e223cf11f6858174a00fcbe7b20357), [3a591dd](https://github.com/yhagus/routerlm-oss/commit/3a591dd1ffb44d84276be038630e0edbd60c4124)

#### Features
* `catalog`
  * [6b9bffe](https://github.com/yhagus/routerlm-oss/commit/6b9bffef85bbefdc12d85c270123f15094a4be17) feat(catalog): name a plan reader on providers
  * [e7de715](https://github.com/yhagus/routerlm-oss/commit/e7de7155e031a9c36adf091885b1cb2c40fb23c8) feat(catalog): add tokenharbor provider
  * [1c3de4c](https://github.com/yhagus/routerlm-oss/commit/1c3de4c9bbf9b994fc7f1553ed858c8eed6534ef) feat(catalog): add tokenrouter.com and tokenrouter.io providers
* `deploy`
  * [762b494](https://github.com/yhagus/routerlm-oss/commit/762b49405b67b0f9ef7d50febfe7ecb3e00e12fc) feat(deploy): split backend into inference and admin roles behind caddy
* `inference`
  * [2ae2ce4](https://github.com/yhagus/routerlm-oss/commit/2ae2ce40949a8fc081cc9772576d1cbb78e84f9c) feat(inference): route around plan coverage and fall back on model_not_in_plan
* `plans`
  * [01bcbd3](https://github.com/yhagus/routerlm-oss/commit/01bcbd307f8bac00b3599ba4be266624d05fdbaa) feat(plans): let operators choose a plan per provider account
  * [ab2fc62](https://github.com/yhagus/routerlm-oss/commit/ab2fc6229f054c534295467ff7ad1cabf199af67) feat(plans): read tokenharbor plans and plan coverage
* `quota-meters`
  * [ebfc429](https://github.com/yhagus/routerlm-oss/commit/ebfc429f1dc1afc8455fc4b7c81af104504c47ad) feat(quota-meters): store and spend usage resets of codex accounts
* `upstream`
  * [93f9041](https://github.com/yhagus/routerlm-oss/commit/93f9041a3e41cc39e3b9124be1a44e9722daf7d8) feat(upstream): let an operator set pays beyond plan on a provider account
  * [a553904](https://github.com/yhagus/routerlm-oss/commit/a5539044a297eb4cc699f848fa13842f52c11549) feat(upstream): add plan and plan coverage columns
  * [52a4604](https://github.com/yhagus/routerlm-oss/commit/52a4604c59ffb833b1160008f8ee1a28d2297d9f) feat(upstream): let upstream models name the provider endpoints they support
* `web`
  * [60bf760](https://github.com/yhagus/routerlm-oss/commit/60bf7609d633bc3ace58dfbf70c4a4987bdfead4) feat(web): choose a plan on provider accounts
  * [3ddb883](https://github.com/yhagus/routerlm-oss/commit/3ddb8833f1fc99e17e9253befb25b0fa9f573882) feat(web): show one endpoint icon per kind with its protocols on hover
  * [6f8920e](https://github.com/yhagus/routerlm-oss/commit/6f8920e6c2a058da1065651336ebe2d3afc537d7) feat(web): add tokenharbor and tokenrouter provider logos
  * [21d9934](https://github.com/yhagus/routerlm-oss/commit/21d9934e9da10c21cdbd645ece93be6359fb8e2a) feat(web): show plans, plan coverage and pays beyond plan
  * [b045868](https://github.com/yhagus/routerlm-oss/commit/b045868e3c08ee61762e461da5becf91bf8beb0f) feat(web): show and use usage resets of provider accounts

#### Bug fixes
* `catalog`
  * [cfd4d73](https://github.com/yhagus/routerlm-oss/commit/cfd4d73a0afa629ced90ef702c065aff41ad3fcc) fix(catalog): flag terms risk only where the gateway poses as a client
* `web`
  * [842df9f](https://github.com/yhagus/routerlm-oss/commit/842df9fc32066c2fa22013faacf3e35995947264) fix(web): reuse the idempotency key when retrying a usage reset
  * [b199aef](https://github.com/yhagus/routerlm-oss/commit/b199aef297c874fe7071b186178e9ee59f7e817a) fix(web): list openai codex among quota readers

#### Refactors
* `general`
  * [3a591dd](https://github.com/yhagus/routerlm-oss/commit/3a591dd1ffb44d84276be038630e0edbd60c4124) refactor: drop .js extensions and /index from imports
  * [738184a](https://github.com/yhagus/routerlm-oss/commit/738184ad2cc3c601db43d8189dcb7cf69a66a3dd) refactor: delete code comments
* `quota-meters`
  * [76cd9fa](https://github.com/yhagus/routerlm-oss/commit/76cd9fac3a9605262750ac836d65d805c56a2145) refactor(quota-meters): share usage reset and quota error code paths

#### Docs
* `adr`
  * [4ac104c](https://github.com/yhagus/routerlm-oss/commit/4ac104c30caf693e6dc9fc55240aafbfa68728f3) docs(adr): read plan coverage live from the provider
  * [28ba4a1](https://github.com/yhagus/routerlm-oss/commit/28ba4a1b012e16878a784333c089f4cc4437929f) docs(adr): index ADRs by area and surface them through a hook
  * [ca3d462](https://github.com/yhagus/routerlm-oss/commit/ca3d462d508ddfe9c35b21b20125e5bc9b66e7af) docs(adr): record decisions that lived in code comments
* `general`
  * [102306a](https://github.com/yhagus/routerlm-oss/commit/102306a1b55d8d3cede9c592033be47376c3103f) docs: define usage reset and record how its list is refreshed
* `plans`
  * [8d371f7](https://github.com/yhagus/routerlm-oss/commit/8d371f79af1c1ed98f526e85149863e8d02e2487) docs(plans): let operators choose a plan from a per-provider list
* `readme`
  * [7d69774](https://github.com/yhagus/routerlm-oss/commit/7d69774715792b0230bd94c691e9ef0bbf56f419) docs(readme): sketch the inference hot path and clarify the benchmark setup

#### Tests
* `quota-meters`
  * [fcff7a5](https://github.com/yhagus/routerlm-oss/commit/fcff7a5bb1a056c8169088796aa51ff67782d7f7) test(quota-meters): cover failed and unsupported usage reset spends

#### Build and CI
* `lint`
  * [f249804](https://github.com/yhagus/routerlm-oss/commit/f24980477a68d25ff99e05e5ce827be3a6fc7842) build(lint): ban code comments with a per-file ratchet baseline
* `test`
  * [cb7331f](https://github.com/yhagus/routerlm-oss/commit/cb7331fae09b01520ea9ba31e7891d479df2a3f2) build(test): run only the feature tests for changed files locally

#### Chores
* `general`
  * [32f8a37](https://github.com/yhagus/routerlm-oss/commit/32f8a37269e223cf11f6858174a00fcbe7b20357) style: switch to single quotes
* `skills`
  * [e4fc678](https://github.com/yhagus/routerlm-oss/commit/e4fc67830696b986d4b18dece282a03dab71983e) chore(skills): move /delete-comment to the global skills
  * [85982e4](https://github.com/yhagus/routerlm-oss/commit/85982e4f599611839e93495bc85fc7fa4a412c58) chore(skills): add /delete-comment to repeat the comment sweep

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.2.0...v6.3.0

# v6.2.0 (2026-11-23)

#### Notable changes

**Upgrade**
* Run the 2 new migrations. `20261123100834_window_prices_never_overlap` refuses to run while any Upstream Model has more than one Pricing Window attached, and the error lists those models and their windows. Detach the extra windows in the dashboard, upgrade, then re-attach them, now under the overlap rule below. `20261123102404_window_prices_validity_periods` adds two nullable columns (the Validity Period start and end) and a check that start is before end; existing Window Prices keep no period and stay open-ended – [4293f0b](https://github.com/yhagus/routerlm-oss/commit/4293f0b99c19ccaf046658431f74f2a32138405f), [7330269](https://github.com/yhagus/routerlm-oss/commit/7330269780f5cc2eb4ef3ab25664691666c4a316)
* The order of an Upstream Model's windows (`position`) is gone: Window Prices can no longer apply at once, so there is no "first active window wins". Attachments are listed by start instant, then window name – [4293f0b](https://github.com/yhagus/routerlm-oss/commit/4293f0b99c19ccaf046658431f74f2a32138405f), [b125967](https://github.com/yhagus/routerlm-oss/commit/b12596762cdc29f6fe0762880b1683b3e48c21de)
* The Catalog seed now skips a Catalog-shipped Pricing Window attachment that would overlap one an operator attached, and logs the skip – [5ca97fc](https://github.com/yhagus/routerlm-oss/commit/5ca97fc0d56f1b0dbe1e99f56910838c5d816698), [ff66141](https://github.com/yhagus/routerlm-oss/commit/ff66141bd138c7f085ec0081fbc076c417a3a642)
* Integrations: `ListModels` pricing window entries gain optional `valid_from` and `valid_until` (`google.protobuf.Timestamp`, RFC 3339 in JSON), and entries whose period has ended are left out. Additive; clients that ignore unknown fields need no change – [e97521d](https://github.com/yhagus/routerlm-oss/commit/e97521d8782470c8b7f163fecfa54ec0b2e48b19), [f4717f9](https://github.com/yhagus/routerlm-oss/commit/f4717f96d18b0dba3011baa55093bc0524a0d099)
* Dashboard API: `PUT /upstream-models/:id/pricing-windows` entries accept `validFrom` and `validUntil` (`YYYY-MM-DDTHH:MM` in the window's time zone), and the attachment list adds `validFrom`, `validUntil` and `status` (`scheduled`, `active`, `inactive` or `expired`) and drops `isActiveNow`. The Pricing Windows list keeps `isActiveNow` – [7330269](https://github.com/yhagus/routerlm-oss/commit/7330269780f5cc2eb4ef3ab25664691666c4a316), [b125967](https://github.com/yhagus/routerlm-oss/commit/b12596762cdc29f6fe0762880b1683b3e48c21de), [edd1b8a](https://github.com/yhagus/routerlm-oss/commit/edd1b8a24ca4c0b13f4c13de7d61d3cf2840082f), [6140869](https://github.com/yhagus/routerlm-oss/commit/61408691eac387f25d6f0649946e1cfd7f3e023b)
* No new env variables and no new personal data kept.

**Pricing Windows**
* Window Prices get a Validity Period (an optional start and end), and Cost applies them only within it, the end being exclusive. An attachment with no period is open-ended – [7330269](https://github.com/yhagus/routerlm-oss/commit/7330269780f5cc2eb4ef3ab25664691666c4a316)
* Window Prices on one Upstream Model can no longer apply at the same moment; a save that would overlap is refused – [4293f0b](https://github.com/yhagus/routerlm-oss/commit/4293f0b99c19ccaf046658431f74f2a32138405f)
* The same Pricing Window can be attached to an Upstream Model more than once, with different periods – [7330269](https://github.com/yhagus/routerlm-oss/commit/7330269780f5cc2eb4ef3ab25664691666c4a316), [40687e7](https://github.com/yhagus/routerlm-oss/commit/40687e7359296223b79ab94d9084aa2e99cf1ea2)
* Each attachment shows a status: Scheduled, Active now, Window closed (inside its period but outside the window's hours) or Expired – [7330269](https://github.com/yhagus/routerlm-oss/commit/7330269780f5cc2eb4ef3ab25664691666c4a316), [40687e7](https://github.com/yhagus/routerlm-oss/commit/40687e7359296223b79ab94d9084aa2e99cf1ea2), [edd1b8a](https://github.com/yhagus/routerlm-oss/commit/edd1b8a24ca4c0b13f4c13de7d61d3cf2840082f)

**Catalog**
* The shipped DeepSeek and Alibaba Token Plan Providers now come with their Pricing Windows and Window Prices attached – [5ca97fc](https://github.com/yhagus/routerlm-oss/commit/5ca97fc0d56f1b0dbe1e99f56910838c5d816698)

**Dashboard**
* The Window Prices dialog has period inputs and status badges, shows price changes against the standard price (for example `$0.30 (−50%)`), and no longer has a reorder control – [40687e7](https://github.com/yhagus/routerlm-oss/commit/40687e7359296223b79ab94d9084aa2e99cf1ea2), [edd1b8a](https://github.com/yhagus/routerlm-oss/commit/edd1b8a24ca4c0b13f4c13de7d61d3cf2840082f), [6140869](https://github.com/yhagus/routerlm-oss/commit/61408691eac387f25d6f0649946e1cfd7f3e023b)
* When a new period would overlap an open-ended Window Price, the dialog offers to split that price around it. If the save is then refused, the unsplit prices are kept – [40687e7](https://github.com/yhagus/routerlm-oss/commit/40687e7359296223b79ab94d9084aa2e99cf1ea2), [39eec61](https://github.com/yhagus/routerlm-oss/commit/39eec61145a074aa184145d92263b677ad945fbf)
* The Pricing Window range editor has an "Always" preset – [10c180d](https://github.com/yhagus/routerlm-oss/commit/10c180da696921d4c38cc2b1448ce2e902c614bc)

**Integrations**
* `ListModels` pricing windows carry their Validity Period, so a client can show or schedule upcoming price changes – [e97521d](https://github.com/yhagus/routerlm-oss/commit/e97521d8782470c8b7f163fecfa54ec0b2e48b19), [efe110f](https://github.com/yhagus/routerlm-oss/commit/efe110f3b89bba14b14eb9208334791f797f82ce)

**Other improvements**
* Release pages are titled with the bare version tag – [e8eaf36](https://github.com/yhagus/routerlm-oss/commit/e8eaf368ca97e58b3c0dbb44d7c8d4310a6fa440)

#### Features
* `catalog`
  * [5ca97fc](https://github.com/yhagus/routerlm-oss/commit/5ca97fc0d56f1b0dbe1e99f56910838c5d816698) feat(catalog): ship deepseek and alibaba token plan pricing windows
* `control-plane`
  * [e97521d](https://github.com/yhagus/routerlm-oss/commit/e97521d8782470c8b7f163fecfa54ec0b2e48b19) feat(control-plane): list window prices with validity periods in ListModels
* `pricing-windows`
  * [7330269](https://github.com/yhagus/routerlm-oss/commit/7330269780f5cc2eb4ef3ab25664691666c4a316) feat(pricing-windows): give Window Prices a Validity Period
  * [4293f0b](https://github.com/yhagus/routerlm-oss/commit/4293f0b99c19ccaf046658431f74f2a32138405f) feat(pricing-windows): refuse Window Prices that can apply at once
* `web`
  * [efe110f](https://github.com/yhagus/routerlm-oss/commit/efe110f3b89bba14b14eb9208334791f797f82ce) feat(web): type validity periods on integration pricing windows
  * [40687e7](https://github.com/yhagus/routerlm-oss/commit/40687e7359296223b79ab94d9084aa2e99cf1ea2) feat(web): give window prices validity periods and offer to split
  * [edd1b8a](https://github.com/yhagus/routerlm-oss/commit/edd1b8a24ca4c0b13f4c13de7d61d3cf2840082f) feat(web): mirror window prices status and validity period fields
  * [10c180d](https://github.com/yhagus/routerlm-oss/commit/10c180da696921d4c38cc2b1448ce2e902c614bc) feat(web): add always preset to pricing window ranges

#### Bug fixes
* `pricing-windows`
  * [b125967](https://github.com/yhagus/routerlm-oss/commit/b12596762cdc29f6fe0762880b1683b3e48c21de) fix(pricing-windows): order attachments by start instant, drop isActiveNow
* `web`
  * [39eec61](https://github.com/yhagus/routerlm-oss/commit/39eec61145a074aa184145d92263b677ad945fbf) fix(web): keep unsplit window prices when a split save is refused

#### Refactors
* `db`
  * [6af0d4b](https://github.com/yhagus/routerlm-oss/commit/6af0d4b559018edce1ffe13c3f114f0a19b621c2) refactor(db): share one Transaction type next to Database
* `pricing-windows`
  * [1e2daec](https://github.com/yhagus/routerlm-oss/commit/1e2daecabfa3cf6b75315f3b71a791b977e2039d) refactor(pricing-windows): name window timing types in glossary words
  * [6d41f6e](https://github.com/yhagus/routerlm-oss/commit/6d41f6e339dbb814c8ab34eb224215498ca4f146) refactor(pricing-windows): parse wall clocks once and share time helpers
* `web`
  * [6140869](https://github.com/yhagus/routerlm-oss/commit/61408691eac387f25d6f0649946e1cfd7f3e023b) refactor(web): drop isActiveNow from attached pricing windows
  * [1a74e7e](https://github.com/yhagus/routerlm-oss/commit/1a74e7ec40610b5c0053c63b8e4aba4cc4035e09) refactor(web): read utc offsets with @internationalized/date
  * [86727e5](https://github.com/yhagus/routerlm-oss/commit/86727e5b6d4c4df26ab74955920188995335d96c) refactor(web): type the window prices put body explicitly

#### Docs
* `adr`
  * [5dfc77d](https://github.com/yhagus/routerlm-oss/commit/5dfc77d4e87bf1d515ac92e5246b835646d37e0d) docs(adr): record window closed status and validity period order
  * [eb82e2b](https://github.com/yhagus/routerlm-oss/commit/eb82e2bef677af20d5c90d028e5132ce4b306691) docs(adr): record validity periods and non-overlapping window prices
* `db`
  * [fbb0bd3](https://github.com/yhagus/routerlm-oss/commit/fbb0bd34a694784e6c6d2abb25265ee17d62ca52) docs(db): move the wall-clock column comment to its declaration
* `web`
  * [186e3a2](https://github.com/yhagus/routerlm-oss/commit/186e3a27dc9a13c61f3da3d2061ba7b7a627c925) docs(web): point validity period checks at their backend rules

#### Tests
* `catalog`
  * [ff66141](https://github.com/yhagus/routerlm-oss/commit/ff66141bd138c7f085ec0081fbc076c417a3a642) test(catalog): assert the seed logs skipped Window Prices
* `control-plane`
  * [f4717f9](https://github.com/yhagus/routerlm-oss/commit/f4717f96d18b0dba3011baa55093bc0524a0d099) test(control-plane): give listed Pricing Windows hours that never overlap

#### Build and CI
* `release`
  * [e8eaf36](https://github.com/yhagus/routerlm-oss/commit/e8eaf368ca97e58b3c0dbb44d7c8d4310a6fa440) ci(release): title releases with the bare version tag

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.1.0...v6.2.0

# v6.1.0 (2026-11-23)

#### Notable changes

**Upgrade**
* Run the 2 new migrations (`20261123053550_pricing_windows`, `20261123064428_usage_log_pricing_window_name`). They add the `pricing_windows` and `upstream_model_pricing_windows` tables and a nullable `pricing_window_name` column on `usage_logs`; the column has no default, so existing rows are not rewritten – [b257057](https://github.com/yhagus/routerlm-oss/commit/b257057f1eb697e74b24156bfe6a1904db15e6a7), [226fabc](https://github.com/yhagus/routerlm-oss/commit/226fabc182b8199cf0fd7f787054cff044237da7)
* Integrations: `ListModels` (HTTP and gRPC) gains a `pricing_windows` field on each Model, empty when the Model has none. It is additive; clients that ignore unknown fields need no change. The control plane proto adds the `PricingWindow` and `PricingWindowRange` messages – [35bcbbd](https://github.com/yhagus/routerlm-oss/commit/35bcbbd8d533a7eed7447d6bb01adab660432d5c)
* No breaking changes, no new env variables and no new personal data kept: until an operator creates a Pricing Window, Cost is computed as before.

**Pricing Windows**
* A Pricing Window is a named weekly schedule (weekdays and times in one IANA time zone, enabled or disabled) that holds no prices. A new Pricing Windows dashboard page creates, edits, disables and deletes them; deleting one removes its Window Prices from every Upstream Model, disabling keeps them but stops them applying – [b257057](https://github.com/yhagus/routerlm-oss/commit/b257057f1eb697e74b24156bfe6a1904db15e6a7), [b3ba254](https://github.com/yhagus/routerlm-oss/commit/b3ba254ef190f0d6b119f7e5c0123fe167c7bfb5), [23e1d60](https://github.com/yhagus/routerlm-oss/commit/23e1d601b5529fd60e0516e2f34121a27b9907da)
* An Upstream Model attaches windows from its row on the dashboard and gives each its own Window Prices (any of input, output, cache read and cache write; a price left out stays the standard one). Windows keep an order you choose, and the first active enabled window wins. The dialog marks the window in effect – [b257057](https://github.com/yhagus/routerlm-oss/commit/b257057f1eb697e74b24156bfe6a1904db15e6a7), [8810fa1](https://github.com/yhagus/routerlm-oss/commit/8810fa17b36607ab9c89cfa38a89059713caac5e), [e546f54](https://github.com/yhagus/routerlm-oss/commit/e546f5474fbb183ade534854e7945bee2ff6b69a), [61a21d6](https://github.com/yhagus/routerlm-oss/commit/61a21d6d09d758db653239f063b51fcdfb2f9b5e), [3af7ec2](https://github.com/yhagus/routerlm-oss/commit/3af7ec2a18c1f9abd4d81a97ca15dc2f0378ec75)
* Cost at Window Prices: a request is priced at the first active window, decided by when the gateway received it, and the Usage Log records the window's name. A request that asks for a Service Tier ignores windows. The Usage Log detail page shows the window beside the Cost; past Usage Logs keep their Cost and have no window name – [226fabc](https://github.com/yhagus/routerlm-oss/commit/226fabc182b8199cf0fd7f787054cff044237da7), [d7f3e97](https://github.com/yhagus/routerlm-oss/commit/d7f3e97298904a5766d718ab7c4bc1bde8a5eaaf)
* Window edits reach every running instance through the snapshot – [fd733ad](https://github.com/yhagus/routerlm-oss/commit/fd733adfc0190c54d9ca850ad414928bcfaabf23)

**Integrations**
* `ListModels` lists each Model's enabled Pricing Windows (time zone, ranges and the four token prices, with omitted prices filled in with the standard ones), taken from the same Route as the Model's standard prices. The window's name and id are never exposed – [35bcbbd](https://github.com/yhagus/routerlm-oss/commit/35bcbbd8d533a7eed7447d6bb01adab660432d5c)

**Catalog**
* New z.ai Providers: Coding Plan and API – [1955b8f](https://github.com/yhagus/routerlm-oss/commit/1955b8f6aebf5951d4f7726ac4162178ddfe185f)
* New ClinePass Provider, plus a `fixedHeaders` Provider quirk (openai-chat only) that sends fixed request headers with every request to the Provider, editable on the Provider form; they override the client's forwarded headers, and the Provider Account's credential still overrides them – [345c8aa](https://github.com/yhagus/routerlm-oss/commit/345c8aa7c4e28a8092712db882b9b4aa43c93f72)

#### Features
* `catalog`
  * [1955b8f](https://github.com/yhagus/routerlm-oss/commit/1955b8f6aebf5951d4f7726ac4162178ddfe185f) feat(catalog): add z.ai coding plan and api providers
  * [345c8aa](https://github.com/yhagus/routerlm-oss/commit/345c8aa7c4e28a8092712db882b9b4aa43c93f72) feat(catalog): add clinepass provider and a fixed-headers quirk
* `control-plane`
  * [35bcbbd](https://github.com/yhagus/routerlm-oss/commit/35bcbbd8d533a7eed7447d6bb01adab660432d5c) feat(control-plane): list each model's enabled pricing windows with resolved prices
* `pricing-windows`
  * [b257057](https://github.com/yhagus/routerlm-oss/commit/b257057f1eb697e74b24156bfe6a1904db15e6a7) feat(pricing-windows): manage pricing windows and attach window prices
* `snapshot`
  * [fd733ad](https://github.com/yhagus/routerlm-oss/commit/fd733adfc0190c54d9ca850ad414928bcfaabf23) feat(snapshot): load each upstream model's enabled pricing windows
* `usage`
  * [226fabc](https://github.com/yhagus/routerlm-oss/commit/226fabc182b8199cf0fd7f787054cff044237da7) feat(usage): price requests at the first active pricing window and record its name
* `web`
  * [d7f3e97](https://github.com/yhagus/routerlm-oss/commit/d7f3e97298904a5766d718ab7c4bc1bde8a5eaaf) feat(web): show the pricing window beside a usage log's cost
  * [8810fa1](https://github.com/yhagus/routerlm-oss/commit/8810fa17b36607ab9c89cfa38a89059713caac5e) feat(web): manage an upstream model's pricing windows from its row
  * [b3ba254](https://github.com/yhagus/routerlm-oss/commit/b3ba254ef190f0d6b119f7e5c0123fe167c7bfb5) feat(web): add the pricing windows page

#### Bug fixes
* `web`
  * [e546f54](https://github.com/yhagus/routerlm-oss/commit/e546f5474fbb183ade534854e7945bee2ff6b69a) fix(web): mark the pricing window in effect in the pricing windows dialog

#### Refactors
* `general`
  * [2a07219](https://github.com/yhagus/routerlm-oss/commit/2a072190a3f19c3ac369d61517e1cd8993452b43) refactor: replace parent-relative imports with path aliases
* `pricing-windows`
  * [3af7ec2](https://github.com/yhagus/routerlm-oss/commit/3af7ec2a18c1f9abd4d81a97ca15dc2f0378ec75) refactor(pricing-windows): share the attachment select and price types
* `upstream`
  * [61a21d6](https://github.com/yhagus/routerlm-oss/commit/61a21d6d09d758db653239f063b51fcdfb2f9b5e) refactor(upstream): read attached pricing windows through a query

#### Docs
* `general`
  * [23e1d60](https://github.com/yhagus/routerlm-oss/commit/23e1d601b5529fd60e0516e2f34121a27b9907da) docs: define pricing windows and record adr 0038

#### Tests
* `pricing-windows`
  * [1ba29ee](https://github.com/yhagus/routerlm-oss/commit/1ba29ee530942fa498791f0a9390ddd2f6daa086) test(pricing-windows): cover served tiers and playground requests in a window
  * [d19237c](https://github.com/yhagus/routerlm-oss/commit/d19237c40afb3d6031b3c520e4312ae778559cdb) test(pricing-windows): make the noon time zone helper readable
  * [6943918](https://github.com/yhagus/routerlm-oss/commit/6943918a5b8a68f5da46fabc500efff5452480d3) test(pricing-windows): cover migrating a database with existing usage logs
* `snapshot`
  * [b062356](https://github.com/yhagus/routerlm-oss/commit/b062356e9ec62a2e73497231d58c4d52045f1974) test(snapshot): cover a pricing window edit reaching another instance
* `usage`
  * [a40e496](https://github.com/yhagus/routerlm-oss/commit/a40e4964b60aa18492416c2d67c039721b2921ed) test(usage): allow the pricing window name among copied usage log names

#### Chores
* `general`
  * [a61076f](https://github.com/yhagus/routerlm-oss/commit/a61076f5a5ef3ab7c70fedef046fc13684dc70bc) chore: lint nested ternaries, check web type mirrors and clarify checks

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v6.0.0...v6.1.0

# v6.0.0 (2026-11-22)

#### Notable changes

**Upgrade**
* Run the 3 new migrations (`20261121100451_integrations`, `20261121103442_usage_log_transaction_id`, `20261121163726_integration_last_used`). They add the `integrations` and `integration_rotations` tables and Integration, Customer, Spend Limit and Request Rate columns on `api_keys`, `usage_logs` and `attempts`. Adding the identity `sequence` and `transaction_id` columns to `usage_logs` rewrites that table, so allow time on a large one; `transaction_id` uses `xid8` and `pg_current_xact_id()`, which need PostgreSQL 13 or newer – [13730fb](https://github.com/yhagus/routerlm-oss/commit/13730fb512319155dbd2dc77a72199a443e65097), [6f018fb](https://github.com/yhagus/routerlm-oss/commit/6f018fb4265b2fde9f54b8e59a6f14758a923a8b), [c3e1bc7](https://github.com/yhagus/routerlm-oss/commit/c3e1bc71f68c3d3587097624eeefc64cbfb66e3a)
* New optional env variable `CONTROL_PLANE_PORT` (unset by default): when set, the worker serves the control plane over gRPC on that port, in plaintext h2c with no TLS. `deploy/compose.yaml` publishes no port for it; keep it on a private network or behind a TLS proxy, never on the internet – [797f7ce](https://github.com/yhagus/routerlm-oss/commit/797f7cef74cd4f3bbfa63d464c5ea2dfa2a1ad29), [c67287c](https://github.com/yhagus/routerlm-oss/commit/c67287c86ce08a9d89e83d07f39e8976bca3cbad)
* New personal data kept: an Integration's Customer id (its own id for the buyer, nothing else about the Customer) and the Integration's name are stored on API Keys, Usage Logs and Error Captures – [13730fb](https://github.com/yhagus/routerlm-oss/commit/13730fb512319155dbd2dc77a72199a443e65097), [13a73b3](https://github.com/yhagus/routerlm-oss/commit/13a73b30a22e6bea8ddba6be78d341424c27c3df)
* No breaking changes: existing API Keys have no Spend Limit or Request Rate, so they behave as before. The major version marks the size of the Integrations feature.

**Integrations**
* An Integration is an outside application that issues API Keys to its Customers, sets their Spend Limit and Request Rate, and pulls Usage Logs. The dashboard has an Integrations page to create, edit (name and allowed Models), disable, enable and delete one (deleting revokes its API Keys) – [13730fb](https://github.com/yhagus/routerlm-oss/commit/13730fb512319155dbd2dc77a72199a443e65097), [32b05d9](https://github.com/yhagus/routerlm-oss/commit/32b05d96f915dad2b614c07e8d051e2a3e93735a), [759a295](https://github.com/yhagus/routerlm-oss/commit/759a29503ac6e95ec45bc1d8fb3f8f83eaa7e3c8), [04b2e82](https://github.com/yhagus/routerlm-oss/commit/04b2e82406ac9df43349feec22d9fba0596768ba), [373016e](https://github.com/yhagus/routerlm-oss/commit/373016ee7ddc0cc9f408eedbe0092b58a0c432b1), [9370e34](https://github.com/yhagus/routerlm-oss/commit/9370e3489272a19062fc2a6d9329e08bd6657414)
* An Integration Secret (`rlmi_…`) is shown once, can be rotated, and records when it was last used; a new Integration detail page shows its rotations, Customers and Models – [fe00b74](https://github.com/yhagus/routerlm-oss/commit/fe00b74aa01cbbba5ecb91dcd3c76a9560a850da), [c3e1bc7](https://github.com/yhagus/routerlm-oss/commit/c3e1bc71f68c3d3587097624eeefc64cbfb66e3a), [818e521](https://github.com/yhagus/routerlm-oss/commit/818e5216095fde129deaa7c50d54a8a6e8e08f14), [f993fb7](https://github.com/yhagus/routerlm-oss/commit/f993fb7fee3b82f8abc7179e67c0879b6d932e57), [37647f9](https://github.com/yhagus/routerlm-oss/commit/37647f9d977b47624bfb32956ca15cb35f36468c)

**Control plane**
* An Integration issues and manages its Customers' API Keys over HTTP/JSON under `/integration/v1`, authenticated with its Integration Secret as a Bearer token – [c0646f5](https://github.com/yhagus/routerlm-oss/commit/c0646f53cd67709dc1e3af14a6486bf9025fab5f)
* It lists the Models it may sell and pulls Usage Logs after a cursor – [763cdbb](https://github.com/yhagus/routerlm-oss/commit/763cdbbe22abf590be4e94b38c61f09defa68ca5)
* The same operations are served over gRPC by the worker when `CONTROL_PLANE_PORT` is set – [797f7ce](https://github.com/yhagus/routerlm-oss/commit/797f7cef74cd4f3bbfa63d464c5ea2dfa2a1ad29)

**API Keys**
* A key can carry a Spend Limit (at most 10 decimal places); once reached, new requests are refused with `spend_limit_reached`, checked against Postgres before refusing – [901cab2](https://github.com/yhagus/routerlm-oss/commit/901cab2aafb6a6ca81e7483c8c27d5e065281d4d), [c33f504](https://github.com/yhagus/routerlm-oss/commit/c33f5045c1a34719b1b5694b0543c653be7db6df), [37aab3b](https://github.com/yhagus/routerlm-oss/commit/37aab3b4ce34087bc46c479f15a8a6e19394f2f1)
* A key can carry a Request Rate; requests past it are refused with `request_rate_exceeded` only while the key is over its rate – [8960f8d](https://github.com/yhagus/routerlm-oss/commit/8960f8dab821259da52e571417047ad8b3712098), [8d8c484](https://github.com/yhagus/routerlm-oss/commit/8d8c48428dc535f35105273756c659ac04b82661)
* Keys show their owner and limits and can be filtered by Integration and Customer; Customer keys are served by inference and record their Integration – [200bd63](https://github.com/yhagus/routerlm-oss/commit/200bd631e40cc2b49a808748b2f80cfd2e57a615), [743cdae](https://github.com/yhagus/routerlm-oss/commit/743cdae4753956bab6a7a8cb4739cddd4beda965), [dc309b7](https://github.com/yhagus/routerlm-oss/commit/dc309b76684bf0dd855d729125ae76e2c5d585b5)

**Usage Logs and Error Captures**
* Usage Logs and Error Captures return and show the Integration and Customer, and can be filtered by them, including a deleted Integration – [13a73b3](https://github.com/yhagus/routerlm-oss/commit/13a73b30a22e6bea8ddba6be78d341424c27c3df), [6cf0bc3](https://github.com/yhagus/routerlm-oss/commit/6cf0bc3ebb03bcf9d612ecade8229418842bbf43), [e67b2bd](https://github.com/yhagus/routerlm-oss/commit/e67b2bdaa7cf3d66f87777b57b1781a3e3b91c92)
* Each Usage Log records the transaction that wrote it, so pulls by cursor miss none – [6f018fb](https://github.com/yhagus/routerlm-oss/commit/6f018fb4265b2fde9f54b8e59a6f14758a923a8b)

**Catalog**
* New Alibaba Token Plan Provider – [caf5005](https://github.com/yhagus/routerlm-oss/commit/caf5005e289ec6c4e757ee0fc43a3d5fd3489f0f)

#### Features
* `api-keys`
  * [8960f8d](https://github.com/yhagus/routerlm-oss/commit/8960f8dab821259da52e571417047ad8b3712098) feat(api-keys): refuse requests past an api key's request rate
  * [901cab2](https://github.com/yhagus/routerlm-oss/commit/901cab2aafb6a6ca81e7483c8c27d5e065281d4d) feat(api-keys): enforce spend limits counted by the usage worker
  * [200bd63](https://github.com/yhagus/routerlm-oss/commit/200bd631e40cc2b49a808748b2f80cfd2e57a615) feat(api-keys): show and filter keys by integration and customer
* `catalog`
  * [caf5005](https://github.com/yhagus/routerlm-oss/commit/caf5005e289ec6c4e757ee0fc43a3d5fd3489f0f) feat(catalog): add alibaba token plan provider
* `control-plane`
  * [797f7ce](https://github.com/yhagus/routerlm-oss/commit/797f7cef74cd4f3bbfa63d464c5ea2dfa2a1ad29) feat(control-plane): serve the control plane over grpc in the worker
  * [763cdbb](https://github.com/yhagus/routerlm-oss/commit/763cdbbe22abf590be4e94b38c61f09defa68ca5) feat(control-plane): list models and pull usage logs after a cursor
  * [c0646f5](https://github.com/yhagus/routerlm-oss/commit/c0646f53cd67709dc1e3af14a6486bf9025fab5f) feat(control-plane): issue and manage customer api keys over http
* `inference`
  * [dc309b7](https://github.com/yhagus/routerlm-oss/commit/dc309b76684bf0dd855d729125ae76e2c5d585b5) feat(inference): serve customer keys and record their integration
* `integrations`
  * [818e521](https://github.com/yhagus/routerlm-oss/commit/818e5216095fde129deaa7c50d54a8a6e8e08f14) feat(integrations): add detail, rotations, customers and models reads
  * [c3e1bc7](https://github.com/yhagus/routerlm-oss/commit/c3e1bc71f68c3d3587097624eeefc64cbfb66e3a) feat(integrations): record when an integration secret was last used
  * [373016e](https://github.com/yhagus/routerlm-oss/commit/373016ee7ddc0cc9f408eedbe0092b58a0c432b1) feat(integrations): delete an integration, revoking its api keys
  * [04b2e82](https://github.com/yhagus/routerlm-oss/commit/04b2e82406ac9df43349feec22d9fba0596768ba) feat(integrations): disable and enable an integration
  * [fe00b74](https://github.com/yhagus/routerlm-oss/commit/fe00b74aa01cbbba5ecb91dcd3c76a9560a850da) feat(integrations): rotate an integration secret
  * [759a295](https://github.com/yhagus/routerlm-oss/commit/759a29503ac6e95ec45bc1d8fb3f8f83eaa7e3c8) feat(integrations): edit an integration's name and allowed models
  * [32b05d9](https://github.com/yhagus/routerlm-oss/commit/32b05d96f915dad2b614c07e8d051e2a3e93735a) feat(integrations): create and list integrations from the dashboard
  * [13730fb](https://github.com/yhagus/routerlm-oss/commit/13730fb512319155dbd2dc77a72199a443e65097) feat(integrations): add integrations schema, key limits and usage snapshots
* `usage`
  * [13a73b3](https://github.com/yhagus/routerlm-oss/commit/13a73b30a22e6bea8ddba6be78d341424c27c3df) feat(usage): return integration and customer on usage logs and captures
  * [6f018fb](https://github.com/yhagus/routerlm-oss/commit/6f018fb4265b2fde9f54b8e59a6f14758a923a8b) feat(usage): record the transaction that wrote each usage log
* `web`
  * [f993fb7](https://github.com/yhagus/routerlm-oss/commit/f993fb7fee3b82f8abc7179e67c0879b6d932e57) feat(web): add integration detail page
  * [e67b2bd](https://github.com/yhagus/routerlm-oss/commit/e67b2bdaa7cf3d66f87777b57b1781a3e3b91c92) feat(web): name a deleted integration filter pick from its records
  * [6cf0bc3](https://github.com/yhagus/routerlm-oss/commit/6cf0bc3ebb03bcf9d612ecade8229418842bbf43) feat(web): show integration and customer on usage and error captures
  * [743cdae](https://github.com/yhagus/routerlm-oss/commit/743cdae4753956bab6a7a8cb4739cddd4beda965) feat(web): show key owners and limits, filter records by owner
  * [9370e34](https://github.com/yhagus/routerlm-oss/commit/9370e3489272a19062fc2a6d9329e08bd6657414) feat(web): add integrations page to manage integrations

#### Bug fixes
* `api-keys`
  * [c33f504](https://github.com/yhagus/routerlm-oss/commit/c33f5045c1a34719b1b5694b0543c653be7db6df) fix(api-keys): refuse a spend limit with more than 10 decimal places
* `inference`
  * [8d8c484](https://github.com/yhagus/routerlm-oss/commit/8d8c48428dc535f35105273756c659ac04b82661) fix(inference): refuse a key only while it is over its request rate
* `spend-limits`
  * [37aab3b](https://github.com/yhagus/routerlm-oss/commit/37aab3b4ce34087bc46c479f15a8a6e19394f2f1) fix(spend-limits): confirm a reached flag against postgres before refusing

#### Refactors
* `api-keys`
  * [5200a0c](https://github.com/yhagus/routerlm-oss/commit/5200a0ce798eefc69d032baaddbe25b5b3659272) refactor(api-keys): export the spend limit and request rate bounds
* `libs`
  * [7eab54b](https://github.com/yhagus/routerlm-oss/commit/7eab54bf87099bc5d5895d099419deae9d1ddffe) refactor(libs): move the allowed model lookups out of api-keys
* `snapshot`
  * [bbf9586](https://github.com/yhagus/routerlm-oss/commit/bbf9586c32e8fd9910531cc20d9fba02faa565e6) refactor(snapshot): share the check that a route can serve
* `web`
  * [328e03c](https://github.com/yhagus/routerlm-oss/commit/328e03cc574d462b651fb55b4ce1ede3a10ce756) refactor(web): mirror the api key limit bounds from the backend
  * [c4c85e4](https://github.com/yhagus/routerlm-oss/commit/c4c85e4cf4227ce180fca468b7b00b5829de3b00) refactor(web): give shared api key and integration styles neutral names

#### Docs
* `adr`
  * [37ee36b](https://github.com/yhagus/routerlm-oss/commit/37ee36bf3566504606fe1894b2c30e0d5ca53496) docs(adr): say where a single feature's test helpers live
  * [9e5a17a](https://github.com/yhagus/routerlm-oss/commit/9e5a17ad1b7241ab006e830e6d8ad2df64d01715) docs(adr): record the control plane choices the spec left open
  * [159f823](https://github.com/yhagus/routerlm-oss/commit/159f8239f534e3a0940b1088ef7ec597a963fcdd) docs(adr): record integrations control plane decisions
* `deploy`
  * [c67287c](https://github.com/yhagus/routerlm-oss/commit/c67287c86ce08a9d89e83d07f39e8976bca3cbad) docs(deploy): describe CONTROL_PLANE_PORT and the grpc port's exposure
* `web`
  * [5c2bffd](https://github.com/yhagus/routerlm-oss/commit/5c2bffd78e12e22cb36b2965392a39783d5f6937) docs(web): add the Integration control plane page
  * [147b471](https://github.com/yhagus/routerlm-oss/commit/147b4716ba925f8ec3a021a2b4b92b7ba3bd13ee) docs(web): document the request_rate_exceeded error
  * [753fdf6](https://github.com/yhagus/routerlm-oss/commit/753fdf6420c736f24485ddde8f176dadff145158) docs(web): document the spend_limit_reached error

#### Tests
* `api-keys`
  * [450ee9d](https://github.com/yhagus/routerlm-oss/commit/450ee9d6a392c3ffe120e44f1d2e8109f45cf38d) test(api-keys): expect request rate in key summaries
  * [aff0ce9](https://github.com/yhagus/routerlm-oss/commit/aff0ce9a7438173fcfb5f9ca2e06101c10dd7185) test(api-keys): expect spend limit and spent in key summaries
* `docs`
  * [73392d7](https://github.com/yhagus/routerlm-oss/commit/73392d78ebe5771e99f28e5a570dd6de71c7fad2) test(docs): run the control plane examples against a real Integration
* `general`
  * [e4e5535](https://github.com/yhagus/routerlm-oss/commit/e4e5535e43ae073db7a6bdc22968ed7144fe1c2d) test: keep redis key names out of feature tests
* `quota-meters`
  * [2ed2e8b](https://github.com/yhagus/routerlm-oss/commit/2ed2e8b92c226a27712148b78c11b3f6a628a01b) test(quota-meters): turn on private upstreams in the schedule test

#### Build and CI
* `web`
  * [3851d9b](https://github.com/yhagus/routerlm-oss/commit/3851d9b1a6a44e3d8dc177e754252e7be610d1a8) build(web): run the mirror check in the web check

#### Chores
* `web`
  * [37647f9](https://github.com/yhagus/routerlm-oss/commit/37647f9d977b47624bfb32956ca15cb35f36468c) style(web): trim the integration detail header and panels

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v5.1.0...v6.0.0

# v5.1.0 (2026-11-20)

#### Notable changes

**Upgrade**
* Nothing to do: no migration. Two optional env variables bound a Probe's wait, `PROBE_TIMEOUT_MS` (default 30000) and `PROBE_IMAGE_TIMEOUT_MS` (default 90000) – [005b555](https://github.com/yhagus/routerlm-oss/commit/005b555b01bcdfd966904ad4267beef5e6400f03)

**Error Captures**
* The Error Captures page has a time range and filters for where it failed (Client → gateway or Gateway → Provider), Provider Account, failure reason, what the client got (Recovered or Failed), Model, API Key and Error Origin, all kept in the URL (`GET /api/error-captures` takes the same filters) – [bf28653](https://github.com/yhagus/routerlm-oss/commit/bf28653acd6cbb0f448edde2036e1ca50ea72fa6), [800f308](https://github.com/yhagus/routerlm-oss/commit/800f308bd91153672ff95695331791f1d227564a)
* The Error Captures search also matches the User-Agent, client IP and the request id the Provider returned – [bf28653](https://github.com/yhagus/routerlm-oss/commit/bf28653acd6cbb0f448edde2036e1ca50ea72fa6)

**Playground**
* Probe an Upstream Model from its table row with each Provider Account, as a single Attempt without routing side effects; a refused OAuth sign-in stays enabled – [005b555](https://github.com/yhagus/routerlm-oss/commit/005b555b01bcdfd966904ad4267beef5e6400f03), [2846715](https://github.com/yhagus/routerlm-oss/commit/2846715fae105966c680b7b19e8fff54d6c29eb8), [0ca4835](https://github.com/yhagus/routerlm-oss/commit/0ca483571b314a83da6bd1e6e2c81578c8d33e71), [a9d2fb4](https://github.com/yhagus/routerlm-oss/commit/a9d2fb4437649fa59fd09168fe0d2a1bfdab6a3b)
* Several Upstream Models can be probed at once, and a reasoning model is probed at low effort – [3c66872](https://github.com/yhagus/routerlm-oss/commit/3c6687210ab1e1ef7e819b3eab7a8e4b8ce71f85), [fb389f4](https://github.com/yhagus/routerlm-oss/commit/fb389f45c8a50664d44b23f20e6812e73a5257c8)

#### Features
* `error-captures`
  * [bf28653](https://github.com/yhagus/routerlm-oss/commit/bf28653acd6cbb0f448edde2036e1ca50ea72fa6) feat(error-captures): filter captures by range, hop, account, reason and outcome
* `inference`
  * [005b555](https://github.com/yhagus/routerlm-oss/commit/005b555b01bcdfd966904ad4267beef5e6400f03) feat(inference): add a single-attempt probe path without routing side effects
* `playground`
  * [2846715](https://github.com/yhagus/routerlm-oss/commit/2846715fae105966c680b7b19e8fff54d6c29eb8) feat(playground): probe an upstream model with each provider account
* `web`
  * [800f308](https://github.com/yhagus/routerlm-oss/commit/800f308bd91153672ff95695331791f1d227564a) feat(web): add time range and filters to the error captures page
  * [0ca4835](https://github.com/yhagus/routerlm-oss/commit/0ca483571b314a83da6bd1e6e2c81578c8d33e71) feat(web): probe an upstream model from its table row

#### Bug fixes
* `inference`
  * [a9d2fb4](https://github.com/yhagus/routerlm-oss/commit/a9d2fb4437649fa59fd09168fe0d2a1bfdab6a3b) fix(inference): keep a probe from disabling a refused oauth login
* `playground`
  * [fb389f4](https://github.com/yhagus/routerlm-oss/commit/fb389f45c8a50664d44b23f20e6812e73a5257c8) fix(playground): ask a reasoning model for low effort in a chat probe
* `web`
  * [3c66872](https://github.com/yhagus/routerlm-oss/commit/3c6687210ab1e1ef7e819b3eab7a8e4b8ce71f85) fix(web): let several upstream models probe at once and type failure reasons

#### Refactors
* `inference`
  * [cbfa600](https://github.com/yhagus/routerlm-oss/commit/cbfa600ee9a6821d45b77181f48af9de0a89b6a6) refactor(inference): make a probe destination its own union member

#### Docs
* `agents`
  * [5f9e5e7](https://github.com/yhagus/routerlm-oss/commit/5f9e5e740d547a32571bf7f19407f87faf2ab879) docs(agents): document the release steps and changelog format
* `changelog`
  * [7f7c82e](https://github.com/yhagus/routerlm-oss/commit/7f7c82e8901a1787f661e4ababf189b8a3bffa53) docs(changelog): rewrite v5.0.0 in the module-grouped format
* `glossary`
  * [0d24002](https://github.com/yhagus/routerlm-oss/commit/0d24002f600fe1af7bb60bac8d7f860fb65fe54a) docs(glossary): add probe
* `inference`
  * [107709a](https://github.com/yhagus/routerlm-oss/commit/107709aa09a2f1e6ddb1a3a8b93d2f1ab198325c) docs(inference): list every routing side effect of an attempt

#### Chores
* `agents`
  * [6a5773b](https://github.com/yhagus/routerlm-oss/commit/6a5773bafc48fd08a9de30adb521ece3d888fbaa) chore(agents): let every implementer edit the web mirror check
* `format`
  * [9c2993d](https://github.com/yhagus/routerlm-oss/commit/9c2993d8f377b811179bb5e03e7613dab190b65b) chore(format): add oxfmt config for backend and web
* `git`
  * [28891a4](https://github.com/yhagus/routerlm-oss/commit/28891a41ae1f5dded3cce887b10596dd6a9ede38) chore(git): ignore the codegraph index
* `scripts`
  * [8f47a23](https://github.com/yhagus/routerlm-oss/commit/8f47a2335493b279aa94badfa44ca2d3decbf05d) chore(scripts): keep the test summary last in test:docker output
  * [92b3a14](https://github.com/yhagus/routerlm-oss/commit/92b3a141e1e903b253583bf7b40de4ee585bc528) chore(scripts): generate release notes grouped by type and module

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v5.0.0...v5.1.0

# v5.0.0 (2026-11-19)

#### Notable changes

**Upgrade**
* Run `docker compose pull`, then `docker compose up -d`. The `migrate` service applies one new migration: Error Origin, User-Agent and client IP on Usage Logs, User-Agent and client IP on Error Captures, and the Provider request id on Attempts. Existing failed Usage Logs get their Error Origin filled in – [30613c8](https://github.com/yhagus/routerlm-oss/commit/30613c80690903253be67fae215369cea449b1c6)
* **Breaking:** the `ALLOW_PRIVATE_UPSTREAMS` env variable is removed. An instance that set it refuses its LAN upstreams after the upgrade until a User turns on "Allow private upstreams" in Settings (ADR 0030). Remove the variable from your `.env` – [d36cd80](https://github.com/yhagus/routerlm-oss/commit/d36cd805aecce33a4aa3781a0a4c72a59d575442)
* **Personal data:** every Usage Log and Error Capture records the client's User-Agent and IP address (resolved through `TRUST_PROXY`), kept as long as the Usage Logs are (ADR 0032). Existing rows get neither – [6218868](https://github.com/yhagus/routerlm-oss/commit/62188684eaba1259d32891b46920391bc3ec7fd2)

**Error Origin**
* Every failed request records its Error Origin: Client, Upstream or Gateway. Successful, cancelled and Fallback-recovered requests have none (ADR 0031). Client error codes and messages are unchanged – [6218868](https://github.com/yhagus/routerlm-oss/commit/62188684eaba1259d32891b46920391bc3ec7fd2), [9ad63e5](https://github.com/yhagus/routerlm-oss/commit/9ad63e5712280074d43d0bbd6026e9d681301757)
* The Overview shows Client, Upstream and Gateway tiles beside the total error rate, each linking to the Usage page filtered to that origin, and stacks the error-rate chart by origin – [c212953](https://github.com/yhagus/routerlm-oss/commit/c2129532b74299709fc1e7b86dbe26a4fb8f1dac), [514f210](https://github.com/yhagus/routerlm-oss/commit/514f21033b1ffc873de9e0283e9152d0181f64a6), [95948ff](https://github.com/yhagus/routerlm-oss/commit/95948ffe3e6ac130f3ef97a00e10ab7777f73bb2)
* The Usage page filters by Error Origin, shows it next to the error code and splits its failed count by origin – [ab62f08](https://github.com/yhagus/routerlm-oss/commit/ab62f08ee62117ed9cb3d1dc1de5720bcee27d2d), [cf92b04](https://github.com/yhagus/routerlm-oss/commit/cf92b04d6ae4e004c8de07fb252cd24ebdbe8155), [f41b6f7](https://github.com/yhagus/routerlm-oss/commit/f41b6f7b171a9bce2d194146aa3fde3a6c140c73)

**Usage Logs**
* A Usage Log has a detail page with its User-Agent, IP and Attempts, each with the request id its Provider returned (`GET /api/usage/:id`) – [1fd6b2a](https://github.com/yhagus/routerlm-oss/commit/1fd6b2ac381b288df5ad94552124df671e9436b1), [51315a1](https://github.com/yhagus/routerlm-oss/commit/51315a1ffde88e73a9a6ca5451d76925829bef17)
* The Usage search also matches User-Agents and IP addresses – [ab62f08](https://github.com/yhagus/routerlm-oss/commit/ab62f08ee62117ed9cb3d1dc1de5720bcee27d2d)
* The Error Capture view shows the User-Agent, IP and Provider request id – [fdad791](https://github.com/yhagus/routerlm-oss/commit/fdad7912e5fc173789ca805818967d29b8f6c496)

**Settings**
* "Allow private upstreams" lets Provider URLs point at private hosts over plain http, changed from the dashboard while the gateway runs – [d36cd80](https://github.com/yhagus/routerlm-oss/commit/d36cd805aecce33a4aa3781a0a4c72a59d575442)

#### Features
* `demo`
  * [d1c78eb](https://github.com/yhagus/routerlm-oss/commit/d1c78eb2868f1bdb6d366e639648e7a4be609a15) feat(demo): record error origin, user-agent and client ip on demo traffic
* `overview`
  * [514f210](https://github.com/yhagus/routerlm-oss/commit/514f21033b1ffc873de9e0283e9152d0181f64a6) feat(overview): count failed requests and share the per-origin predicate
  * [c212953](https://github.com/yhagus/routerlm-oss/commit/c2129532b74299709fc1e7b86dbe26a4fb8f1dac) feat(overview): split failed requests by error origin
* `settings`
  * [d36cd80](https://github.com/yhagus/routerlm-oss/commit/d36cd805aecce33a4aa3781a0a4c72a59d575442) feat(settings): allow private upstreams from a runtime setting (**breaking**)
* `usage`
  * [6218868](https://github.com/yhagus/routerlm-oss/commit/62188684eaba1259d32891b46920391bc3ec7fd2) feat(usage): record error origin, client user-agent, ip and provider request id
  * [1fd6b2a](https://github.com/yhagus/routerlm-oss/commit/1fd6b2ac381b288df5ad94552124df671e9436b1) feat(usage): add usage log detail route with its attempts
  * [cf92b04](https://github.com/yhagus/routerlm-oss/commit/cf92b04d6ae4e004c8de07fb252cd24ebdbe8155) feat(usage): split the summary's failed count by error origin
  * [ab62f08](https://github.com/yhagus/routerlm-oss/commit/ab62f08ee62117ed9cb3d1dc1de5720bcee27d2d) feat(usage): filter usage logs by error origin and search user-agent and ip
  * [30613c8](https://github.com/yhagus/routerlm-oss/commit/30613c80690903253be67fae215369cea449b1c6) feat(usage): add error origin, client user-agent and ip columns
* `web`
  * [f41b6f7](https://github.com/yhagus/routerlm-oss/commit/f41b6f7b171a9bce2d194146aa3fde3a6c140c73) feat(web): filter and badge usage logs by error origin
  * [fdad791](https://github.com/yhagus/routerlm-oss/commit/fdad7912e5fc173789ca805818967d29b8f6c496) feat(web): show user-agent, ip and provider request id on error captures
  * [51315a1](https://github.com/yhagus/routerlm-oss/commit/51315a1ffde88e73a9a6ca5451d76925829bef17) feat(web): add the usage log detail view with its attempts
  * [780cc70](https://github.com/yhagus/routerlm-oss/commit/780cc705a0e300778fe1652d7e4c874adb477c71) feat(web): mirror error origin, user-agent and ip in usage and capture types
  * [95948ff](https://github.com/yhagus/routerlm-oss/commit/95948ffe3e6ac130f3ef97a00e10ab7777f73bb2) feat(web): show overview error rates by origin

#### Bug fixes
* `inference`
  * [9ad63e5](https://github.com/yhagus/routerlm-oss/commit/9ad63e5712280074d43d0bbd6026e9d681301757) fix(inference): close the attempt of a refused stream as interrupted

#### Refactors
* `inference`
  * [c979b90](https://github.com/yhagus/routerlm-oss/commit/c979b90ea471ca2a2933ca7b5562fc45c37ead33) refactor(inference): read upstream response headers once and name the media request
* `usage`
  * [0d9a59c](https://github.com/yhagus/routerlm-oss/commit/0d9a59c0cb594a546939ac11612687c21c899eb7) refactor(usage): build per-origin breakdowns from one helper and predicate
* `web`
  * [fca03ba](https://github.com/yhagus/routerlm-oss/commit/fca03bafa28a4202fd7f7a3d15b9b35f69acf690) refactor(web): share overview tooltip rows and read failedCount
  * [20465d3](https://github.com/yhagus/routerlm-oss/commit/20465d3d0caa2da249184f9b8d5e7bb48a82a3f4) refactor(web): share one attempt outcome label helper

#### Docs
* `adr`
  * [e729279](https://github.com/yhagus/routerlm-oss/commit/e729279a2774e8520d6a1a4592963a4aa290e6a2) docs(adr): define error origin and record client user-agent and ip
* `readme`
  * [dae8801](https://github.com/yhagus/routerlm-oss/commit/dae88012ed2713a9685d6b5b5060faa9e0c81bc3) docs(readme): drop emoji from headings, nav and bullets
  * [8ed6d75](https://github.com/yhagus/routerlm-oss/commit/8ed6d75bf7a320d6ad198cf066056cce0f0b3295) docs(readme): restyle with a centered header, sections and endpoints table
  * [3750dd9](https://github.com/yhagus/routerlm-oss/commit/3750dd9c235c3a1f11a4809ff97bb356f057c023) docs(readme): cover media models, api key management and encryption

#### Tests
* `usage`
  * [53813f6](https://github.com/yhagus/routerlm-oss/commit/53813f6f2151cd8915b004321fe6327c7ace6fcf) test(usage): read attempt request ids from the usage detail API

#### Chores
* `claude`
  * [a41f56b](https://github.com/yhagus/routerlm-oss/commit/a41f56bf5097b7afbec0eb0a8946cb7cab4940ea) chore(claude): add a skill to run the dashboard on demo data
* `license`
  * [eafd431](https://github.com/yhagus/routerlm-oss/commit/eafd4318418c90ecc179b7d83ca2b5c7539af4a8) chore(license): drop 9router attribution from notice
* `scripts`
  * [6fb9e50](https://github.com/yhagus/routerlm-oss/commit/6fb9e5041d799b6f2fd9515faa834200db85bee7) chore(scripts): fail on web copies of backend constants missing a mirror
  * [3dfd792](https://github.com/yhagus/routerlm-oss/commit/3dfd79280eda4443e2f1db424d70fd2afc75e2cd) chore(scripts): check the web copy of error origins

**Full Changelog**: https://github.com/yhagus/routerlm-oss/compare/v4.0.0...v5.0.0

# v4.0.0 (2026-11-19)

## Upgrade

- Run `docker compose pull`, then `docker compose up -d`. The `migrate` service applies six new migrations. They turn each Provider's Protocol and base URL into its chat endpoint, give Models and Upstream Models a Kind, add Alibaba Model Studio's image, speech, transcription and video endpoints, and add API Key encryption and rotation history.
- **Breaking:** the dashboard API describes a Provider by `endpoints`, a list with at most one `{ kind, protocol, baseUrl }` per Model Kind, instead of one `protocol` and `baseUrl`. Scripts that create or edit Providers through `/api/providers` must send `endpoints`. Catalog files use the same shape.
- **Behaviour change:** new API Keys are stored encrypted with `ENCRYPTION_KEY`, as well as hashed, so the dashboard can copy them again (ADR 0029). Keys created before this release can't be copied until they are rotated. Revoking a key drops its encrypted copy.

## Image, speech, transcription and video models

- A Model and an Upstream Model have a Kind: chat, image, speech, transcription or video. Media Kinds are priced per unit (per image, per 1M characters, per audio second, per second of video) instead of per token.
- New endpoints, served through Alibaba Model Studio's DashScope Protocols: `/v1/images/generations` and `/v1/images/edits`, `/v1/audio/speech`, `/v1/audio/transcriptions`, and `/v1/videos` to submit a job, poll it and download the result. A video id is an encrypted handle to the upstream task, so any instance can answer a poll (ADR 0027), and media bytes are relayed rather than handing out upstream URLs (ADR 0028).
- A Parameter Policy can force the watermark on media requests.
- The Playground generates and edits images, synthesizes speech, transcribes audio and runs video jobs.
- Error Captures replace media bytes with placeholders.

## API Keys

- Each key's "…" menu copies the full key, edits its name, expiry and allowed Models, rotates it and revokes it. Rotating keeps the key's settings and usage history and refuses the old key at once.
- A Last rotated column opens each key's rotation history: when, by whom, and which key replaced which.
- Allowed Models is picked from a menu, and the form says plainly when a key allows every Model, including ones added later.

## Providers

- A Provider has one endpoint per Model Kind, each with its own Protocol and base URL, all served by the same Provider Account (ADR 0026).
- New Upstream Models: Gemini 4 Neon; GPT-6.2 Sol and Astra on OpenAI Codex; Qwen Image and Wan 2.7 image models, Wan 3.0 Video and HappyHorse 1.1 (text, image and reference to video), Qwen Audio 3.0 TTS Plus and Qwen Audio 3.0 ASR Flash on Alibaba Model Studio.

## Dashboard

- The Providers list and a Provider's page show its endpoints on one line, as an icon per Model Kind with the Protocol in a tooltip.
- Upstream Models show one Price column for every Kind: the amount over its unit, with every price line, such as cache or per-resolution prices, on hover.
- The endpoint fields in the Provider form no longer overlap, and stack on narrow screens.

## Other

- An Upstream Model's Kind can't change while Routes use it.
- A video download that fails to start answers 502.
- Images up to 1536×1536 are priced at the 1K tier.

# v3.3.0 (2026-11-18)

## Upgrade

- Run `docker compose pull`, then `docker compose up -d`. The `migrate` service applies three new migrations. One merges duplicate Provider Accounts that a single OAuth sign-in created, moving their usage history onto the account it keeps.
- **Behaviour change:** Provider URLs (`baseUrl`, `quotaBaseUrl` and the OAuth login hosts and issuer) must now be https and must not point at localhost, loopback, private or link-local addresses, in Catalog files and in the dashboard. Self-hosters with a LAN upstream, such as Ollama or vLLM, must set `ALLOW_PRIVATE_UPSTREAMS=true` in `.env`. A stored URL that no longer passes is not rewritten, and the gateway refuses to connect to it.
- **Behaviour change:** an upstream 403 now starts a Cooldown instead of disabling the Provider Account. The third 403 in a row, with no successful request between, disables it. A 401 still disables it at once.
- Behind a reverse proxy, set `TRUST_PROXY` (to `true`, or to the proxy's address or subnet). It is off by default, so a forged `X-Forwarded-For` is ignored. Without it, every client appears as the proxy's IP.
- To use more than one CPU, set `BACKEND_PROCESSES` in `.env` to the VM's CPU count. It defaults to 1, as before. It works on Linux hosts only; elsewhere the backend logs a warning and runs one process.

## Performance

- The backend can run several gateway processes on one port (`BACKEND_PROCESSES`). Before, it used one CPU however large the VM was.
- Streams pass through one relay loop instead of eight stages per token, and common stream chunks skip full schema validation.
- Each request waits on Redis less: Cooldown state comes from a per-process copy at most one second old.
- On the k6 benchmark (2 CPUs for the gateway, 1,800 virtual users, a 2.2 s upstream answer), throughput rose from 444 to 644 requests per second and the median latency fell from 3.31 s to 2.37 s. The gateway alone handled 4,825 requests per second, up from 2,081.

## Security

- Every backend instance reloads its snapshot from the database every 30 seconds (`SNAPSHOT_RELOAD_INTERVAL_MS`), and retries a failed reload after a change. A revoked API Key or a disabled Provider now stops working on every instance within that interval, even when the change notice was lost or Redis was down.
- `POST /api/auth/login` allows 10 attempts a minute per client IP and answers 429 beyond that. The count is shared across instances through Redis, and login stays open if Redis is down.
- The gateway does not rate limit `/v1`. Do that in your reverse proxy.
- Login caps the length of the email and password it accepts.
- A failing database health check answers 503 without the database's error text.
- Requests to models.dev no longer follow redirects.

## Providers

- New Providers: Xiaomi MiMo Token Plan (MiMo-V2.6-Pro, MiMo-V2.6-Flash) and Meta AI (Muse Ember 1.0, Muse Wonder 1.0, Muse Spark 1.3, 1.2 and 1.1). Both carry a Terms Risk flag, so they serve requests only while the "Allow terms-risk providers" Setting is on.

## Dashboard

- The Parameter Policy has a thinking budget Cap, which bounds Anthropic `thinking.budget_tokens`. A Cap never fills in a value the client omitted, and the dashboard points out a Cap that has no default.
- Usage Logs keep the names they showed when the request was made. Renaming or deleting a Model, Provider, Provider Account or API Key no longer changes or blanks old rows. A Playground row shows "deleted user" once its User is gone.

## Other

- One OAuth sign-in creates exactly one Provider Account, even when its result is polled twice.
- On SIGTERM the backend now shuts down cleanly instead of stopping at once.
- A stream the gateway cannot translate for the client, such as tool call arguments that arrive interleaved, ends with the client Protocol's error event.
- A usage job that fails for good is removed from Redis.

# v3.2.0 (2026-11-18)

## Upgrade

- Run `docker compose pull`, then `docker compose up -d`. The `migrate` service applies two new migrations.
- **Behaviour change:** Kimi Code, MiniMax M Plan and OpenAI Codex now carry a Terms Risk flag, because their plans may not allow the gateway's use. While the new "Allow terms-risk providers" Setting is off, which is the default, these Providers serve no inference and are not listed to clients. An instance that uses one of them must turn the Setting on in the dashboard Settings page. Each Provider's own enabled flag is untouched.

## Providers

- New Provider: Google Gemini, through its OpenAI-compatible endpoint, with Gemini 4 Hydrogen, Carbon and Argon, Gemini 3.8 Flash, 3.7 Flash and 3.5 Flash Lite.
- New Providers: Command Code and OpenCode Go. OpenCode Go forwards the client's user agent and session to its upstream.
- OpenAI gains GPT-6.2 Astra and GPT-6.2 Sol, with the Fast service tier.

## Dashboard

- A Provider that speaks the OpenAI chat Protocol has a "Forwarded client headers" field, for request headers passed on to the Provider, such as `user-agent`.
- The first page you open in a browser session shows a notice when models.dev lists one of the 5 newest models of your Providers that your Catalog does not hold yet. It only reports; it adds nothing. If models.dev cannot be reached, nothing is shown.

## Other

- The license is now Apache-2.0, up from MIT.

# v3.1.0 (2026-11-17)

## Upgrade

- Run `docker compose pull`, then `docker compose up -d`. The `migrate` service applies one new migration.
- Nothing is breaking. The migration raises an Upstream Model's context size or max output only where it still holds the old Catalog value, so a value you edited is kept.

## Providers

- The Catalog now gives each Upstream Model the most context and output its Provider accepts, not a default. Where a Provider's docs are silent, the figures are models.dev's.
- Kimi K3, K3.1 Pro and K3.1 Pro Highspeed (Moonshot and Kimi Code) can output up to 1,048,576 tokens, up from 131,072, which is only Moonshot's default. On Kimi Code, K3 and K3.1 Pro have a 1,048,576 context, which Pro plans and higher get; on a lower plan, lower the context size of those two models. K3 256K can output up to 262,144.
- OpenAI Codex models take the `max_context_window` of the Codex CLI's model list, 872,000 for eight of them, up from the CLI's default 272,000. GPT-5.5 stays at 272,000.
- DeepSeek models have a 1,048,576 context and a 393,216 max output.
- MiniMax M3 and M3.1 Flash on the M Plan have a 1,000,000 context, up from 524,288. GLM-5.2 on Alibaba has 1,048,576.

# v3.0.0-rc.1 (2026-11-17)

## Upgrade

- **Install from published images.** RouterLM now ships as the images `ghcr.io/yhagus/routerlm-backend` and `ghcr.io/yhagus/routerlm-web` (amd64 and arm64), with a `compose.yaml` attached to each GitHub Release. Installing no longer needs a clone. See ADR 0018 and the README's Quick start.
- **Moving an install made from a clone** keeps its data: `compose.yaml` uses the same project name (`routerlm-oss`) and volume names. In the clone's folder, run `docker compose down`, download the release's `compose.yaml`, add `POSTGRES_PASSWORD` to `.env` (`routerlm` unless you set another one when the database was created), then `docker compose -f compose.yaml up -d`. Keep the same `ENCRYPTION_KEY`. If the folder is not named `routerlm-oss`, also set `COMPOSE_PROJECT_NAME` to its name.
- **Breaking:** `POSTGRES_PASSWORD` has no default in `compose.yaml`; the stack does not start without it.
- **Breaking:** the `ERROR_CAPTURE_RETENTION_DAYS` environment variable is removed. An instance that set it falls back to 7 days until a User changes the Retention Period in the dashboard.

## Dashboard

- The Retention Period of Error Captures is now a Setting you change from the dashboard, from 1 to 365 days. It is 7 days until you change it, and a change applies at the next hourly run without a restart. See ADR 0017.

# v2.1.0 (2026-11-17)

RouterLM 2.1 adds OpenAI Codex as a Provider, Service Tiers, and Indonesian client docs.

## Upgrade

- Run `git pull`, then `docker compose up -d`. The `migrate` service applies seven new migrations and adds the new Catalog rows on start.
- Nothing is breaking. Existing Providers, Models and API Keys keep working.

## Gateway

- A Route can now send to an upstream that uses the OpenAI Responses protocol.
- Service Tiers: a client or a Parameter Policy can ask for the `fast` or `flex` tier. Only OpenAI and OpenAI Codex have Service Tiers, and each maps the tier to its own value. Other Providers ignore the tier. A Parameter Policy can force a tier or forbid one. If the Route's upstream model does not accept the tier, the gateway drops the tier for that Attempt and sends the request anyway. See ADR 0014.
- The Usage Log records the tier that served each request. Cost uses that tier's price when the upstream model has one.

## Providers

- The Catalog adds OpenAI Codex. It accepts only an OAuth login: the operator signs in with a ChatGPT plan through the Codex CLI's device-code flow. See ADR 0013 for the risks.
- OpenAI Codex accounts show a quota meter, with the account's email and plan. A used-up plan is marked exhausted and skipped until its quota resets.
- A Provider states which credential kinds it accepts. You cannot add an API key to OpenAI Codex.
- The OpenAI Provider now has the `fast` and `flex` Service Tiers.
- Every upstream model has a display name.

## Dashboard

- The provider form has a logo picker and the advanced fields.
- The OAuth login settings can be edited for each flow, and the dashboard can sign in to OpenAI Codex.
- Parameter Policies and upstream models can set Service Tiers. Usage shows the served tier and can filter by it.
- The upstream models list groups models that share an id across Providers. It shows the name above the id. Click the name to copy the id.
- Recovered Error Captures show as a success, not as an error.
- The last x-axis label on charts no longer overlaps the tick before it.

## Client docs

- `/docs` is now available in English and Indonesian (`/id/docs`). `/doc` redirects to `/docs`.
- The Errors page calls the JSON error shape an "error body" and explains each field. The Indonesian pages use plain wording and shorter titles.

## Repository

- The README has features, a quick start, and light and dark screenshots.
- The repository has an MIT license.
- `bun run db:seed:demo` seeds demo data for taking the screenshots again.

**Full changelog:** https://github.com/yhagus/routerlm-oss/compare/v2.0.0...v2.1.0

# v2.0.0 (2026-11-16)

RouterLM 2 is a rewrite. The backend is NestJS on Bun with PostgreSQL and Redis. The dashboard is a Nuxt app. The v1 app lives in `legacy/` and its history is in `legacy/CHANGELOG.md`.

## Breaking changes

- v2 needs PostgreSQL and Redis. `docker compose up -d` starts both, with the backend, the worker and the dashboard.
- v2 does not import v1 data. Add Providers, Provider Accounts, Models and API Keys again.
- Set `ENCRYPTION_KEY` before the first start (`openssl rand -base64 32`). Provider Account keys are encrypted with it. Losing it makes them unreadable.
- This release has no npm package and no container image. `@ciwergrp/routerlm` and `ghcr.io/yhagus/routerlm-oss` stay at 1.6.5.

## Gateway

- Clients can call `/v1/chat/completions`, `/v1/messages` and `/v1/responses`. Every request is converted to one internal format and sent to an OpenAI Chat or Anthropic Messages upstream.
- A Model has ordered Routes. If a Route fails, Fallback tries the next one. A failing Provider Account goes into Cooldown. When every account is in Cooldown or exhausted, the gateway answers 429.
- Each Route can override the timeout and the parameter policy of its Model.
- Automatic cache breakpoints and a prompt cache key can be switched on per Model.
- The gateway never stores prompt or response content.

## Providers

- The Catalog ships Alibaba Model Studio Intl, Anthropic, DeepSeek, Kimi Code, MiniMax API, MiniMax M Plan, Moonshot, OpenAI and Xiaomi MiMo. Upstream models show their release date from models.dev.
- Kimi Code works with an API key or with "Sign in with Kimi". The OAuth login stays valid on its own.
- MiniMax M Plan and Kimi Code accounts show quota meters. An exhausted account is skipped until its quota resets.
- The provider detail page has an Accounts tab and a Models tab.

## Dashboard

- First-run setup creates the first user. Users sign in with a session.
- Overview shows usage charts, with an empty state that walks through setup.
- Usage lists every request with its Attempts, totals, multi-value filters and text search.
- Error Captures keep failed requests and recovered Attempts for 30 days (`ERROR_CAPTURE_RETENTION_DAYS`).
- The Playground sends to a Model or straight to an upstream model.
- API Keys, Users, Models, Usage, Error Captures and upstream models use one data table with search, filters, column picker and paging. Filters, range and page are kept in the URL.
- `/docs` has client documentation with tested examples.

## Run

```bash
git clone https://github.com/yhagus/routerlm-oss.git
cd routerlm-oss
echo "ENCRYPTION_KEY=$(openssl rand -base64 32)" > .env
docker compose up -d
```

The dashboard is at http://localhost:3001 and the API at http://localhost:3000.

**Full changelog:** https://github.com/yhagus/routerlm-oss/compare/v1.6.5...v2.0.0
