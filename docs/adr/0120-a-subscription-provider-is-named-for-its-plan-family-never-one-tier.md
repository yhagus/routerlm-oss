---
status: accepted
areas: [catalog, plans]
---
# A Subscription Provider is named for its plan family, never one of its tiers

Google now lets a personal Google AI Ultra plan be used in listed coding agents, a pilot through 2027-01-09 in which Ultra is the only eligible tier and Pro and Plus are refused. Naming the Provider after the tier it sells today, `google-ai-ultra`, would bake that tier into a slug that Provider rows, the client-facing `upstream/<provider>/<model>` strings of Direct Upstream Access and saved Model allow-lists all hold, so the first new eligible tier would cost a rename instead of a catalog edit. We decided (2026-12-10) that a Subscription Provider is named for the plan family — `google-ai-plan`, "Google AI Plan", the family Google documents as "Google AI plans" — and that a tier is a Plan: the Provider lists no Plans today, since Ultra is the only tier Google opens and a Plan Choice needs two, and a Pro or Plus that Google opens later arrives as data.

- Its pay-as-you-go counterpart stays a separate Provider: `google-gemini` takes a Gemini API key, `google-ai-plan` an OAuth Login. OpenCode offers both credentials under one "Google" entry; the gateway splits them because the two carry separate quota, separate terms and separate Fallback.
- The Provider names no `modelsDevProviderId`: models.dev's `google` is the Gemini API catalog, and joining it would report every model this plan cannot serve as a permanent Catalog Gap.
- It has no `quotaReader` and no `exhaustedErrorCodes` until Google exposes the monthly allowance: its `429` means either an exhausted allowance or a 60-second burst, so guessing the code would park a healthy Provider Account for a month.
- It ships without Terms Risk, since Google documents this connection in coding agents as an official integration rather than one the gateway reaches by posing as the Provider's own client.

## Considered options

- Naming it `google-ai-ultra` / "Google AI Ultra", word for word what Google's picker shows: the most findable label today, and rejected because it makes the second tier a rename.
- One Provider holding both credentials, as OpenCode models it: rejected, since a Provider is one credential surface with one quota pool.
