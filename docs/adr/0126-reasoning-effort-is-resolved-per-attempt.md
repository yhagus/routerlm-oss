---
status: accepted
areas: [catalog, upstream, inference, routing, usage, web]
---
# Reasoning effort is resolved per Attempt

Two Routes for the same Model can offer different Reasoning Effort Levels. Each Attempt starts from the original request and its effective Parameter Policy. Reusing the previous Attempt's fallback would lose a client's choice that the next Upstream Model might support.

The gateway has exactly five Reasoning Effort Levels, ordered from `low` through `medium`, `high` and `xhigh` to `max`. Both inference engines preserve the distinction between `xhigh` and `max` until a Provider requires a translation. An omitted effort is distinct from every level.

Apply the same resolution to client values, policy defaults and forced values. When the Catalog lists levels for an Upstream Model, keep a supported effort. For an unsupported effort, use the documented Default Reasoning Effort, or the sole level on a single-level model. With multiple levels, no documented default and no Cap, omit the effort so the Provider chooses. Leave an omitted effort alone unless a Parameter Policy supplies one.

A fallback must respect the [Cap](0022-caps-bound-supplied-values-and-thinking-budgets-have-their-own-cap.md). If the default exceeds it or is unknown, use the highest supported level within the Cap. If an effort needs resolving and no level fits, skip that Route. Report the incompatibility if no eligible Route remains.

The Usage Log records the client's requested effort, the effort sent upstream and the reason for any adjustment. This lets an operator distinguish a policy change from a fallback without changing the client response.

## Compatibility

New requests and Parameter Policies accept only the five levels. An explicit `none`, `minimal` or any other unknown effort returns HTTP 400 with the accepted levels. The Playground offers all five levels plus Auto, which omits the effort. It does not filter the selector by model.

Migrate saved Model policies and Route overrides by replacing `minimal` with `low` and removing the effort setting wherever it is `none`. Preserve other settings and historical Usage Log values. Removing `none` can allow reasoning that the old policy disabled. In particular, removing a Cap can let a higher client effort through.

## Catalog ownership

The optional `reasoning` object on an Upstream Model holds a nonempty, unique, ordered `efforts` list and an optional `defaultEffort` drawn from it. Absence means unknown, so the gateway preserves the requested effort. The reasoning Capability alone says nothing about selectable levels. Re-seeding refreshes these Catalog facts on existing installations.

WorkBuddy is the first Provider with this data. Use exact model IDs from the [global WorkBuddy table](https://github.com/misakano7545/workbuddy2api-panel/blob/7ce21b8ff3e1a4e00dfcde8b0f667eb27c1344c6/internal/upstream/effort_catalog.go#L51-L96). The management API exposes the levels for the Client Guide, which generates OpenCode variants only for models with multiple choices. A public Model can span several such sets, so `/v1/models` stays unchanged.
