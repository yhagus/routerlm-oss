---
status: accepted
areas: [catalog, upstream, quota-meters]
---
# WorkBuddy's Plan Coverage ships in the Catalog, and an operator sets its Plan

WorkBuddy's global site sells two Individual Plans, Free and Pro, and some models are Pro Only: `/v3/config` marks them `accessMode: exclusive` and the upstream refuses a Free account with business code 11158. No billing endpoint lists which Plans cover which models — the credit endpoints list packs, not the model tiers — so the Catalog carries the coverage: the WorkBuddy file marks the models its picker showed as Pro Only with `planCoverage: ["pro"]`, the seeder fills that only when it is empty, and business code 11158 stays the backstop, so stale coverage costs one failed Attempt.

The Plan of an account is a different fact. The live credit pack names it ("Free Plan Subscription", "Pro Plan Monthly Subscription"), but the gateway does not read it: a Plan Reader is asked for an account's Plan and for the Provider's Plan Coverage in the same hourly reading, and this Provider's coverage is Catalog data that no endpoint can list, so the reading would have to no-op on coverage every hour. A Team account's pack also names no Individual Plan. An operator therefore sets the Plan Choice; Auto leaves the account unknown, which serves every model, and 11158 catches the ones the upstream refuses.

- The CN site is out of scope: nothing in the file is verified against it.
- Re-seeding keeps coverage a reader or an operator already set; correcting a shipped model's coverage takes a new migration.
- A WorkBuddy account on Auto keeps serving models the upstream would refuse, because the gateway reads no Plan; coverage only bites once an operator chooses Free or Pro.
- The Plan is never inferred from the credit limit or from the pack name: promotions, welcome credits and top-up packs move the credit number, and a pack name is display text.

## Considered options

- A Plan Reader that reads the live pack name for the Plan and `/v3/config` for coverage. Rejected for now: the tier list is a Catalog fact that changes with model releases, the upstream's own table lags (the panel project hardcodes `primary-model` as Pro Only because the table missed it), and separating the two readings means widening the Plan Reader contract.
- Inferring Free or Pro from the account's credit limit, such as 100 against 2,000. Rejected: a promotional daily reward, a welcome grant or a top-up pack moves the limit without changing the Plan.
- An operator setting Plan Coverage per Upstream Model in the dashboard. Rejected for now: no endpoint exists for it, and the tier list is a property of the shipped model Catalog, not of one install.
