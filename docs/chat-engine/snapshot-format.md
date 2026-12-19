# Chat engine snapshot format

The queue worker publishes the Snapshot (`src/snapshot/models/snapshot.ts`) for the Rust chat engine (ADR 0114). This page is the contract between the two: the Nest side owns it, and the Rust loader follows it.

- Writer: `SnapshotPublisher` (`src/snapshot/providers/snapshot-publisher.ts`), registered only in the queue worker. It is the only writer.
- Serializer: `publishedSnapshotOf` (`src/snapshot/models/published-snapshot.ts`). Every Map, Date and zod parse result is converted by hand there; nothing relies on `JSON.stringify` of a Map.
- When: after every successful snapshot reload in the worker, which happens at boot, on the snapshot change channel `routerlm:snapshot-changed` and every `SNAPSHOT_RELOAD_INTERVAL_MS`. A failed reload publishes nothing, so the key keeps the last good snapshot.

## Redis

| What | Value |
| --- | --- |
| Key | `routerlm:chat-engine:snapshot`, a string holding the JSON document below, no expiry |
| Announce channel | `routerlm:chat-engine:snapshot-published` |
| Announce message | `{"formatVersion":6,"publishId":"<uuid v4>"}` |

The worker writes the key, then announces. A reader re-reads the key on any announce message; the message body is informational.

## Before the first snapshot

Until a replica holds a snapshot, its `GET /health` answers 503 and every chat route answers 503 with the header `x-routerlm-chat-engine: not-ready`. Caddy's chat engine tier (`:3100` in the Caddyfiles) re-sends such a request to inference with the body it kept, so a replica that starts under `--scale chat-engine=N` never fails a chat request for lack of a snapshot.

## Format version

`formatVersion` is `6`. Bump it on any change an older reader would misread: a field removed, renamed or retyped, a value's meaning changed, or a new field the engine must honour to behave like Nest. Adding a field the engine may safely ignore does not bump it. A reader refuses a version it does not know and keeps its previous snapshot. Version `2` adds `modelAllowances` to each API Key; the engine enforces them, so it must not read version `1`. Version `3` adds `modelGroupIds` and `priority` to each Model Allowance and lets Model Allowances overlap; a Model Allowance then also holds the Models in those groups, and a request spills over between the ones holding its Model, so a version `2` reader would leave Models unlimited or charge the wrong Model Allowance. Version `4` adds the owning User (`userId`) to every API Key, Model, Provider, Provider Account and Upstream Model (ADR 0125); inference resolves only inside the API Key owner's workspace, so a version `3` reader would route one User's request through another User's Models and Provider Accounts.

Version `6` adds per-model deadlines for direct chat attempts. Both engines must honor them.

Version `5` adds the Persona prefixes that both engines must send for chat Models.

## Conventions

- Dates are ISO 8601 strings in UTC with milliseconds (`2026-12-05T10:00:00.000Z`), or `null` where the field is nullable.
- Pricing Window validity (`validFrom`, `validUntil`) is a wall-clock string `YYYY-MM-DDTHH:MM` in the window's `timeZone`, or `null`, not an instant.
- Maps become arrays of objects that carry their key as a field. Array order is meaningful where noted.
- Prices are JSON numbers (USD per million tokens unless the name says otherwise), or `null` when unset.
- Shapes marked "as stored" are JSONB values copied from PostgreSQL unchanged; their TypeScript type is named so the Rust side can mirror it.

## Document

```jsonc
{
  "formatVersion": 6,
  "publishedAt": "<ISO date>",
  "snapshot": {
    "apiKeys": [ApiKey],
    "providers": [Provider],
    "upstreamModels": [UpstreamModel],
    "models": [Model],
    "allowsPrivateUpstreams": false,
    "capturesPrompts": false,
    "affinityIdleMinutes": 60,
    "affinityGraceSeconds": 0,
    "responseCacheTtlSeconds": 86400,
    "concurrencyWaitSeconds": 60
  }
}
```

Settings at the top level are already resolved (stored value or default):

| Field | Setting | Use |
| --- | --- | --- |
| `allowsPrivateUpstreams` | private upstreams | ADR 0030 private-upstream rule |
| `capturesPrompts` | `captureRequestPrompts` | whether Error Captures carry the request body |
| `affinityIdleMinutes` | `affinityIdleMinutes` | Affinity |
| `affinityGraceSeconds` | `affinityGraceSeconds` | Affinity |
| `responseCacheTtlSeconds` | `responseCacheTtlSeconds` | Response Cache |
| `concurrencyWaitSeconds` | `concurrencyWaitSeconds` | how long a request waits for a Concurrency Limit slot |

The terms-risk setting does not appear: it is already folded into each Provider's `isUsable` and `isRefusedForTermsRisk`.

## Workspaces

Every API Key, Model and Provider Account belongs to one User, and a Provider or Upstream Model is either global (`userId` null) or a User's custom entry (ADR 0125). The owner of a request is its API Key's `userId` (the Playground uses the session User). Resolution never leaves the owner's workspace:

1. `<model>` and `<groupSlug>/<model>` look up only the owner's Models. Another User's Model of that name is `model_not_found`.
2. Direct Upstream Access `upstream/<providerSlug>/<upstreamModelId>` (only when the owner has no Model of that exact name) picks, among Providers with that slug, the owner's own one, else the global one; then, among that Provider's Upstream Models with that `upstreamModelId`, the owner's own one, else the global one. It is reachable only if the Upstream Model `isEnabled`, the Provider `isUsable`, both are visible (`userId` null or the owner), and the owner has an enabled Provider Account on that Provider.
3. Every Provider Account choice (Route paths, Direct Upstream paths, Affinity tiers, cooldown and affinity lookups, the `/v1/models` direct listing) considers only accounts whose `userId` is the owner. The owner of a Route path is its Model's `userId`.
4. Pricing a served model name that differs from the routed one looks it up among the routed Provider's Upstream Models with the same own-first-then-global rule.
5. Global gates are unchanged: a Provider's `isUsable` and the settings apply to every User.

Redis keys for the Response Cache, Affinity and Concurrency Limits are already scoped by API Key or holder and do not change.

### ApiKey

One per API Key that is not revoked and whose Integration (if any) is not disabled. Nest's `apiKeysByKeyId` map is keyed by `keyId`, so a lookup builds a map from `keyId`.

| Field | Type | Notes |
| --- | --- | --- |
| `keyId` | string | the public lookup id inside the presented key |
| `id` | uuid | |
| `name` | string | |
| `hash` | string | verifier for the secret part, as `ApiKeyAuth` checks it |
| `expiresAt` | ISO date or null | |
| `allowedModelIds` | uuid[] | |
| `allowedModelGroupIds` | uuid[] | |
| `userId` | uuid | owner; a customer key carries its Integration's owner |
| `hasDirectUpstreamAccess` | boolean | |
| `customer` | object or null | `KeyCustomer` (`src/api-keys/models/api-key.ts`): `integrationId`, `integrationName`, `integrationAllowance` (`allowedModelIds`, `allowedModelGroupIds`), `integrationHasDirectUpstreamAccess`, `customerId` |
| `spendLimit` | number or null | |
| `spendLimitMode` | `cap` or `fallback` | how the Spend Limit interacts with Model Allowances; absent means `cap` |
| `requestRate` | integer or null | |
| `concurrencyLimit` | integer or null | |
| `hasResponseCache` | boolean | |
| `modelAllowances` | ModelAllowance[] | the key's Model Allowances, ordered by creation (`createdAt`, then `id`); each has `id` (uuid), `label` (string or null), `modelIds` (uuid[]), `modelGroupIds` (uuid[]), `spendLimit` (number or null), `requestRate` (integer or null), `concurrencyLimit` (integer or null), `priority` (integer or null). A Model Allowance holds the Models in `modelIds` directly and the Models whose `groupIds` meet its `modelGroupIds`; several may hold one Model. The engine sorts those holding the resolved Model: holding it directly before through a Model Group; then fewer entries (`modelIds` for a direct hold, `modelGroupIds` for a group hold); then `priority` ascending, null last; then position in this list. It selects the first whose Spend Limit is not reached (null never is) and enforces that one's Request Rate and Concurrency Limit (ADRs 0116, 0121). |

### Provider

One per Provider that has at least one Upstream Model in the snapshot. Upstream Models refer to it by `providerId`.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `slug` | string | unique among global Providers; a custom slug may repeat across Users |
| `userId` | uuid or null | null for a global Provider, else the User who owns this custom Provider |
| `name` | string | |
| `endpoints` | `{ kind, protocol, baseUrl }[]` | as stored |
| `authStyle` | `"bearer"` or `"x-api-key"` | |
| `quirks` | object | `{ "isValid": true, "quirks": StoredProviderQuirks }` or `{ "isValid": false, "error": "<message>" }`. An invalid value fails only the requests that use this Provider (ADR 0071). `StoredProviderQuirks` is in `src/catalog/schemas/catalog.schema.ts` |
| `serviceTierValues` | object | `ServiceTierValues`: service tier name to upstream value, as stored |
| `isUsable` | boolean | |
| `isRefusedForTermsRisk` | boolean | |
| `providerAccounts` | ProviderAccount[] | ordered by priority, then creation; order matters |

ProviderAccount: `id`, `userId` (uuid, the owner), `name`, `credential`, `priority` (integer), `isEnabled`, `plan` (string or null), `paysBeyondPlan` (boolean), `concurrencyLimit` (integer or null).

`credential` is one of:

- `{ "kind": "api-key", "encryptedKey": "v1...." }`: the key encrypted with `ENCRYPTION_KEY` (AES-256-GCM, `v1.` format of `ProviderKeyCipher`). Never plaintext.
- `{ "kind": "oauth-login" }`: no token in the snapshot; the engine asks Nest's internal API for it.

Accounts of kind `api-key` without a stored key are left out.

### UpstreamModel

| Field | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `providerId` | uuid | refers to `providers[].id` |
| `upstreamModelId` | string | the model name the upstream knows |
| `userId` | uuid or null | null for a global Upstream Model, else the User who owns this custom one (it may sit on a global Provider) |
| `kind` | `ModelKind` | `chat`, `image`, `speech`, `transcription`, `video` |
| `protocols` | `UpstreamProtocol[]` | |
| `capabilities` | `Capability[]` | |
| `contextSize`, `maxOutputTokens` | integer or null | |
| `connectTimeoutMs`, `firstTokenTimeoutMs`, `totalTimeoutMs` | positive integer or null | Direct chat only. Null uses the default. Routed attempts use the Route settings independently. |
| `inputPrice`, `outputPrice`, `cacheReadPrice`, `cacheWritePrice` | number or null | |
| `serviceTiers` | string[] | |
| `tierPrices` | object | service tier to `TierPrices`, as stored |
| `pricingWindows` | PricingWindow[] | enabled Pricing Windows attached to this Upstream Model |
| `unitPrices` | object | `UpstreamModelUnitPrices` (`src/usage/models/usage-job.ts`) |
| `sizes`, `resolutions` | string[] or null | |
| `maxInputImages`, `minDurationSeconds`, `maxDurationSeconds` | integer or null | |
| `planCoverage` | string[] or null | |
| `isEnabled` | boolean | |
| `createdAt` | ISO date | |

Nest also indexes Providers by slug (`providersBySlug`, slug to Provider[]) and Upstream Models by Provider (`upstreamModelsByProviderId`), used by Direct Upstream Access. They are not serialized: build them from `providers[]` and `upstreamModels[]`, and apply the rules under Workspaces.

PricingWindow: `name`, `timeZone`, `ranges` (`PricingWindowRange[]`, as stored), `isEnabled`, `validFrom`, `validUntil` (wall-clock strings, see Conventions), `windowPrices` (`inputPrice`, `outputPrice`, `cacheReadPrice`, `cacheWritePrice`, each number or null).

### Model

One per Model of every User; several may share a `name`. Nest's `modelsByOwnerId` map is keyed by `userId`, then `name`.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | uuid | |
| `name` | string | unique per owner |
| `userId` | uuid | owner |
| `kind` | `ModelKind` | |
| `isEnabled` | boolean | |
| `parameterPolicy` | object | `ParameterPolicy` (`src/db/schemas/routing.ts`), as stored |
| `hasAutomaticCacheBreakpoints` | boolean | |
| `createdAt` | ISO date | |
| `groupIds` | uuid[] | |
| `personaPrefixes` | object | requested Model name (bare or group-qualified) to ordered system text parts, empty when disabled |
| `groupSlugs` | string[] | sorted |
| `routes` | Route[] | ordered by priority, then creation; order matters |

Route: `id`, `priority`, `isEnabled`, `parameterPolicyOverride` (`ParameterPolicy` or null), `connectTimeoutMs`, `firstTokenTimeoutMs`, `totalTimeoutMs` (integer or null), `upstreamModelId` (refers to `upstreamModels[].id`, always present in the same document and of the Model's `kind`).
