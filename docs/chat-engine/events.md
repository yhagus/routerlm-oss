# Chat engine events

The Rust chat engine writes nothing to PostgreSQL (ADR 0114). After it answers the client, it appends an event to a Redis Stream, and one consumer group in the queue worker runs the Nest write path for it. This page is the contract between the two: the Nest side owns it, and the Rust producer follows it.

- Consumer: `ChatEngineEventConsumer` (`src/chat-engine/jobs/chat-engine-event-consumer.ts`), registered only in the queue worker through `ChatEngineModule.inWorker()`.
- Envelope parser and constants: `src/chat-engine/models/chat-engine-events.ts`.
- Applied-once ledger for Provider Account events: `src/chat-engine/providers/applied-chat-engine-events.ts`.
- Test support: `tests/support/chat-engine-events.ts` appends events the way the engine does.

## Redis

| What | Value |
| --- | --- |
| Stream key | `routerlm:chat-engine:events` |
| Consumer group | `queue-worker`, created by the worker at boot from id `0` with `MKSTREAM` (so events appended before the first worker starts are read) |
| Entry fields | one field, `event`, holding the JSON envelope below as a string |
| Append | `XADD routerlm:chat-engine:events MAXLEN ~ 100000 * event <json>` |

### Maximum length

The producer caps the stream with `MAXLEN ~ 100000` (approximate trimming, which Redis does cheaply). At about 2 KB an event that bounds the stream near 200 MB of Redis memory. Trimming removes the oldest entries whether or not the worker has read them, so a queue worker that is down for longer than 100,000 requests take loses the oldest events. At 500 requests per second that is a little over three minutes. Raise the cap here and in the engine together if that window is too short.

## Delivery

- Delivery is at least once. The worker reads with `XREADGROUP ... >` and acknowledges an entry with `XACK` only once its write committed, or once it decided to skip it.
- An entry whose write fails stays pending. Every 30 seconds a worker claims entries that have been pending for more than 60 seconds (`XPENDING ... IDLE` then `XCLAIM`), so the events of a crashed or stuck worker are retried by another one. After 5 deliveries an entry is logged as an error and acknowledged without a write, so one poisoned event cannot block the group.
- Several queue workers share the group; each consumes under its own random consumer name.

## Envelope

```json
{
  "id": "6f1c7a0e-2a52-4c1b-9d0e-3a8f8b8c1d2e",
  "formatVersion": 1,
  "kind": "usage-log",
  "payload": { }
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string, UUID | Identifies this event in logs. A redelivery of the same event carries the same id. |
| `formatVersion` | integer | The envelope and payload format, `1` today. |
| `kind` | string | What the payload is: `usage-log`, `provider-account-failure`, `provider-account-disable` or `provider-account-exhausted`. |
| `payload` | object | The kind's payload. |

### Versioning

`formatVersion` is `1`. Bump it on any change an older worker would misread: a payload field removed, renamed or retyped, or a value whose meaning changed. Adding an optional field the worker may ignore does not bump it. A new `kind` does not bump it either.

A worker that reads an unknown `formatVersion` or an unknown `kind` logs a warning and acknowledges the entry without a write. A malformed entry (not JSON, no `event` field, or an envelope missing a field) is treated the same way. Deploy a worker that knows a new version or kind before the engine that sends it.

## Idempotency

A write skips an event that was already handled. For `usage-log` the key is `payload.usageLogId`: it is the Usage Log row's primary key, and the worker inserts with `ON CONFLICT DO NOTHING` and skips the Attempts, Error Captures and API Key spend of a row that already exists. The engine generates `usageLogId` once per client request and puts the same value in every redelivery or re-append of that request's event. Two different requests must never share one.

Provider Account events are applied once per event `id`. Before running one, the worker sets `routerlm:chat-engine:applied-event:<id>` with `SET ... NX PX 30000`; a delivery that finds the key already set is acknowledged without running. Once the event ran, the key is rewritten to live one hour, longer than the last redelivery can come (5 deliveries, each after 60 seconds idle and a 30-second sweep). If running fails, the key is deleted so the redelivery runs it; if the worker crashes mid-run, the 30-second claim expires before another worker reclaims the entry at 60 seconds idle. A Redis key rather than a table, because the events touch only rows that already exist and the duplicates come within minutes: an engine re-append after a lost `XADD` reply, or a redelivery after a worker crash. The ledger matters most for disables: without it, a redelivery could disable again an account an operator re-enabled in between.

The engine therefore generates one `id` per observed failure and reuses it in every re-append of that event. Two failures, even of the same account a millisecond apart, get two ids.

## `usage-log` payload

The payload is the `UsageJob` the Nest inference path enqueues today (`src/usage/models/usage-job.ts`, built by `UsageMeter` in `src/inference/models/usage-meter.ts`), serialized with `JSON.stringify`. The worker passes it to the same `UsageWriter.writeUsage` the BullMQ usage job runs and trusts its shape the way the BullMQ job trusts its data: it checks only that the payload is an object with a `usageLogId`.

Conventions:

- Instants are ISO 8601 strings in UTC with milliseconds (`2026-12-05T10:00:00.000Z`). There are no JSON `Date` objects.
- Every field is present. Nullable fields are `null`, never omitted.
- Enumerations are the string values of the PostgreSQL enums in `src/db/schemas/records.ts` and `src/db/schemas/upstream.ts`, named below by their TypeScript constant.
- Numbers are JSON numbers. Prices are USD per million tokens unless the name says otherwise.

| Field | Type | Meaning |
| --- | --- | --- |
| `usageLogId` | UUID string | The Usage Log id; the idempotency key. |
| `receivedAt` | ISO string | When the engine received the request; becomes the Usage Log's `createdAt`. |
| `caller` | object | Who sent the request; see Caller. |
| `modelId` | UUID string or null | Our Model, once the requested name resolved to one. |
| `modelName` | string or null | Our Model's name, as the Usage Log shows it. |
| `requestedModelName` | string or null | The `model` the client sent, verbatim. |
| `clientProtocol` | `CLIENT_PROTOCOLS` | `openai-chat`, `anthropic-messages` or `openai-responses` for the chat engine. |
| `isStreamed` | boolean | The client asked for a stream. |
| `httpStatus` | integer | The status the client got. |
| `errorCode` | `GATEWAY_ERROR_CODES` or null | The gateway error code of a refused or failed request. |
| `errorOrigin` | `ERROR_ORIGINS` or null | `client`, `upstream` or `gateway`; `null` on success. |
| `userAgent` | string or null | The client's `User-Agent`, cut to 512 characters. |
| `clientIp` | string or null | The client address resolved through `TRUST_PROXY` (ADR 0032), never the raw `X-Forwarded-For`. |
| `servedBy` | object or null | The Attempt that answered; see ServedBy. `null` when nothing was served. |
| `usage` | object or null | Token usage the upstream reported; see TokenUsage. |
| `units` | object or null | Media units; always `null` for chat. |
| `requestBytes` | integer | Size of the client's request body. |
| `responseBytes` | integer | Size of the body sent to the client. |
| `timeToFirstTokenMs` | integer or null | Streams only: from receipt to the first token sent. |
| `isReasoningStreamed` | boolean | Reasoning was streamed to the client. |
| `finishReason` | `FINISH_REASONS` or null | Why generation stopped. |
| `sentParameters` | object or null | `{ maxOutputTokens, reasoningEffort, thinkingBudgetTokens }` as sent upstream, each nullable. |
| `toolCount` | integer | Tools the client offered. |
| `toolCallCount` | integer | Tool calls in the answer. |
| `durationMs` | integer | From receipt to the end of the response. |
| `slotWaitMs` | integer | Time spent waiting for a Concurrency Limit slot. |
| `isCancelled` | boolean | The client disconnected before the end. |
| `isServedFromResponseCache` | boolean | The answer came from the Response Cache. |
| `attempts` | array | Every Attempt in order; see AttemptRecord. |
| `errorCapture` | object or null | See ErrorCaptureRecord; scrubbed of secrets, request body only when the prompt-capture Setting is on. |

Caller, discriminated by `kind`:

- `{ "kind": "api-key", "apiKeyId", "apiKeyName", "customer": null | { "integrationId", "integrationName", "customerId" } }`
- `{ "kind": "playground", "userId", "userEmail" }` (never sent by the engine)
- `{ "kind": "unidentified" }` when no API Key was accepted.

ServedBy: `routeId` (UUID or null), `upstreamModelId`, `upstreamModelName`, `providerSlug`, `providerName`, `providerAccountId`, `providerAccountName`, `servedModelName` (string or null), `upstreamProtocol` (`UPSTREAM_PROTOCOLS`), `serviceTier` (string or null), `prices` (`{ inputPrice, outputPrice, cacheReadPrice, cacheWritePrice }`, each number or null), `pricingWindowName` (string or null), `unitPrices` (`{ pricePerImage, pricePerImageBySize, pricePerInputImage, pricePerSecondByResolution, pricePerMillionCharacters, pricePerAudioSecond }`, each null for chat).

TokenUsage: `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `reasoningTokens`, `creditCost`, each a number or null.

AttemptRecord: the six ServingTarget fields of ServedBy (`routeId` through `providerAccountName`), plus `startedAt` (ISO string), `upstreamProtocol` (`UPSTREAM_PROTOCOLS` or null), `upstreamStatus` (integer or null), `failureReason` (`RECORDED_ATTEMPT_FAILURES` or null), `durationMs` (integer), `upstreamRequestId` (string or null).

ErrorCaptureRecord: `requestCaptureId` (UUID), `request` (`{ headers: { [name]: string }, body: string }`), `failedAttempts` (array of `{ captureId: UUID, attemptIndex: integer into attempts, upstreamResponse: null | { headers, body } }`).

## Provider Account events

When an Attempt fails, the Nest inference path (`AttemptRunner.afterFailedAttempt`, `src/inference/providers/attempt-runner.ts`) writes to Redis inline and to PostgreSQL in the background. The engine splits the same work the same way: it does the Redis writes itself, before it moves to the next Attempt, so the next request on either engine skips the account; and it appends one event for the PostgreSQL part, which the worker runs through the same Nest code.

Which event, by Attempt failure reason (the `ATTEMPT_FAILURE_REASONS` values):

| Failure | Engine writes to Redis | Engine appends |
| --- | --- | --- |
| `bad_request`, `not_in_plan` | nothing | nothing |
| `rate_limited`, `server_error`, `timeout`, `connection_error`, `stream_interrupted` | a Cooldown | `provider-account-failure` |
| `unauthorized` with upstream status 403, refusal count below 3 | a refusal count, then a Cooldown | `provider-account-failure` |
| `unauthorized` with upstream status 403, third refusal | a refusal count, then the reset of the count | `provider-account-disable`, cause `repeated-refusals` |
| `unauthorized`, any other status, API Key account | nothing | `provider-account-disable`, cause `refused-key` |
| `unauthorized`, any other status, OAuth Login account (after the one retry with a refreshed login) | nothing | `provider-account-disable`, cause `sign-in-again` |
| `exhausted` | the Exhausted mark | `provider-account-exhausted` |

`lastError` in every payload is `<failure reason>: <failure message>`, as Nest builds it; the worker cuts it to 500 characters. Every field is present.

### `provider-account-failure` payload

| Field | Type | Meaning |
| --- | --- | --- |
| `providerAccountId` | UUID string | The Provider Account the Attempt failed on. |
| `lastError` | string | Shown as the account's last error. |

The worker runs `ProviderAccountHealth.recordFailure`: it sets the account's `lastError` and `lastErrorAt` (the time the worker ran it). There is no failure counter in PostgreSQL; the Cooldown streak lives in Redis.

### `provider-account-disable` payload

| Field | Type | Meaning |
| --- | --- | --- |
| `providerAccountId` | UUID string | The Provider Account to disable. |
| `cause` | `refused-key`, `repeated-refusals` or `sign-in-again` | Why; see the table above. |
| `upstreamStatus` | integer or null | The upstream's HTTP status; part of the `refused-key` reason. |
| `lastError` | string | Shown as the account's last error. |

The worker runs `ProviderAccountHealth.disable` with the reason Nest writes for that cause (`disabledReasonOf` in `src/upstream/models/disabled-reason.ts`), so the dashboard shows the same text whichever engine saw the failure. Disabling also reloads the Snapshot, which reaches the engine through the snapshot key. The engine sends causes, not reason text: the text stays in one place.

### `provider-account-exhausted` payload

The same two fields as `provider-account-failure`. The worker records the failure, then runs `ReadProviderAccountQuotaCommand`, which stores the Quota Meters and sets or ends the Exhausted mark from them (or records the quota error). A failed reading is logged and the event acknowledged, as on Nest. `MarkProviderAccountExhaustedCommand` writes only to Redis, so the engine does that step itself and the event carries no `until`.

### Redis writes the engine does itself

These are the keys of `CooldownStore` (`src/upstream/providers/cooldown-store.ts`); account ids are UUIDs and times are Unix milliseconds.

- Cooldown (`startCooldown`): `INCR routerlm:cooldown-streak:<id>` gives the streak; the duration is `min(5000 * 2^(streak-1), 300000)` ms, raised to the upstream's `Retry-After` (seconds or an HTTP date) capped at one hour (`cooldownDurationMs` in `src/upstream/models/cooldown.ts`). Then in one `MULTI`: `PEXPIRE routerlm:cooldown-streak:<id> <duration + 600000>` and `SET routerlm:cooldown:<id> "<endsAt>:<reason>" PX <duration>`.
- Refusal count (`countRefusal`): `INCR routerlm:refusal-count:<id>` then `PEXPIRE ... 3600000`. At 3 the engine `DEL`s it and disables instead of starting a Cooldown. A successful Attempt `DEL`s it too (`resetRefusalsAfterSuccess`).
- Exhausted mark (`markExhausted`): `SET routerlm:cooldown:<id> "<until>:exhausted" PX <until - now>`, skipped when `until` is not in the future. `until` is the upstream error's `resets_at` (Unix seconds) when it has one (`exhaustedUntilOf` in `src/inference/models/quota-exhausted-error.ts`), otherwise now plus 60 seconds, the time the quota reading takes to set it properly.
- Both engines read `routerlm:cooldown:<id>` to skip an account; a Nest replica may keep its local copy for up to 1 second (`LOCAL_COPY_MAX_AGE_MS`).
