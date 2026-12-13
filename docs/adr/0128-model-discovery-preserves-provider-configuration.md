---
status: accepted
areas: [upstream, web]
---
# Model Discovery preserves Provider configuration

A custom Provider can list different Upstream Models for different Provider Accounts, and a listing may contain only IDs. An operator explicitly selects a Provider Endpoint and either anonymous access or an enabled Provider Account, then reviews the results before saving. Fetching alone changes nothing.

Save the selection in one transaction, matching each exact upstream ID within the Provider. Create new Upstream Models disabled with the selected endpoint's Protocol and Model Kind, leaving unknown prices and limits unset. For existing models, fill only missing metadata from recognized fields and preserve configured values. Never delete or disable a model because a listing omitted it.

## Discovery and review

Offer **Fetch models** beside model management on a saved custom Provider. Keep manual entry available. Preselect a sole Provider Endpoint and otherwise ask the operator to choose. Resolve the listing URL as described below. Use the Provider's authentication style for the selected account and keep credentials server-side. Never switch from anonymous access to a credential automatically.

Each fetch makes a fresh request with a 15-second timeout. Show progress and offer retry. Explain when authentication is required, a credential was rejected, access was denied, the path was missing, the Provider rate-limited the request, or the request timed out. Never display raw upstream error bodies or credentials.

Require a response with a `data` array. Distinguish an empty list from an invalid response. Require only a nonblank string ID per entry. Collapse identical duplicates and flag conflicting duplicates and malformed entries without blocking valid rows. Ignore unrecognized metadata and never infer capabilities from IDs.

Show a searchable preview with Select all. Preselect new models and those with updates. Show unchanged and invalid entries as unselectable with reasons. Label the action **Upsert N models** with the selected count. When metadata is absent, use the ID as the display name and an empty capability list for new models.

Discovery and bulk upsert are separate operations. Both enforce workspace ownership. Revalidate the selection before writing, identify validation failures by row, and roll back the whole selection on failure. Report created, updated and unchanged counts after success.

## Scope and conflicts

Keep shipped Providers in the Catalog workflow. Support OpenAI-compatible lists only. Warn when the response indicates more pages and review only the returned page. Keep both `/v1/models` and `/models` available and persist an optional same-origin path override per Provider Endpoint.

Show the assigned Model Kind. Mark known incompatible entries unselectable. When kind is unknown, use the selected endpoint's kind. Keep the preview read-only apart from selection and use the existing editor after saving.

Recompute changes against current records during upsert so intervening edits survive. If the chosen Provider Endpoint has materially changed, reject the selection and ask the operator to fetch again.

## Listing URL resolution

Trim trailing slashes and remove one terminal `/v1` segment from the base path. Preserve the remaining prefix. Try `/v1/models` under that prefix first. Only on HTTP 404 or 405, try `/models` under the same prefix once with the same authentication choice. Stop on any other error. For example, both `/openai` and `/openai/v1/` resolve to `/openai/v1/models` first and `/openai/models` second.

An explicit same-origin path override replaces both candidates and disables fallback. Show the successful URL in the preview without exposing credentials.

## Capability detection

Show detected Capabilities in the preview and apply them to new Upstream Models only. Preserve the operator's existing list, including an empty list. Accept recognized entries in capability arrays and boolean flags, ignoring unrelated entries. For chat, an explicit negative flag takes precedence over indirect evidence.

Image input modalities indicate vision. An image output alone says nothing about image input. In `supported_parameters`, tools or functions indicate tool calling, and reasoning or reasoning effort indicate reasoning. Require an explicit structured output or JSON Schema signal because RouterLM uses this Capability for schema-constrained responses. A generic `response_format` parameter can describe JSON mode alone.
