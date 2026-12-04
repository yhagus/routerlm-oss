---
status: accepted
areas: [catalog]
---
# The whole models.dev snapshot is listed as a paginated Catalog Gaps page

Status: accepted, supersedes ADR 0068 (its database comparison stands, restated here)

The Catalog Gaps toast listed at most five models and interrupted every session. We replaced it with a dashboard page, Model Releases, that lists every model models.dev holds for a shipped Provider, each marked with whether the Catalog holds it, so an operator can search the whole list instead of being shown a snapshot of five.

The comparison still runs against the Upstream Models in the database, not the shipped Catalog files, because an operator may have added or removed models since seeding; the shipped files are used only to map each Provider slug to its models.dev provider, and a Provider missing from the database is skipped. A model models.dev lists without a release date is listed too, sorted after every dated model. The report is newest first, paginated (`page`, `pageSize`), searchable by model id, model name or Provider name (`q`), and filterable by whether the Catalog holds the model (`held`), all computed in memory from the cached models.dev snapshot. The navigation badge counts the models not in the Catalog among the five newest, which is what the toast reported, so a page 1 request with `pageSize` 5 feeds it.

## Considered options

- Keep the five-newest cap and list only those on the page: the page answers "what just arrived" but not "what does models.dev list that I lack", which a whole page invites.
- Count every not-held model in the badge: most are old models the Catalog never shipped, so the number is large, permanent and meaningless.

## Consequences

- A model an operator deleted on purpose is listed as not in the Catalog again, and counted in the badge while it is among the five newest.
- The models.dev snapshot cache holds every model of every provider instead of the five newest per provider; it is still refreshed at most every six hours.
