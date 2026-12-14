---
status: accepted
areas: [catalog, inference]
---
# `droppedParameters` works on `openai-chat` too

`droppedParameters` existed only on `openai-responses` and `google-interactions`, because those were the two Protocols whose Providers were known to ignore a decoding parameter. `openai-chat` always wrote `temperature`, `top_p` and the output limit straight into the body, so a chat Provider that discards one of them had no way to say so, and the gateway sent it anyway.

We decided that `openai-chat` reads `droppedParameters` the same way the other two Protocols do: a parameter named there is left out of the body rather than sent and ignored. The Catalog's Provider file is the only thing that sets it, so a Provider that takes the parameter is unaffected.

Perch AI is the first Provider to need it. The gateway in front of Perch forwards `messages`, `tools`, `tool_choice`, `temperature` and `stop`, but never reads `top_p`, so a request that sets it was having the value silently discarded one hop further on.

## Considered Options

- Recording the behaviour in the Provider's `notes` only. Rejected: the gateway would still send a parameter the Provider throws away, and a reader would have to trust prose over what the code does.
- A new `top_p`-specific quirk. Rejected: `droppedParameters` already names exactly this set of parameters, and a second spelling of it would drift.

## Consequences

- A chat Provider that ignores a decoding parameter now says so in data, and the body it receives no longer carries it.
- The quirk stays per-Protocol in `QUIRKS_OF_ONE_PROTOCOL`, so a Provider that speaks several Protocols can drop a parameter on one and send it on another.
