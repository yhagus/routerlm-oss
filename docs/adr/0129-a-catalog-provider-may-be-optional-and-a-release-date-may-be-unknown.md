---
status: accepted
areas: [catalog]
---
# A Catalog Provider may be optional, and a Release Date may be unknown

Perch AI uses an unpublished interface and carries Terms Risk. A production deployment should only add it when a Maintainer chooses it. Its four Roost tiers let Perch choose the model, so assigning them model release dates would be misleading.

We made `seedByDefault` optional and treat omission as `true`. Only Perch AI sets it to `false`. A normal seed skips an optional Provider until a Maintainer adds it from the Providers page. The Catalog accepts `null` for an unknown Release Date.

## Considered Options

- Seeding a disabled Provider would still add its models and reserve its slug in every deployment.
- Skipping every optional entry on every seed would leave installed Providers without new models.

## Consequences

- A Maintainer can select several optional Providers in one transaction. A taken slug cannot be selected again.
- Newly added Providers start enabled. Existing Terms Risk controls still apply.
- Subsequent seeds update installed Catalog entries under the usual rules and preserve the operator's enabled setting. A matching manually created Provider remains untouched.
