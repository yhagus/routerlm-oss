---
status: accepted
areas: [inference, upstream]
---
# Affinity and the prompt cache key follow the Conversation, not the API Key

ADR 0104 binds each (API Key, Upstream Model) to one Provider Account, and ADR 0043 gives each owner and destination one prompt cache key. One API Key often carries many Conversations at once: a coding agent and the subagents it spawns, several terminals, or one key shared across harnesses. All of them landed on one home account and one upstream cache stream, so a burst of subagents overran the account's Concurrency Limit and spilled cold, and one busy key swamped its account while the rest of its Priority Tier sat idle. Provider prompt caches follow the prompt prefix, and Conversations on one key share only the system prompt and tools, so a binding per key kept little cache together and cost a lot of spread.

We decided that Affinity binds (owner, Upstream Model, Conversation), and that the prompt cache key sent upstream is a hash of (owner, destination, Conversation). A Conversation is recognised by a fingerprint of what stays the same through it: the system prompt, the tools and the first user message.

- We rejected reading a session id from the client (Claude Code's `metadata.user_id`, a Codex session header or a client `prompt_cache_key`). Each harness spells it differently, none promises its format, and many clients send none. The fingerprint needs nothing from the client and treats every protocol and harness alike.
- Every request carries its whole history (stateful Responses requests are refused), so the first user message is always there to fingerprint.
- A client that rewrites its history, as compaction does, starts a new Conversation on a possibly different home account. Its cache was already lost by the rewrite.
- Each subagent has its own first user message, so parallel subagents get separate bindings and spread over the tier when they are assigned. The Concurrency Limit rule of ADR 0104 is unchanged: a request passed over only because its account is full is served elsewhere once and leaves the binding in place.
- The other rules of ADR 0104 (home by rendezvous hash, moving on Cooldown or Exhausted, the Affinity idle time, staying inside the Priority Tier and never crossing Routes) apply per Conversation unchanged.
- The Affinities page lists one row per Conversation by a short id derived from the fingerprint, filterable by API Key and Upstream Model, with a count per key. It never shows prompt content.

## Consequences

- The shared system prompt and tools are written to the cache of each account and upstream cache stream a key's Conversations reach, instead of one. That is about one extra prefix write per account per cache TTL.
- One-shot requests each become a one-request Conversation, with one Redis record that expires after the Affinity idle time.
- Changing what goes into the fingerprint moves every Conversation to a new home account and cache key once.
- This amends ADR 0104 (the binding is per Conversation, not per API Key) and ADR 0043 (the prompt cache key includes the Conversation).
