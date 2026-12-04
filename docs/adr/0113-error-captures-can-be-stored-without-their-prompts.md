---
status: accepted
areas: [error-captures, settings]
---
# Error Captures can be stored without their prompts

ADR 0004 lets an Error Capture keep the client request body, prompts and all, so an operator can see why a request failed. Prompt content is the one thing the gateway otherwise never stores, and an operator may want failures traceable without holding other people's prompts. We decided that a boolean Setting, "Capture request prompts" (default on), decides at capture time whether the prompt-bearing fields of a client request are kept: while it is off, those fields are emptied before the body is written, so the prompts never reach Postgres. The rest of the payload, including the Model, and the headers stay.

The fields emptied are the prompt carriers of every client Protocol and Model Kind: `messages` (Chat, Anthropic Messages), `input` and `instructions` (Responses), `system` (Anthropic Messages), and `prompt` (image and video) or `input` (speech). Emptied means an empty array or string of the same shape, so the key stays and the request is still recognisable. Uploaded media and Provider response bodies are left alone.

The Setting is read from the snapshot when a request arrives, so a change takes effect from the next snapshot reload and never rewrites captures already stored. It applies to every capture, Playground included; the sample captures of the demo seeder do not follow it.

## Consequences

- Amends ADR 0004: an Error Capture stores prompt content by default, and a User can choose that a new one does not.
- Nothing records that a capture was redacted. The stored body itself shows it, because a real chat request always carries prompt content.
- Existing captures keep their prompts. Turning the Setting off does not scrub the archive, and turning it back on does not restore what was dropped.
