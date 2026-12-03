---
status: accepted
areas: [usage, db, catalog]
---
# A Provider's own usage numbers live in one flagged Usage Metadata column

WorkBuddy charges in credits, not dollars: every response carries a `usage.credit`, and its models are sold at credit multipliers rather than a price per million tokens. The gateway's Cost is money at the Upstream Model's prices, so a credit has nowhere to go there — inventing a dollar rate would state a price nobody charges. The credit had nowhere to go in the record either: `TokenUsage` held five token counts, and the OpenAI-shaped usage parser kept only the fields it knew, dropping `credit`.

We decided the Usage Log gets one nullable `metadata` jsonb column holding the Provider-specific part of the record, discriminated by a `type` tag. The tag names whose bookkeeping it is, and only code that knows the tag reads it: for `workbuddy` it holds the reported Credit Cost, and every other Provider's Usage Log holds null. On the Usage Logs page the Cost column shows a "Credit cost: … credits" tooltip for that tag and stays as it was for every other request.

- The credit travels the existing path from the upstream response, through `TokenUsage`, to the Usage Log; only the storage and presentation are new.
- Cost for WorkBuddy stays 0 where the Provider charges no credits and null elsewhere: the gateway never converts credits to money.
- A second Provider with its own numbers adds a tag and a reader, not a migration.
- Usage Metadata is written for a WorkBuddy request even when the upstream reported no credit, so "no credit reported" is not read as "not WorkBuddy".
- The column joins no index and no filter: it is read back with the Usage Log it belongs to.

## Considered options

- A typed column per Provider quirk, such as `credit_cost`: every Provider with its own bookkeeping adds a migration and a mostly-null column, and it invites reading a credit as a Cost.
- Pricing credits into Cost through an operator-set exchange rate: it turns a configuration into a claimed price, and Spend Limits would then measure a made-up dollar amount.
- Keeping only tokens and dropping the credit: it hides the only cost signal a WorkBuddy user has, and WorkBuddy is the one Provider whose Cost cannot answer "what did this cost".
