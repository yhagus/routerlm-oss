---
status: accepted
areas: [db, tooling]
---
# A migration is named for what it changes

`drizzle-kit generate` names a migration with random words unless it is given one: `mysterious_sir_ram`, `jazzy_the_fallen`, `sturdy_deadpool`. Those names say nothing about the schema change, so a release note or a `drizzle/` listing cannot be read without opening every `migration.sql`, and the name is what review, `git log` and a rollback plan see first. We decided every migration is named for what it changes, in snake_case, like the rest of the folder: `concurrency_limits`, `response_cache`, `provider_official_lab`.

- Generate with `bun run db:generate --name <topic>`; the timestamp drizzle-kit prepends stays.
- A migration that slipped in with a generated name is renamed before it is released, since only development databases have run it (ADR 0109).
- A released migration folder is immutable, name included: `bun run check:migrations` sees a rename against the tag as a deletion plus an addition and fails.

## Considered options

- Leaving drizzle-kit's name: it is correct and costs nothing at generation time, but every later reader pays for it, and the release notes end up naming tables inside a sentence about `mysterious_sir_ram`.
- A check that rejects generated names: a legitimate name is made of the same kind of words, and telling them apart needs a wordlist that drizzle-kit may change without notice; review catches the name while the migration is unreleased.
- Naming a migration after the feature or ticket that motivated it: the name drifts from the change, and a folder can carry several unrelated changes under one broad feature name.
