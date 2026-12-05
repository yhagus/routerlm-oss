# Chat engine events

The Rust chat engine writes nothing to PostgreSQL (ADR 0114). After it answers the client, it appends an event to a Redis Stream, and one consumer group in the queue worker runs the Nest write path for it. This page is the contract between the two: the Nest side owns it, and the Rust producer follows it.

- Consumer: `ChatEngineEventConsumer` (`src/chat-engine/jobs/chat-engine-event-consumer.ts`), registered only in the queue worker through `ChatEngineModule.inWorker()`.
- Envelope parser and constants: `src/chat-engine/models/chat-engine-events.ts`.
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
| `kind` | string | What the payload is. `usage-log` today; Provider Account failures, disables and exhausted quota reads follow (#126). |
| `payload` | object | The kind's payload. |

### Versioning

`formatVersion` is `1`. Bump it on any change an older worker would misread: a payload field removed, renamed or retyped, or a value whose meaning changed. Adding an optional field the worker may ignore does not bump it. A new `kind` does not bump it either.

A worker that reads an unknown `formatVersion` or an unknown `kind` logs a warning and acknowledges the entry without a write. A malformed entry (not JSON, no `event` field, or an envelope missing a field) is treated the same way. Deploy a worker that knows a new version or kind before the engine that sends it.

## Idempotency

A write skips an event that was already handled. For `usage-log` the key is `payload.usageLogId`: it is the Usage Log row's primary key, and the worker inserts with `ON CONFLICT DO NOTHING` and skips the Attempts, Error Captures and API Key spend of a row that already exists. The engine generates `usageLogId` once per client request and puts the same value in every redelivery or re-append of that request's event. Two different requests must never share one.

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
