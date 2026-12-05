# Chat engine internal API

The Rust chat engine reads nothing from PostgreSQL (ADR 0114). When it needs a read that only PostgreSQL can answer, it asks Nest over HTTP. This page is the contract between the two: the Nest side owns it, and the Rust client follows it.

- Controller: `ChatEngineInternalController` (`src/chat-engine/chat-engine-internal.controller.ts`), added by `ChatEngineModule.overHttp()`.
- Served by the `all` and `inference` backend roles, never by `admin` (`ROLE_IMPORTS` in `src/app.module.ts`).
- Base URL: the engine's `CHAT_ENGINE_INTERNAL_API_URL`, the address of the `inference` role on the compose network (for example `http://inference:3000`). Every path below starts with `/internal/chat-engine`.

## Access

There is no authentication. The network boundary is the only guard, the same one that keeps `/api` private (ADR 0094): Caddy answers every `/internal/*` path with an empty 404, and the role containers publish no host ports, so only services on the compose network reach these paths. Never route `/internal/*` from an edge proxy, and never put these endpoints under `/v1` or `/api`.

## Errors

Errors use Nest's default exception body, not the inference error shape:

```json
{ "statusCode": 400, "message": "Validation failed (uuid is expected)", "error": "Bad Request" }
```

| Status | When |
| --- | --- |
| 400 | A path parameter or the request body is malformed, such as an API Key id that is not a UUID. |
| 404 | The path or method is not served (also what every role but `all` and `inference` answers), or the resource it names does not exist. |
| 500 | PostgreSQL could not answer. The engine must not serve the client request on a guess: the Spend Limit check is never skipped. |

## Recompute an API Key's Spend Limit flag

`POST /internal/chat-engine/api-keys/{apiKeyId}/spend-limit-flag`

The Spend Limit flag lives in Redis at `routerlm:spend-limit-reached:{apiKeyId}`: `1` (reached) or `0` (not reached), with a 600-second expiry. Before serving a request from an API Key that has a Spend Limit, the engine reads the flag. On `0` it goes on. When the flag is missing or `1`, it calls this endpoint and waits for the answer, the same path Nest takes (`SpendLimitFlags.isReached` in `src/spend-limits/providers/spend-limit-flags.ts`). The endpoint reads `spent >= spend_limit` from PostgreSQL, writes the flag with the same value and expiry Nest writes, and answers.

Request: no body. `apiKeyId` is the API Key's id (a UUID) from the snapshot.

Response `200`:

```json
{ "isReached": true }
```

| Field | Type | Meaning |
| --- | --- | --- |
| `isReached` | boolean | `true` when the key has spent its Spend Limit or more. The engine then refuses the request with Nest's `402` `spend_limit_reached` error, message `This API Key has reached its Spend Limit`. |

An API Key with no Spend Limit, or one that no longer exists, answers `false` and writes `0`, as Nest does. A failed flag write in Redis is logged and the answer is still returned.

Request:

```sh
curl -X POST http://inference:3000/internal/chat-engine/api-keys/0b9d2c1e-5f8a-4a57-9a43-2f6d1f3c8e10/spend-limit-flag
```

## Recompute a Model Allowance's Spend Limit flag

`POST /internal/chat-engine/model-allowances/{modelAllowanceId}/spend-limit-flag`

The Model Allowance flag lives in Redis at `routerlm:model-allowance-spend-limit-reached:{modelAllowanceId}`, with the same value format, 600-second expiry and rule as the key flag above. Before serving a request to a Model that sits in a Model Allowance with a Spend Limit, the engine reads this flag, calls this endpoint when it is missing or `1`, and refuses with `402` `model_allowance_spend_limit_reached` when the answer is `true`. Nest's `SpendLimitFlags.isAllowanceReached` uses the same key and fallback.

Request: no body. `modelAllowanceId` is the Model Allowance's id (a UUID) from the snapshot.

Response `200`:

```json
{ "isReached": true }
```

An id that no longer exists answers `false` and writes `0`, as Nest does. A failed internal call is an internal error to the engine, never a pass.

Request:

```sh
curl -X POST http://inference:3000/internal/chat-engine/model-allowances/5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f/spend-limit-flag
```

## Read an OAuth Login's access token

`POST /internal/chat-engine/provider-accounts/{providerAccountId}/oauth-login-token`

A Provider Account that holds an OAuth Login (its snapshot `credential.kind` is `oauth-login`) carries no token in the snapshot. The engine asks for it here before an Attempt, caches the answer until shortly before `expiresAt`, and asks again with `rejectedAccessToken` once after the Provider answers an Attempt with 401. Nest keeps everything that touches the stored login, exactly as on its own inference path (`ProviderAccountCredentials` in `src/upstream/providers/provider-account-credentials.ts`):

- It reads the login from PostgreSQL and refreshes it when it is past half its lifetime or has under 300 seconds left.
- Every refresh runs under the per-account refresh lock (`OauthRefreshLock`, a `@nestjs/locks` lock on `oauth-refresh:{providerAccountId}`), so calls that arrive together, from either engine, refresh once and all get the new token.
- When the auth host refuses the refresh, Nest disables the Provider Account with a `Sign in again` reason before it answers `409`.
- When the auth host does not answer but the stored token has not expired, Nest answers the stored token, as it serves with it.

Request body (JSON, required; send `{}` for a plain read):

| Field | Type | Meaning |
| --- | --- | --- |
| `rejectedAccessToken` | string, optional | Force a refresh: the access token the Provider just answered 401 to. Nest refreshes unless the stored token already differs from it (another caller refreshed first), and answers the current token either way. Send it once per Attempt, as Nest retries an Attempt once. |

Response `200`:

```json
{
  "accessToken": "eyJhbGciOi...",
  "expiresAt": "2026-12-05T13:00:00.000Z",
  "identityHeaders": { "originator": "codex_cli_rs", "version": "0.169.0", "session-id": "4f0c...", "chatgpt-account-id": "chatgpt-account-0123" },
  "promptCacheKeyHeaderNames": ["session-id", "thread-id"]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `accessToken` | string | The bearer credential for the upstream request, sent the way the Provider's auth style says (as an API key would be). |
| `expiresAt` | ISO 8601 string | When the token expires. Cache the answer until shortly before it, never past it. |
| `identityHeaders` | object of string to string | Headers the upstream request carries for this login: the CLI identity of a Kimi Code login (`x-msh-*`, `user-agent`), or the Codex CLI identity and `chatgpt-account-id` of an OpenAI Codex login. Empty for a Freepi login. A Codex login's `session-id` is a fresh UUID on every read, so Nest sends a new one per Attempt; an engine that reuses a cached answer should put a new UUID there per Attempt. |
| `promptCacheKeyHeaderNames` | array of strings | Headers that carry the request's prompt cache key, overriding `identityHeaders` of the same name when the request has one (`promptCacheKeyHeadersOf` in `src/upstream/models/provider-account-credential.ts`). Empty except for OpenAI Codex. |

Refusals, and the Attempt failure the engine records for each (the same as `asAttemptFailure` in `src/inference/providers/attempt-runner.ts`):

| Status | When | Attempt failure |
| --- | --- | --- |
| `404` | The Provider Account does not exist, or holds an API key instead of an OAuth Login. | none: the engine's snapshot is out of date; skip the account. |
| `409` | The auth host refused to refresh the login. Nest has already disabled the Provider Account. | `unauthorized`, with the body's `message` as the error. |
| `503` | The login cannot be used for now: the auth host did not answer and the token has expired, the refresh lock is unreachable or another refresh did not finish within 45 seconds, the stored login is incomplete, or the Provider no longer offers OAuth Login. | `connection_error`, with the body's `message` as the error. |

Request:

```sh
curl -X POST http://inference:3000/internal/chat-engine/provider-accounts/6a1f0e9c-3b52-4d7e-8f21-9c4b7a0d5e33/oauth-login-token \
  -H 'Content-Type: application/json' \
  -d '{"rejectedAccessToken": "eyJhbGciOi..."}'
```

## Adding an endpoint

Add the route to `ChatEngineInternalController` under the same prefix, with a command or query handler in `src/chat-engine/`, and document it here in its own section.
