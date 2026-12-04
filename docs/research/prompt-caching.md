# Prompt caching per Provider

Research date: 2026-11-15, for ticket #18 (spec #2, "Cache behavior"); Google Gemini, Fireworks AI, Fireworks Nexus, OpenRouter, Z.ai, OpenAI Codex and Tencent TokenHub added 2026-11-29; River added 2026-12-04; Hinoki added 2026-12-04; Amazon Bedrock added 2026-12-04; BytePlus added 2026-12-04.

The Catalog seeder never updates existing rows, so an install seeded before this change gets these quirks only through an edit on the Providers page.

## Summary

| Provider | Protocol | Caching | Marker limit | Min size | Prompt cache key | Quirks set |
| --- | --- | --- | --- | --- | --- | --- |
| OpenAI | openai-chat | Automatic; explicit `prompt_cache_breakpoint` on GPT-5.6+ | 4 | 1,024 tokens | Yes, `prompt_cache_key` on Chat Completions | `acceptsPromptCacheKey` |
| Anthropic | anthropic-messages | Explicit `cache_control`, or top-level automatic | 4 | 512 to 4,096 tokens by model | No | none (default limit 4) |
| DeepSeek | openai-chat | Automatic (disk) | n/a | Not stated | No (`user_id` isolates the cache) | none |
| Alibaba Model Studio intl | openai-chat | Implicit, or explicit `cache_control` | 4 | 1,024 tokens | Not documented | `acceptsCacheControl` (already set) |
| Moonshot | openai-chat | Automatic | n/a (explicit breakpoints refused) | Not stated | Unconfirmed | none |
| Kimi Code | openai-chat | Not documented | n/a | n/a | Not documented | none |
| MiniMax | anthropic-messages | Automatic prefix matching | `cache_control` not documented | 512 tokens | No | `cacheMarkerLimit: 0` |
| Xiaomi MiMo | openai-chat | Cache-hit prices exist; mechanism not readable | Unknown | Unknown | Unknown | none |
| Google Gemini | openai-chat | Implicit (Gemini 2.5+); explicit `cachedContents` only via generateContent | n/a (reference, not a marker) | 4,096 or 2,048 tokens by model | No | none |
| Fireworks AI | openai-chat | Automatic | `cache_control` not documented | Not documented | Yes, `prompt_cache_key` (or `x-session-affinity`, `user`) | `acceptsPromptCacheKey` |
| Fireworks Nexus | openai-chat, openai-responses, anthropic-messages | Automatic (seen live); cached input bills at the serving model's cached-input rate | `cache_control` not documented | Not documented | Yes, `prompt_cache_key` (seen live) | `acceptsPromptCacheKey` |
| OpenRouter | openai-chat, openai-responses, anthropic-messages | Upstream's mode, passed through | Upstream's (Anthropic 4, Gemini last only) | Upstream's | Falls back to `prompt_cache_key` for sticky routing | `acceptsPromptCacheKey` |
| Z.ai / GLM (API and Coding Plan) | openai-chat | Implicit automatic | n/a | Not documented | No | none |
| OpenAI Codex | openai-responses | Not covered by official docs | n/a | Not documented | `prompt_cache_key` plus `session-id`/`thread-id` headers | `acceptsPromptCacheKey` (already set) |
| Tencent TokenHub | openai-chat | Depends on model, not documented | Unknown | Unknown | Unknown | none |
| River | openai-chat, openai-responses | Automatic prefix matching (seen live) | n/a | Not documented | Not documented | none |
| Hinoki | openai-chat, anthropic-messages, openai-responses | Automatic prefix matching (seen live) | n/a | Not documented | Not documented | none |
| Amazon Bedrock | openai-chat, openai-responses | Per model: OpenAI GPT caches implicitly and explicitly, open-weight models mostly not documented | OpenAI GPT 4, 1,024 tokens; others by model | Not documented | No `prompt_cache_key` documented | none |
| BytePlus | openai-chat, openai-responses, anthropic-messages | Implicit automatic, cannot be disabled; explicit cache only through the Responses API | n/a | Threshold by model, not documented | Yes, `prompt_cache_key` as a routing hint | `acceptsPromptCacheKey` |

## OpenAI

- Automatic by default; on GPT-5.6 and later an explicit mode takes `prompt_cache_breakpoint: { mode: "explicit", ttl? }` on content parts, up to four per request (implicit mode uses one slot). No `cache_control`.
- Minimum 1,024 visible input tokens on GPT-5.6+; earlier models vary with tools, images, schema and reasoning effort.
- Chat Completions accepts `prompt_cache_key` ("Used by OpenAI to cache responses for similar requests to optimize your cache hit rates. Replaces the `user` field."). Before GPT-5.6 it steers cache routing; from GPT-5.6 it is optional and separates cache accounting.
- TTL: 30 minutes on GPT-5.6+ (`prompt_cache_options.ttl` accepts only `"30m"` on Chat Completions); earlier models use `prompt_cache_retention` (`in_memory` or `24h`).
- Chat Completions also accepts `prompt_cache_breakpoint` per content part, with a per-breakpoint `ttl` of `"30m"` or `"12h"`; the request-level `prompt_cache_options.ttl` stays `"30m"` only on Chat. `prompt_cache_retention` (`in_memory` or `24h`) is deprecated and applies to models before GPT-5.6.
- Sources: [Prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching), [Chat Completions create](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create).

## Anthropic

- Up to four `cache_control` breakpoints per request; top-level automatic caching uses one of them, and a fifth is a 400.
- Minimum cacheable length: 512 tokens (Haiku 5.5, Opus 5.5, Opus 5, Sonnet 5.5, Fable 5, Mythos 5), 1,024 (Sonnet 5, Sonnet 4.6, Opus 4.8), 2,048 (Opus 4.7), 4,096 (Opus 4.6, Opus 4.5, Haiku 4.5). Shorter prompts are processed uncached without an error.
- The cache lookup checks up to 20 blocks back from each breakpoint, which is why the gateway also marks the end of the tools and of the system prompt, not only the latest turn.
- Markable: tools, system text, message text, images, documents, `tool_use` and `tool_result` blocks. Not markable: thinking blocks and empty text blocks.
- TTL `5m` (default) or `1h`.
- Source: [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).

## DeepSeek

- "Context Caching on Disk Technology is enabled by default for all users." No minimum size and no fixed TTL ("usually within a few hours to a few days").
- No `prompt_cache_key` and no `cache_control`; `user_id` "can be used for KVCache isolation for privacy management".
- Sources: [KV cache guide](https://api-docs.deepseek.com/guides/kv_cache), [Create chat completion](https://api-docs.deepseek.com/api/create-chat-completion).

## Alibaba Cloud Model Studio (international)

- Implicit caching is always on for supported models; explicit caching is opt-in and the two are mutually exclusive per request.
- Explicit: `"cache_control": {"type": "ephemeral"}` on content parts of system, user, assistant and tool messages (content must be an array). "A single request supports up to four cache markers." Minimum 1,024 tokens, TTL 5 minutes reset on a hit, 20-block lookback.
- No `prompt_cache_key` or session id documented.
- With `acceptsCacheControl`, the openai-chat converter writes the client's cache markers as `cache_control: {"type": "ephemeral"}` on the marked content parts (a client TTL is dropped: only the fixed 5-minute lifetime is documented). Markers on tools are dropped.
- Source: [Context cache](https://www.alibabacloud.com/help/en/model-studio/context-cache).

## Moonshot (Kimi API)

- "The Kimi API automatically enables context caching for repeated request prefixes." Optional `prompt_cache_options: {"mode": "implicit", "ttl": "5m" | "1h"}`; a `prompt_cache_breakpoint` in content is refused with a 400.
- `prompt_cache_key` is not in the readable text of the Chat API reference or the caching guide, so the quirk stays off.
- Sources: [Chat API](https://platform.kimi.ai/docs/api/chat), [Context caching](https://platform.kimi.ai/docs/guide/context-caching.md), [Chat pricing](https://platform.kimi.ai/docs/pricing/chat.md) (platform.moonshot.ai redirects there).

## Kimi Code

- No caching, `prompt_cache_key` or `cache_control` documentation found.
- Sources: [Kimi Code docs](https://www.kimi.com/coding/docs/en/), [Claude Code setup](https://www.kimi.com/coding/docs/en/third-party-tools/claude-code.html).

## MiniMax

- Caching is automatic prefix matching for 512 or more input tokens (MiniMax-M3, MiniMax-M3.1-Flash). The Anthropic-compatible parameter table does not list `cache_control`, and the caching page's Anthropic example sends none.
- Whether the endpoint ignores or refuses `cache_control` is not documented, so `cacheMarkerLimit: 0` keeps the gateway from adding markers there. Markers a client sets are still sent unchanged.
- Sources: [Anthropic-compatible API](https://platform.minimax.io/docs/api-reference/text-anthropic-api), [Prompt caching](https://platform.minimax.io/docs/api-reference/anthropic-api-compatible-cache).

## Xiaomi MiMo

- The docs are client-rendered and could not be read. The home page lists "Input (cache hit)" and "Input (cache miss)" prices, so some caching exists; its mechanism, size and any key are unknown. No quirks set.
- Sources: [MiMo home](https://mimo.mi.com), [API platform](https://platform.xiaomimimo.com/#/docs) (shell only).

## Google Gemini

- Endpoint: openai-chat at `/v1beta/openai`.
- Implicit caching is on by default for Gemini 2.5 and later.
- Explicit `cachedContents` exist only on Gemini 3 and 2.5, through generateContent, not on Gemini 4. The OpenAI-compatible endpoint takes `extra_body.google.cached_content`, a reference to a cached content, not a cache marker.
- Implicit minimum: 4,096 tokens (Gemini 4, 3.8 Flash, 3.6 Flash, 3.1 Pro), 2,048 (2.5 Flash, 2.5 Pro). TTL not documented. No routing key.
- No quirks.
- Sources: [Caching](https://aistudio.google.com/docs/caching), [OpenAI compatibility](https://aistudio.google.com/docs/openai).

## Fireworks AI

- Caching is automatic for all models; `cache_control` is not documented.
- TTL is "at least several minutes", up to hours.
- Requests are routed to a warm cache by the `x-session-affinity` header or the `prompt_cache_key` or `user` body field; `prompt_cache_isolation_key` separates caches.
- Quirk: `acceptsPromptCacheKey`, so the gateway sends the Conversation's prompt cache key.
- Source: [Prompt caching](https://docs.fireworks.ai/guides/prompt-caching).

## Fireworks Nexus

- Nexus Auto (`auto`) picks the serving model for each user turn and keeps it until the next user turn; the docs describe no cache routing or cache controls.
- Cached input bills at the serving model's cached-input rate.
- Live test, 2026-11-29: three identical ~6,000-token requests hit the cache from the second request with `prompt_cache_key` and only on the third without it, so `acceptsPromptCacheKey` is set.
- Source: [Nexus Auto](https://docs.fireworks.ai/nexus/auto.md), [APIs and SDKs](https://docs.fireworks.ai/nexus/apis-and-sdks.md).

## OpenRouter

- Passes the upstream Provider's caching mode through, including `cache_control` (Anthropic up to 4 breakpoints; Gemini uses only the last one).
- Sticky routing by the `session_id` body field or the `x-session-id` header (up to 256 characters, 60 minutes idle), falling back to `prompt_cache_key`. Setting `provider.order` disables stickiness.
- Quirk: `acceptsPromptCacheKey`, set once for the Provider and so applied to both its openai-chat and openai-responses endpoints.
- Source: [Prompt caching](https://openrouter.ai/docs/guides/best-practices/prompt-caching).

## Z.ai / GLM (API and Coding Plan)

- Implicit, automatic caching, reported in `usage.prompt_tokens_details.cached_tokens`.
- No markers and no key. Minimum size and TTL not documented.
- No quirks.
- Sources: [Context caching](https://docs.z.ai/guides/capabilities/cache), [Chat completion](https://docs.z.ai/api-reference/llm/chat-completion).

## OpenAI Codex

- openai-responses against the chatgpt.com backend. The official docs don't cover its caching.
- The Codex CLI sends `prompt_cache_key` with its session key, plus the `session-id` and `thread-id` headers carrying the same value ("ChatGPT derives cache affinity from the Responses session-id header").
- The gateway sends the Conversation's prompt cache key in both the body field and the two headers; calls outside inference, such as quota reads, keep a random `session-id`.
- Sources: Codex CLI source, [`codex-rs/core/src/client.rs`](https://github.com/openai/codex/blob/main/codex-rs/core/src/client.rs) and [`codex-rs/codex-api/src/requests/headers.rs`](https://github.com/openai/codex/blob/main/codex-rs/codex-api/src/requests/headers.rs).

## Tencent TokenHub

- Caching depends on the model; nothing is documented.
- Sources: [TokenHub docs](https://cloud.tencent.com/document/product/1823/130079).

## River

- Prefix caching is automatic; no `prompt_cache_key` or `cache_control` is documented, and cached input bills at a separate cached-input rate.
- Live test, 2026-12-04: a repeated ~1,060-token prompt reported 1,024 cached input tokens on the second request with no key, so no caching quirk is set.
- Sources: [Inference quickstart](https://docs.river.ai/guides/inference/), [Models and pricing](https://docs.river.ai/guides/inference-models/).

## Hinoki

- No caching documentation. Cached input bills at $0.08 per million tokens, and Hinoki publishes no cache-write price.
- Live test, 2026-12-04: a repeated ~615-token prompt reported 256 cached input tokens on the second request with no key, so caching is automatic prefix matching and no caching quirk is set.
- Sources: [Model listing](https://inference.hinoki.security/v1/models), [Terms](https://legal.hinoki.security/terms).

## Amazon Bedrock

- Caching is per model, not per Provider. The OpenAI-compatible route documents it for the OpenAI GPT models: automatic caching, or explicit `prompt_cache_breakpoint` and `prompt_cache_options` with a 30-minute TTL, a 1,024-token minimum and a 1.25× cache write.
- The model cards add explicit prompt caching for Kimi K3, Kimi K3.1, GLM 5.3 and Mistral Large 3, and implicit caching for Mistral Large 3; Nova takes `cachePoint` with a 5-minute TTL on Converse only, which this file does not serve.
- Nothing documents `prompt_cache_key` on the OpenAI-compatible route, so `acceptsPromptCacheKey` is not set: sending it would be a guess.
- Not tested live: no AWS account was available on 2026-12-04.
- Sources: [Prompt caching](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html), [Chat Completions API](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-chat-completions.html), [Model cards](https://docs.aws.amazon.com/bedrock/latest/userguide/model-cards.html).

## BytePlus

- ModelArk's implicit cache is on by default for supported models, "cannot be disabled" on Chat completions and Responses, and needs no `cache_control`. It has no storage fee, and a first request is billed at the ordinary input price, so there is no cache-write price.
- `prompt_cache_key` is documented as an optional routing-affinity hint; leaving it out does not turn caching off. Quirk: `acceptsPromptCacheKey`, so the gateway sends the Conversation's key.
- Explicit caching is the other mode, only on the Responses API (`store` plus `expire_at`), is mutually exclusive with the implicit cache, and charges $0.0083 per million tokens per hour for storage. The gateway does not set it.
- Cached tokens are reported as `usage.prompt_tokens_details.cached_tokens` on Chat completions, `usage.input_tokens_details.cached_tokens` on Responses, and `usage.cache_read_input_tokens` on Anthropic Messages, where `cache_creation_input_tokens` is always 0.
- Not live-checked: no key was available on 2026-12-04, so this section is from BytePlus's docs alone.
- Sources: [Context cache](https://docs.byteplus.com/en/docs/modelark/context-cache), [Prompt cache key](https://docs.byteplus.com/en/docs/modelark/prompt-cache-key).
