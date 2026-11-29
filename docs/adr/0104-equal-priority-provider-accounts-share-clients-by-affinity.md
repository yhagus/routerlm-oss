---
status: accepted
areas: [inference, upstream, settings]
---
# Equal-priority Provider Accounts share clients by Affinity

ADR 0044 sends every request to the first healthy Provider Account, so all clients pile onto one account. It reaches its Quota Meters and Concurrency Limit early, spills to the next account cold, then pulls traffic back when it recovers and wastes the cache the spill built. We decided that Provider Accounts with the same priority form a Priority Tier that shares clients, and that each client is held to one account in it by Affinity, so it keeps reaching the same Provider prompt cache. Distinct priorities still mean strict order, so an install changes nothing until an operator gives two accounts the same priority.

- The binding is per (owner, Upstream Model), the same owner as the prompt cache key (ADR 0043): an API Key, or a User in the Playground. A cache never crosses Upstream Models, and Plan Coverage already makes the eligible accounts differ per Upstream Model.
- A binding's home account is a rendezvous hash of the binding over the tier's eligible accounts. It needs no stored state, so routing keeps its Affinity while Redis is down (ADR 0058), and adding or removing an account moves only about 1/n of clients. We rejected least-loaded assignment: it balances traffic rather than key count, but needs every binding stored and has no answer without Redis.
- Cooldown or Exhausted moves the binding to the account that served the request, and it stays there after the first account recovers: a cache that sat out a Cooldown is usually cold, and moving back would pay twice. A request passed over only for a Concurrency Limit is served elsewhere once and leaves the binding in place, so a burst from one agent does not scatter it (ADR 0103).
- A moved binding returns home after the Affinity idle time, a Setting (5 minutes to 7 days, 1 hour by default). Changing it asks for confirmation and leaves existing bindings with the expiry they were given until their next request.
- A binding stays inside its Priority Tier. When no account in the tier can serve and a lower tier answers, the binding does not move there, so the tier is used again as soon as one of its accounts can serve.
- Affinity never crosses Routes. Route order states the operator's price and quality preference, and a warm cache on a fallback does not outweigh it.
- Every binding in use, home or moved, is recorded in Redis with its last use and dropped after the idle time, for the read-only Affinities page.

## Consequences

- Spread is by number of bindings, not traffic. A heavy key can still swamp its home account and is corrected only when that account fails and the binding moves.
- Every request makes one small Redis write to record its binding. When Redis is down, the Affinities page reports itself unavailable and moved bindings fall back to their home accounts.
- This amends ADR 0044 for equal priorities; its rule of trying healthy accounts in order still holds between Priority Tiers.
- Amended by ADR 0105: the binding is per Conversation of an API Key, not per API Key.
