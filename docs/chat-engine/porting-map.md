# Porting map: the Nest chat path

Where each step of a chat request lives in Nest, for porting it to the Rust chat engine or tracing a parity bug file to file (ADR 0114). It names files and symbols, not lines; find a symbol with `codegraph explore "<symbol>"` or a search. Paths are under `src/` unless they start with `tests/`. The Rust file of a Nest file follows the naming rule in ADR 0114.

## 1. Request pipeline

The controller is `InferenceController` (`inference/inference.controller.ts`); its `replyWith` sets `Content-Type: application/json; charset=utf-8` and `x-routerlm-response-cache: hit|miss|bypass`. `RunInferenceHandler.execute` (`inference/commands/handlers/run-inference.handler.ts`) runs the steps in this order:

1. **Usage meter.** `UsageMeter.requestReceived` (`inference/models/usage-meter.ts`).
2. **API Key.** `ApiKeyAuth.findKey` (`api-keys/providers/api-key-auth.ts`), keys prefixed `rlm`.
3. **Spend Limit, then Request Rate**, both before the body is parsed: `CallerLimits.assertWithinLimits` (`inference/providers/caller-limits.ts`). The Spend Limit flag is `SpendLimitFlags.isReached` (`spend-limits/providers/spend-limit-flags.ts`); the Request Rate is `CallerLimits.isPastRequestRate`.
4. **Parse.** The client converter's `parseRequest`.
5. **Route.** `RunInferenceHandler.resolve`, then `resolveNamedModel` for a named model: the client model target, the kind check, `applyParameterPolicy`, `capableRoutes` (`inference/models/route-selection.ts`); no capable route throws `no_capable_route`. Direct Upstream Access is `resolveUpstreamModel`.
6. **Plan Coverage.** `servingProviderAccounts` in `route-selection.ts`, using `isOutsidePlanCoverage` (`inference/models/plan-coverage.ts`).
7. **Pricing Windows.** `pricesForRequest` (`inference/models/request-prices.ts`) and `doWindowPricesApplyAt` (`pricing-windows/models/pricing-window-activity.ts`).
8. **Parameter Policy.** `applyParameterPolicy` and `effectiveParameterPolicy` (`inference/models/parameter-policy.ts`), applied in `RunInferenceHandler.upstreamRequestFor`.
9. **Response Cache.** `RunInferenceHandler.responseCacheUseOf` decides (named model, the model has a Response Cache, a chat Protocol, not streamed); `isLookupSkipped` (`response-cache/models/response-cache-question.ts`) honours `Cache-Control: no-cache`. A hit returns before the Concurrency Limit wait.
10. **Concurrency Limit wait.** `CallerLimits.waitForSlot` → `ConcurrencySlots.takeFirstFree` (`inference/providers/concurrency-slots.ts`); `SlotWait` (`inference/models/concurrency-slot.ts`) backs the waiting query; a timeout is `slotWaitExceededError` (`concurrency_wait_exceeded`).
11. **Serve.** `RunInferenceHandler.serve`: the request id is a UUID without dashes; `promptCacheKey` (`inference/models/prompt-cache-key.ts`); `UPSTREAM_PROTOCOL_SPOKEN_BY_CLIENT` (`route-selection.ts`).
12. **Attempts.** `AttemptRunner.answer` → `firstAnswer` (`inference/providers/attempt-runner.ts`), at most `MAX_ATTEMPTS_PER_REQUEST` (5):
    - Cooldowns: `CooldownStore.recentCooldowns` (`upstream/providers/cooldown-store.ts`); `firstAnswer` skips cooled accounts.
    - Affinity: `pathAffinitiesOf`, `AffinityStore.movedAccountIds` (`inference/providers/affinity-store.ts`), `pathAffinityOf` and `accountsInAffinityOrder` (`inference/models/affinity.ts`), grace in `slotWithinAffinityGrace`. `recordAffinity` runs through `meter.whenFinished`, after the answer.
    - Slots: `fallbackAttempt` and the waiting loop in `firstAnswer`.
    - One attempt: `attemptWithCredential` → `attemptHoldingSlot` → `credentialOf`.
    - `not_in_plan` does not skip the account; `bad_request` throws at once; a success calls `resetRefusalsAfterSuccess`.
13. **Exhaustion.** `exhaustionError` (`inference/models/attempt-failure.ts`).
14. **Credentials.** `ProviderAccountCredentials.credentialOf` (`upstream/providers/provider-account-credentials.ts`) with `OauthRefreshLock` (`upstream/providers/oauth-refresh-lock.ts`); after an upstream 401, `credentialAfterRejection` and one retry in `AttemptRunner.attemptWithCredential`; a refused refresh disables the account. API keys decrypt in `ProviderKeyCipher` (`upstream/providers/provider-key-cipher.ts`).
15. **Upstream call.** `UpstreamClient.complete`, `openStream` and `send` (`inference/providers/upstream-client.ts`): no retry, redirects are errors, user agent `GATEWAY_USER_AGENT` (`libs/models/gateway-version.ts`), auth headers `upstreamAuthHeaders` (`inference/protocols/converters.ts`).
16. **Failure reason.** `failureReasonOf` and `failureReasonOfStatus` (`upstream-client.ts`); exhausted codes `carriesProviderErrorCode` and `exhaustedUntilOf` (`inference/models/quota-exhausted-error.ts`).
17. **Usage.** `UsageMeter.finish`; `UsageProducer.enqueue` (`usage/jobs/usage.producer.ts`) from `RunInferenceHandler.execute`, whose background block keeps the Response Cache entry.
18. **Error Capture.** `UsageMeter.errorCaptureOf`; secrets scrubbed in `error-captures/models/captured-content.ts`.
19. **Client IP.** `TRUST_PROXY` in `configure-app.ts` and `config/schemas/env.schema.ts`; `requestSenderOf` (`libs/models/client-connection.ts`).
20. **Private upstreams.** `OutboundFetch.assertPublicUpstream` (`libs/providers/outbound-fetch.ts`) with `isPrivateAddress` (`libs/schemas/provider-url.schema.ts`). The upstream client uses it: `inference/inference.module.ts` and `upstream/upstream.module.ts` register `HttpClientModule` with `outbound.fetch`.
21. **Stream relay.** `RunInferenceHandler.relayStream`: a failure midway calls `afterFailedAttempt` with no Fallback; its `finally` closes the upstream, gives the slot back and records usage.

## 2. Redis state

| Key | Value | Where |
| --- | --- | --- |
| `routerlm:throttle:request-rate:{apiKeyId}:{requestRate}` (+`:blocked`) | counter, PX 60000 | `THROTTLE_KEY_PREFIX`, `INCREMENT_SCRIPT` (`libs/providers/redis-throttler-storage.ts`); `CallerLimits.isPastRequestRate` |
| `routerlm:spend-limit-reached:{apiKeyId}` | `'1'`/`'0'`, EX 600; a miss or `'1'` recomputes | `spendLimitFlagKeyOf` (`spend-limits/providers/spend-limit-flags.ts`) |
| `routerlm:response-cache:{apiKeyId}:{entryId}` | sealed entry, EX ttl; the 1 MiB cap is on the JSON before sealing | `responseCacheKeyOf` (`response-cache/models/response-cache-keys.ts`); `ResponseCache` (`response-cache/providers/response-cache.ts`); `ResponseCacheCipher` |
| `routerlm:concurrency:{kind}:{id}:held`, `:line`, `:line-leases` | ZSETs | `inference/models/concurrency-keys.ts` |
| `routerlm:concurrency:ticket-sequence`, `:waiting-requests` (HASH), `:waiting-request-leases` | | `inference/models/concurrency-keys.ts` |
| `routerlm:concurrency-slot-freed` | pub/sub, `kind:id` | `ConcurrencySlots.giveBack` |
| `routerlm:affinity:{bindingKey}` | JSON `StoredAffinity` | `inference/models/affinity-keys.ts`; `inference/schemas/affinity.schema.ts` |
| `routerlm:cooldown:{accountId}` | `${endsAtMs}:${cause}`, PX | `CooldownStore.startCooldown`, `markExhausted` |
| `routerlm:cooldown-streak:{accountId}` | INCR, PEXPIRE duration + 10 min | `CooldownStore.startCooldown` |
| `routerlm:refusal-count:{accountId}` | INCR, PEXPIRE 1 h | `CooldownStore` |
| `routerlm:lock:{key}`, `routerlm:lock-fencing-token` | Nest only | `redis/providers/redis-lock-store.ts` |

Lua scripts: `INCREMENT_SCRIPT`; `TAKE_SCRIPT`, `RENEW_SCRIPT` and `DESCRIBE_WAITER_SCRIPT` in `concurrency-slots.ts` (slot lease 30 s, waiter lease 3 s, renewed every 10 s); `WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT` in `affinity-store.ts`. Giving a slot back is a `MULTI` of `ZREM` and `PUBLISH` in `ConcurrencySlots.giveBack`. `docs/chat-engine/lua-scripts.md` says how the copies are checked.

## 3. Protocols

- Client converters: the `ClientProtocolConverter` interface (`inference/protocols/client-protocol-converter.ts`), registered in `CLIENT_PROTOCOL_CONVERTERS` (`inference/protocols/converters.ts`). Each has `parseRequest`, `writeResponse`, `startStream` and `writeError`:
  - `inference/protocols/openai-chat/openai-chat-client-converter.ts` (also `errorTypeOf`, `writeStreamError`; usage in `openai-chat-usage.ts`)
  - `inference/protocols/anthropic-messages/anthropic-messages-client-converter.ts` (also `namedEvent` and its error type map)
  - `inference/protocols/openai-responses/openai-responses-client-converter.ts` (also `writeStreamError`)
- Internal format: `InferenceRequest` (`inference/models/internal-format.ts`).
- Upstream converters: the `UpstreamProtocolConverter` interface (`inference/protocols/upstream-protocol-converter.ts`), each with `writeRequest` and `startStream`: `openai-chat-upstream-converter.ts`, `anthropic-messages-upstream-converter.ts` (with `parseMessagesResponse` and `startMessagesStream` in `anthropic-messages-response.ts`), `openai-responses-upstream-converter.ts`.
- Endpoint and quirks: `callableEndpointOf` (`inference/models/callable-endpoint.ts`), `libs/models/provider-protocols.ts`, `forwardedClientHeadersOf` (`inference/providers/forwarded-client-headers.ts`), `withAutomaticCacheBreakpoints` (`inference/models/automatic-cache-breakpoints.ts`, at most `DEFAULT_CACHE_MARKER_LIMIT`), `promptCacheKeyHeadersOf` (`upstream/models/provider-account-credential.ts`).
- Streams: `ServerSentEventDecoder` (`inference/protocols/server-sent-events.ts`); `UpstreamEventReader`, `UpstreamStream`, `totalTimeoutMsOf` and `AttemptDeadlines` (`upstream-client.ts`); `gatherStream` (`inference/protocols/gather-stream.ts`); `eventStreamResponse` and `clientDisconnectSignal` (`libs/models/event-stream-response.ts`).

## 4. Usage and Provider Account writes

- `UsageJob` and its parts `UsageCaller`, `ServedBy`, `AttemptRecord`, `ErrorCaptureRecord` (`usage/models/usage-job.ts`), queued as job `RECORD_USAGE_JOB` by `UsageProducer.enqueue` (`WRITE_ATTEMPTS` tries), also from the `InferenceExceptionFilter`. The queue worker runs `UsageProcessor` → `UsageWriter.writeUsage` (`usage/providers/usage-writer.ts`), Error Capture rows in `errorCaptureRowsOf`.
- `AttemptRunner.afterFailedAttempt` picks the write:
  - 403: `afterForbiddenAttempt`; the account is disabled at `DISABLING_REFUSAL_COUNT` refusals (`upstream/models/disabled-reason.ts`).
  - unauthorized: `ProviderAccountHealth` disables it (`upstream/providers/provider-account-health.ts`).
  - rate limited, server error, timeout, connection error, stream interrupted: `ProviderAccountHealth.recordFailure` and `CooldownStore.startCooldown`.
  - exhausted: `recordFailure`, `MarkProviderAccountExhaustedCommand` (`upstream/commands/impl/mark-provider-account-exhausted.command.ts`) and a quota read in `ReadProviderAccountQuotaHandler` (`quota-meters/commands/handlers/read-provider-account-quota.handler.ts`).

## 5. Errors

- Codes and statuses: `GATEWAY_ERROR_STATUS` (`inference/models/gateway-error.ts`); `concurrency_wait_exceeded` carries `Retry-After: 1`.
- Attempt failures to gateway errors: `FAILURE_MESSAGES` and `gatewayErrorFor` (`attempt-failure.ts`).
- Errors thrown before the handler answers: `InferenceExceptionFilter.catch` and `gatewayErrorOf` (`inference/filters/inference-exception.filter.ts`).

## 6. Test support

- The chat feature tests are the files that import `tests/support/chat-client.ts`; `startChatClient` sends them to Nest or, with `TEST_CHAT_ENGINE=rust`, to the engine. Requests go through `chatClient.post`, streams through `fetch` on `chatClient.baseUrl`.
- `createTestApp` (`tests/support/test-app.ts`), `FakeUpstream` (`tests/support/fake-upstream.ts`), helpers in `tests/support/inference.ts` and `tests/support/redis-state.ts`; the engine process in `tests/support/chat-engine.ts`.
