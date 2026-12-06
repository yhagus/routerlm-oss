---
status: accepted
areas: [api-keys, spend-limits, control-plane, inference, usage, chat-engine]
---
# Model Allowances layer limits per set of Models on an API Key

An Integration that sells packages of specific Models needs limits narrower than the whole key: "$5 for DeepSeek and Kimi together" (shared) or "$5 for DeepSeek, $5 for Kimi" (dedicated), each with its own Request Rate and Concurrency Limit. ADR 0034 put the Spend Limit, Request Rate and Concurrency Limit on the API Key alone.

We decided an API Key may have up to 20 Model Allowances. Each is a set of Models with its own Spend Limit, `spent`, Request Rate and Concurrency Limit (each nullable, null meaning unlimited), a stable id and an optional label. Shared and dedicated are not modes: shared is one Model Allowance over several Models, dedicated is one per Model. Model Allowances apply only to Models, never to Upstream Models reached through Direct Upstream Access.

- **Layered, not replaced.** The key's own limits stay and cap the key as a whole. A request to a Model in a Model Allowance must pass both; a request to a Model in none, or through Direct Upstream Access, is held by the key's own limits alone.
- **No overlap.** A Model sits in at most one of a key's Model Allowances, so every request is charged to exactly one. An overlapping save is refused.
- **Limits, never access.** A Model Allowance's Models must already be listed in the key's Allowed Models. Reaching them only through an allowed Model Group, or through an empty list that means every Model, is not enough, because the delete rule below needs ids it can remove. Removing a Model from Allowed Models while a Model Allowance still holds it is refused.
- **Deleting one takes its Models away.** Deleting a Model Allowance removes its Models from the key's Allowed Models in the same transaction. Otherwise ending a package would drop those Models back to the key's own limits, which are often unset, and hand them out for free. An owner who wants to keep them adds them back.
- **Spend belongs to the Model Allowance.** Its `spent` is incremented in the Usage Log transaction with a Redis flag per Model Allowance and the Postgres fallback of ADR 0035. Moving Models in or out never moves spend. A new Model Allowance starts at 0. Limits are set as absolute values, so a top-up is "set this Model Allowance's limit to X" (ADR 0034); renewal and expiry stay with the owner.
- **Own refusals.** Reaching a Model Allowance's Spend Limit is a 402 `model_allowance_spend_limit_reached`, and its Request Rate a 429 with its own code; both name the Model Allowance id. The key-level codes are unchanged. A request refused at one level is not counted at the other.
- **Slot order.** A request waits for its Model Allowance's Concurrency slot first and the key's slot second, under the one wait budget of ADR 0103, so a request queued on one Model Allowance never holds a key slot that a request to another Model could use.
- **Records.** The Usage Log keeps a snapshot of the Model Allowance id and label, without a foreign key (ADR 0024).
- **Storage.** One `api_key_allowances` row per Model Allowance holds `model_ids uuid[]` and `model_group_ids uuid[]`, arrays for the reason in ADR 0063: a deleted Model leaves a stale id that matches nothing, so a Model Allowance never widens. `model_group_ids` stays empty until Model Group Allowances are offered; when they are, the no-overlap rule extends to Models reached through a group, and since group membership is read per request, a Model Allowance naming a Model directly wins over one reaching it through a group.

Model Allowances are offered to dashboard keys and Integration keys alike, managed per Model Allowance over both control-plane transports (ADR 0033). Existing key rules carry over: a revoked key's Model Allowances can't change (ADR 0072), rotation keeps them, and a Response Cache hit counts toward their Request Rate and Concurrency Limit as it does toward the key's. The Rust chat engine enforces them in the same release, since its exclusions list may only shrink (ADR 0114).

## Considered Options

- Replacing the key's own limits with per-Model limits. Rejected: it loses the overall cap a reseller uses to bound a Customer across packages, and every key would need migrating.
- A shared/dedicated mode switch on the key. Rejected: one Model Allowance per set of Models expresses both, and mixes of them, with no mode.
- A polymorphic join table (`allowance_id, model_id?, model_group_id?`). Rejected for the cascade problem of ADR 0063.
- Letting a Model sit in several Model Allowances and picking one per request. Rejected: no rule for which to charge is one a reseller can reconcile against.
- Leaving a deleted Model Allowance's Models allowed under the key's own limits. Rejected: ending a package would silently widen the key.

## Consequences

- A key with Model Allowances needs up to two more Redis reads per request (the Model Allowance's flag and rate) and a second Concurrency slot.
- An Integration ending a package by deleting its Model Allowance also loses the Models' access on that key; to keep them it must re-add them to Allowed Models.
- Amends ADR 0034: limits are no longer only on the whole API Key.
- Amended by ADR 0117: a Model Allowance may add its Models to the key's Allowed Models when the caller opts in.
