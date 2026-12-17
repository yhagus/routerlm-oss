---
status: accepted
areas: [upstream, catalog, quota-meters, web]
---
# ChatGPT registers RouterLM for each authorized account and workspace

This supersedes ADR 0013. The OpenAI Codex catalog slug stays stable so existing routes keep their Provider. RouterLM follows [OpenAI's registration flow](https://developers.openai.com/siwc/token-sharing-open-source/sign-in). Each installation keeps a UUID host ID in its database. Each successful registration stores its issued client ID, issuer, verified subject and granted scope alongside the encrypted credentials. Reauthorization reuses the client ID and must match the original subject.

The dashboard starts a browser sign-in with PKCE. A temporary listener on 127.0.0.1 receives the callback. When the browser cannot reach that listener, the operator can paste the complete callback URL into the same dashboard dialog. Both paths check the saved redirect URI and state. The login verifies the signed ID token, including its nonce, and requires ChatGPT plan permission.

Inference uses [the public Responses endpoint](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) with streaming enabled and storage disabled. RouterLM identifies itself and omits Codex CLI headers. The migration disables old logins until the operator signs in again. The old quota reader, reset redemption and quota warm-up are unavailable for this Provider.

The Terms Risk flag stays in place as an exception to ADR 0099. [OpenAI's terms](https://openai.com/policies/sign-in-with-chatgpt-terms/) restrict plan usage to the connected application and prohibit pooling and general-purpose API access. Registration alone does not authorize a shared gateway. The existing API-key Provider remains separate.
