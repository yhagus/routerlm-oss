## Agent skills

### Issue tracker

Issues live in GitHub Issues on yhagus/routerlm-oss (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Releases

A release is a CHANGELOG section in a fixed format, a version bump and a tag. See `docs/agents/releasing.md`.

## Checks

Before reporting work done, run the checks for each app you changed:

- Backend (`src/`, `tests/`, `scripts/`): `bun run check` and `bun run test:changed`, which runs the feature tests for the files changed since `main`. Add folders it can't map with `bun run test:docker tests/<feature>`. The full suite runs in CI.
- Web (`web/`): `cd web && bun run check`. It needs the root `bun install` first for the type-aware linter, and it also runs the web mirror check.
- Rust chat engine (`chat-engine/`): `cd chat-engine && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo build`, then `bun run test:docker tests/chat-engine` and, against the engine, `bun run test:rust <files>` (`bun run test:changed` maps `chat-engine/` changes to it). Test support builds and starts the binary itself. `tests/support/chat-engine-exclusions.ts` lists the chat feature tests the engine does not pass yet; it may only shrink (`bun run check` fails when it gains an entry, ADR 0114). Shrink it with `bun run chat-engine:sweep` after a merge, not by hand.

### Migrations

Name a migration for what it changes, in snake_case: `bun run db:generate --name concurrency_limits`, never the random name `drizzle-kit` picks (`mysterious_sir_ram`, `jazzy_the_fallen`). Rename an unreleased migration folder before it ships.

A migration folder in `drizzle/` that is part of any release tag is immutable: never edit, rename or delete its `migration.sql` or `snapshot.json`, not even through a tool such as `drizzle-kit up`. Fix a released migration with a new migration. `bun run check` fails when a released migration changed. See `docs/adr/0109-released-migrations-are-immutable.md` and `docs/adr/0124-a-migration-is-named-for-what-it-changes.md`.

### Tests

There are no unit tests. Every test is a feature test in `tests/<feature>/<scenario>.test.ts` that drives the app from outside (HTTP API, CLI command or app boot) against real Postgres and Redis, with the fake upstream in `tests/support/`. Never add `*.spec.ts` files under `src/`. To tell a flaky failure from a real one, re-run the failing file alone. See `docs/adr/0009-feature-tests-only.md`.

## Implementation policy

### Backend: NestJS first-party first

Before implementing any capability in the backend (config, database, caching, queues, scheduling, auth, validation, logging, health checks, and so on), look it up on https://docs.nestjs.com (through Context7, or by fetching the page). Use the first option that exists:

1. A first-party package: an `@nestjs/*` package documented on docs.nestjs.com, used the way its docs page shows.
2. A pattern docs.nestjs.com documents for a third-party library.
3. A native implementation, wrapped in a normal Nest module or provider.

State the lookup result in the plan, and in any subagent brief: either "first-party: `@nestjs/<name>`" or "none found, implementing natively". Community Nest wrappers the docs don't mention get no preference.

The HTTP platform is `@nestjs/platform-node`, not `@nestjs/platform-express`: take file uploads (`FileInterceptor` and its built-in multer) from it.

Context7's index can lag behind the live docs. If a Context7 result conflicts with the installed version or looks outdated, fetch the docs.nestjs.com page directly and trust that. Check published versions with `npm view <package> version`.

If a first-party package lacks a feature or has a bug, do not switch to a standalone implementation silently. Ask the user first, then record the reason in an ADR. Background: `docs/adr/0001-prefer-nestjs-first-party-packages.md`.

### Backend: CQRS layout for every module

Every module in `src/` uses `@nestjs/cqrs`. Only the `<module>.module.ts` and controllers sit at the module root. Everything else goes into role folders: `commands/{handlers,impl}`, `queries/{handlers,impl}`, `events/{handlers,impl}`, `models/`, `schemas/`, `providers/`, `jobs/`, `filters/`, `middleware/`, `decorators/` and `data/`. `src/api-keys/` is the reference. See `docs/adr/0007-cqrs-folder-layout-for-every-module.md`.

### Backend: imports and shared code

No import climbs with `../`, inside a module or out of it: code in `src/` is imported through `@/` (`@/db/schemas/index`), code in `tests/` through `@tests/` (`@tests/support/test-app`). Only a same-folder import (`./x`) stays relative. oxlint enforces this; see `docs/adr/0037-no-parent-relative-imports.md`. Imports carry no file extension and no `/index` (`@/x/commands/handlers`, not `@/x/commands/handlers/index.js`); oxlint `import/extensions` and `no-restricted-imports` enforce it, see `docs/adr/0096-imports-carry-no-extension-or-index-and-quotes-are-single.md`. Code that several modules share and that belongs to no module's domain goes into `src/libs/`, laid out like any other module. Shared injectables are registered in its global `LibsModule`. The build is `nest build`, which rewrites the alias; it needs TypeScript 6 until 7.1. See `docs/adr/0008-at-alias-imports-and-typescript-6-for-nest-build.md`.

### Web: Nuxt first-party first

In `web/`, apply the same principle: prefer official `@nuxt/*` modules and patterns documented on https://nuxt.com/docs over hand-rolled ones.

### Web: design context lives in `web/`

The product and design records for the dashboard are `web/PRODUCT.md`, `web/DESIGN.md` and `web/.impeccable/`. Run the impeccable skill against `web` (`--target web`, or from `web/`): from the repo root it finds no PRODUCT.md and would start `init`. Never create a PRODUCT.md or DESIGN.md at the repo root.
