---
status: accepted
areas: [inference, api-keys, usage, redis]
---
# An opt-in Response Cache keeps answers that only the same request can read

ADR 0004 says the gateway never stores prompt or response content, and lists "no gateway response cache" as a consequence. Some BYOK traffic repeats exactly: eval and CI reruns, a client resending a request after a timeout. Provider prompt caches discount the input of such a request but still charge its output and its time. Agent and chat traffic gains nothing, because every request carries a longer history and almost never repeats.

We decided to add a Response Cache that an operator turns on per API Key, off by default, and to keep it unreadable by the gateway:

- An entry's lookup id is an HMAC, under a server secret, of the API Key, the client-facing Model and the request after its Parameter Policy, so it is looked up before routing and a Policy change starts fresh entries. The answer is encrypted with AES-256-GCM under a key derived from the same request bytes, salted with the server secret, under a different label, so Redis alone is not enough to test guessed prompts. The gateway keeps neither the request nor that key, so reading an entry takes sending the exact request again. Encrypting with `ENCRYPTION_KEY`, as ADR 0029 does, was rejected: anyone holding Redis and the environment could read every entry.
- Entries never cross API Keys, so one key cannot learn another's prompts by timing a hit.
- It holds complete non-streamed chat answers, including tool calls and `length` truncations. It never holds streams, other Model Kinds, errors, incomplete answers or Playground requests. The gateway has no embeddings endpoint; one added later would be a natural fit. A request with `Cache-Control: no-cache` skips the lookup and writes a fresh entry. Eligible requests get an `x-routerlm-response-cache` header of `hit`, `miss` or `bypass`.
- Entries live in Redis only, through the native `RedisConnection` (ADR 0058), with a TTL Setting (24 hours by default) and a size limit; an answer over the limit is not kept. A Redis error is a miss, never a failure. `@nestjs/cache-manager` was considered as the first-party option and rejected: it cannot clear one API Key's entries by prefix, and it would open a second Redis connection without the fail-fast timeout. Entries sit under a per-API-Key prefix and are cleared when the cache is turned off for the key, when the key is deleted, and on request from the dashboard.
- An answer served from it writes a Usage Log row marked as such, with the original's token counts and a Cost of 0. It counts toward Request Rate and the Spend Limit check, and takes no Provider Account slot and no Quota Meter.

## Consequences

- A short or guessable prompt can be brute-forced against its entry by someone holding Redis and the server secret. That risk is accepted for keys an operator opted in.
- Postgres backups never contain cached answers.
- This amends ADR 0004: the gateway never stores content it can read, outside Error Captures.
