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
| 400 | A path parameter is malformed, such as an API Key id that is not a UUID. |
| 404 | The path or method is not served (also what every role but `all` and `inference` answers). |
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

## Adding an endpoint

Add the route to `ChatEngineInternalController` under the same prefix, with a command or query handler in `src/chat-engine/`, and document it here in its own section. The OAuth Login access token endpoint (#127) goes here next.
