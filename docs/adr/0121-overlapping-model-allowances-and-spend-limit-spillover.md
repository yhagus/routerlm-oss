---
status: accepted
areas: [api-keys, spend-limits, control-plane, inference, usage, chat-engine]
---
# Overlapping Model Allowances and Spend Limit spillover

ADR 0116 forbade a Model from sitting in more than one Model Allowance and treated the API Key's Spend Limit strictly as an outer cap over the whole key. Integrations selling layered credit packs (for example, a Model-specific pack, a Model Group bundle, and a global key-level pack with independent expiries) need a single API Key to hold overlapping Model Allowances, spill over when a narrower tier runs out, and isolate tier accounting from the key's global Spend Limit.

We decided to allow overlapping Model Allowances (activating `model_group_ids` alongside `model_ids`) and support Spend Limit spillover with isolated key-level fallback:

- **Deterministic specificity order.** Matching Model Allowances for a requested Model are ordered from most specific to broadest: direct `model_ids` match before `model_group_ids` match, then fewer covered entries (`model_ids` or `model_group_ids` count), with an optional `priority` integer (lower first, nulls last) breaking ties, followed by creation order and id.
- **Spillover on Spend Limit only.** When a matching Model Allowance's `Spend Limit` is reached, evaluation spills over to the next matching Model Allowance that still has room. A Model Allowance with `spend_limit = null` is unlimited and stops the chain. `Request Rate` and `Concurrency Limit` are enforced by the selected tier and never spill over.
- **Per-key `spend_limit_mode` (`cap` | `fallback`, default `cap`).** In `cap` mode, ADR 0116's outer-cap behavior holds unchanged: requests charged to a Model Allowance also increment `api_keys.spent`, and exhausting all matching Model Allowances returns `402 model_allowance_spend_limit_reached`. In `fallback` mode, requests charged to a Model Allowance increment only that allowance's `spent`; when all matching Model Allowances are exhausted, the request spills over to `ApiKey.spend_limit` (where `0` means no global budget and refuses `402 spend_limit_reached`, and `null` means unlimited).
- **Safe access & delete with `model_group_ids`.** `model_group_ids` follows the same access rules and `add_to_allowed_models` opt-in as `model_ids` (ADR 0116, ADR 0117). Deleting a Model Allowance removes its `model_ids` and `model_group_ids` from the key's allowed lists only when no remaining Model Allowance on that key covers them.
- **Existing Usage Log attribution & Rust parity.** `usage_logs.model_allowance_id` and `model_allowance_label` continue to record which tier was charged (`null` when charged to the key-level fallback), with no new columns. Both NestJS and the Rust `chat-engine` enforce this in the same release (ADR 0114).

## Considered Options

- **Mandatory explicit `priority` without specificity ordering.** Rejected: forces callers to manually assign priorities for the common Model -> Group -> Key hierarchy. Specificity ordering handles the common case automatically while optional `priority` still supports multiple packs over the same Models.
- **Changing `ApiKey.spend_limit` globally to fallback mode.** Rejected: breaks existing resellers who rely on `ApiKey.spend_limit` as a whole-key outer cap across packages.
- **Modeling global fallback as a wildcard Model Allowance.** Rejected: `ApiKey.spend_limit` already exists on every key and already governs Models outside any Model Allowance and Direct Upstream Access.

## Consequences

- Amends ADR 0116: removes the no-overlap restriction, activates `model_group_ids`, introduces `spend_limit_mode` on `api_keys`, and scopes the delete-removes-access rule to Models and Model Groups not covered by remaining Model Allowances.
- Integrations using `fallback` mode that want no global fallback budget must set `ApiKey.spend_limit` to `0` rather than `null`.
