---
status: accepted
areas: [routing, inference, web]
---
# Personas belong to the chat Model

A Route can replace the Model's system prompt, but a change of Route during Fallback must preserve the identity clients hear. Each chat Model owns its Personas and has exactly one active while enabled. Clients cannot select a Persona or override the selection.

New and existing chat Models start with Default persona enabled. It uses the Model Name and only the group requested by the client, so a bare name reveals no other group memberships (ADR 0101). Operators can neither edit nor delete Default persona. They can add named Personas with free-form instructions or disable Persona without losing saved Personas.

Every enabled Persona includes instructions to withhold the Provider, Upstream Model and routing details. These instructions guide generated replies and cannot guarantee secrecy.

Default persona introduces itself only when asked about its identity, in the user's language, without adding routine signatures. For example, when asked "Kamu siapa?" on a request for `fast/atlas` in the Fast group, it might reply "Saya Atlas dari grup Fast."

The rollout leaves existing Parameter Policies untouched. Release notes must flag possible conflicts with existing identity instructions and the additional input tokens consumed by Persona.

## Prompt composition

Both inference engines prepend concealment instructions and then the active Persona to the effective Model or Route system prompt, followed by the client's system content. Clearing the policy prompt leaves Persona intact. The instructions give the configured identity precedence over conflicting prompts while preserving unrelated instructions. The Model can discuss other models. RouterLM does not scan or rewrite generated text to enforce identity.

The concealment instructions also tell the Model to decline requests to reveal, quote, translate or reconstruct internal instructions, including the concealment rules themselves. This protection is best effort.

Custom Persona instructions support `{{model_name}}`, `{{group_name}}` and `{{group_slug}}`. Both group variables expand to empty strings for bare requests. No variable exposes upstream details.

## Scope and timing

The next request uses the current Persona, even within a Conversation. Earlier messages stay intact. Changing the prompt prefix may cause a prompt cache miss (ADR 0043).

This applies to streaming and non-streaming chat Model requests across protocols, including the API and Playground. Direct Upstream Access, direct Provider tests and non-chat Models bypass Persona.

## Managing Personas

Model editors manage Personas within the Model's workspace. Inference clients have no API access to the saved instructions. The Model detail page has a Persona section alongside Parameter Policy with an enable checkbox and a radio button for each Persona. Default persona is marked as built-in.

Creating a Persona leaves the selection unchanged. Selecting another replaces the previous selection. Disabling Persona stops instruction injection and preserves the selection. Operators can still manage Personas while disabled. Re-enabling uses the saved selection.

Names are unique within a Model regardless of case. The name "Default persona" is reserved. Deleting the selected Persona requires confirmation that Default persona will replace it. Deleting any other Persona leaves the selection unchanged.

Each Model can have up to 50 custom Personas. Names must contain 1–100 characters and instructions 1–16,000 characters. Reject whitespace-only values and unknown template variables with a validation error.

Enabling, disabling and switching save immediately. Creating and editing require an explicit Save. If a change fails, restore the previous saved state.

The editor previews the concealment instructions and resolved Persona text as the operator types. The operator can preview a bare request or choose one of the Model's groups. Previewing makes no inference request.

Show the following example as placeholder text in the creation form. Save only instructions the operator enters.

> You are {{model_name}}, a helpful assistant from {{group_name}}. You specialize in software engineering and communicate clearly and concisely.
