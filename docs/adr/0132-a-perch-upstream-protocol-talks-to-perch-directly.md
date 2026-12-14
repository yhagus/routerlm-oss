---
status: accepted
areas: [inference, catalog, upstream]
---
# A `perch` upstream Protocol talks to Perch directly, and the operator supplies the surface gate

Perch publishes no inference API, but its own client speaks one, and the npm package `perchai-cli` ships that contract: `POST {appUrl}/api/perch-terminal/model-call` with a nested `request` envelope, an SSE stream of `reasoning_delta` / `answer_delta` / `tool_call_delta` / `tool_use_end` / `done`, and a `403 perch_surface_required` when the turn does not carry Perch's operator prompt. A proxy in front of Perch already normalises all of that to Chat Completions, so the Catalog could reach Perch only through a gateway the operator runs, and could not reach Perch at all without one.

We added `perch` as a ninth upstream Protocol of kind `chat`, in both engines, so the gateway talks to `https://app.perchai.app` itself and no proxy sits in between. The client side is untouched: clients still send Chat Completions, Messages or Responses to the gateway, and the `perch` adapter is only the outbound half.

The Protocol needs three things the existing eight do not: a session that refreshes itself, a nested request body, and the surface gate. The first two are the adapter's. The third is not: Perch's gate paragraph is Perch's own text, and the `perchai-cli` licence forbids copying it. So the adapter sends whatever system prompt the Model carries and nothing else, and an operator who needs the gate pastes it into that Model's Parameter Policy. RouterLM ships no Perch prose.

## Considered Options

- Reaching Perch only through a proxy (the state before this ADR). Rejected: it makes a third-party reverse-engineering project a deployment dependency, and the proxy's own README reports its test account banned.
- Embedding the 275-character gate paragraph in the adapter. Rejected: it is Perch's text under a licence that forbids copying it, and embedding it would make RouterLM impersonate Perch's client by default rather than at an operator's explicit choice.
- A Nest-only Protocol. Rejected: the Rust engine serves the same three chat endpoints (ADR 0114), and leaving it out would add every Perch chat test to `chat-engine-exclusions`, which may only shrink.

## Consequences

- `AUTH_STYLES` gains `perch-session`, which refreshes a Supabase access token and persists the rotated refresh token on the Provider Account. The refresh is serialised so two concurrent attempts cannot invalidate each other's new token.
- A Provider Account for this Protocol holds a session, not an API key, so the Catalog's `credentialKinds` for Perch becomes `oauth-login` and the sign-in flow is a new one.
- The Perch Provider stops being reached through a placeholder base URL. It points at `app.perchai.app`, and the terms-risk flag stays on, because the adapter presents Perch's client identity.
- `x-perch-call-delta` and `x-perch-turn-ticket` stay unsent: both need run state the gateway does not keep, and a request carrying either without it is a shape no Perch client produces.
- Every Perch chat test runs against both engines, so `chat-engine-exclusions` stays empty.
