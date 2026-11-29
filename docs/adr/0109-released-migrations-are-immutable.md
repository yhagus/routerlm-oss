---
status: accepted
areas: [db, tooling]
---
# Released migrations are immutable

Drizzle's migrator records a hash of each migration's SQL but decides what to run by the folder's timestamp: a database runs only migrations newer than the last one it applied. So an edited migration that a database already applied is silently skipped there, while every fresh install runs the edited version, and the two schemas drift apart with no error. Upgrading drizzle-kit from 1.0.0-rc.5 to rc.6 asked for `drizzle-kit up`, which rewrites the `snapshot.json` of every existing migration; those snapshots are what drizzle-kit diffs new schema changes against. We decided that once a migration folder is part of any release tag, its `migration.sql` and `snapshot.json` are never edited, renamed or deleted, by hand or by a tool.

- A released migration that turns out wrong is fixed by a new migration, never by an edit.
- A migration that exists only on unreleased `main` may still be corrected, since only development databases have run it.
- A dependency upgrade that would rewrite released migrations waits until a version exists that leaves them alone. drizzle-orm and drizzle-kit stay on 1.0.0-rc.5 for this reason.
- `bun run check:migrations`, part of `bun run check`, compares `drizzle/` with the latest `vX.Y.Z` tag and fails on any changed or deleted file there. It fails too when no tag is available, so CI checks out with `fetch-depth: 0`.

## Considered options

- Rely on review to catch edits: the drizzle-kit rc.6 upgrade rewrote 60 snapshot files in one command, and nothing in the diff looks wrong at a glance.
- Freeze a migration as soon as it reaches `main`: it would forbid fixing a migration that only development databases have run.
- Accept snapshot-only rewrites, since the migrator runs only the SQL: the snapshots are the base every future migration is generated from, so rewriting them changes history as surely as editing SQL.
