---
status: accepted
areas: [inference, upstream, settings]
---
# A Conversation waits briefly for its Affinity account before spilling

ADR 0103 sends a request whose Provider Account is at its Concurrency Limit to the first free slot on any account, and ADR 0104 leaves the Affinity binding in place when that happens. The spilled request reaches a cold cache and pays a full prefix write there. For a long agent context that write can cost more than a few seconds of waiting, and bursty subagents spill often.

We decided that a request whose Affinity account is full first waits up to the Affinity grace, a gateway-wide Setting, for a slot on that account. When the grace runs out it is passed over as ADR 0103 describes and takes the first free slot on any account, and the binding stays where it was. The grace defaults to 0, so an install behaves as before until an operator raises it.

- We rejected waiting by default. ADR 0103's reason still holds: other accounts sit idle while requests queue for one, and not every Conversation has a prefix worth waiting for.
- The grace counts against the request's one wait budget from ADR 0103; it never extends it.
- A request with no Affinity binding (no Priority Tier, or a single account) has nothing to wait for and is unaffected.

## Consequences

- Time spent in the grace is recorded with the other slot waiting time in the Usage Log.
- This amends ADR 0103: with a grace above 0, a request does not take a free slot on another account at once.
