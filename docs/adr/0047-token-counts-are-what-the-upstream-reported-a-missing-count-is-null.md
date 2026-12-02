---
status: accepted
areas: [inference, usage]
---
# Token counts are what the upstream reported; a missing count is null and flags the Usage Log

A Usage Log needs token counts, but Providers report different subsets. We decided the gateway never estimates a count: `TokenUsage` fields are null when the upstream did not report them, which flags the Usage Log incomplete. `inputTokens` excludes cached input, so the input total is `inputTokens + cacheReadTokens + cacheWriteTokens`.

Cache counts are different from input and output. Every Provider has cold starts, and many never report caching, so an absent cache read or write count is not evidence of a missing report: it means zero, as long as the input count was reported. Only a missing input or output count is null and flags the Usage Log. A Chat Completions or Responses usage object without a cache field, like an Anthropic one, records zero cache reads and writes. Cache writes are zero for the same reason, and the Responses upstream converter does the same, since that Protocol has no cache writes to bill.

## Consequences

- Cost for an incomplete Usage Log is a lower bound, never a guess.
- A cache hit an upstream did not report is billed as plain input, so its cost can read high, never low.
