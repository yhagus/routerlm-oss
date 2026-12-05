# Lua scripts shared with the chat engine

Request Rate, Concurrency Limit and Affinity keep their state in Redis, and both chat engines change it with the same Lua scripts (ADR 0114). A script that drifts between Nest and Rust would make the two engines count one window or one slot differently, so `bun run check` compares them (`check:lua-mirrors`, `scripts/check-lua-mirrors.ts`). Nest owns the scripts: change one in Nest first, then copy it to Rust in the same change.

## Where the Rust copy goes

Each Rust copy is a `.lua` file that the engine loads with `include_str!`. Its path follows from the Nest file and the constant's name:

```
chat-engine/src/<module path in snake_case>/lua/<file name in snake_case>_<constant without _SCRIPT, lowercase>.lua
```

The module path is the Nest file's folder under `src/`, with `-` turned into `_`, so the copy sits in the same module and role folder as the Rust file that ports the Nest provider.

| Nest constant | Nest file | Rust copy |
| --- | --- | --- |
| `INCREMENT_SCRIPT` | `src/libs/providers/redis-throttler-storage.ts` | `chat-engine/src/libs/providers/lua/redis_throttler_storage_increment.lua` |
| `TAKE_SCRIPT` | `src/inference/providers/concurrency-slots.ts` | `chat-engine/src/inference/providers/lua/concurrency_slots_take.lua` |
| `RENEW_SCRIPT` | `src/inference/providers/concurrency-slots.ts` | `chat-engine/src/inference/providers/lua/concurrency_slots_renew.lua` |
| `DESCRIBE_WAITER_SCRIPT` | `src/inference/providers/concurrency-slots.ts` | `chat-engine/src/inference/providers/lua/concurrency_slots_describe_waiter.lua` |
| `WRITE_ADDING_PROMPT_CACHE_COUNTS_SCRIPT` | `src/inference/providers/affinity-store.ts` | `chat-engine/src/inference/providers/lua/affinity_store_write_adding_prompt_cache_counts.lua` |

## What the check compares

- The script is copied unchanged. The check reads the Nest constant's value and the Rust file and compares them byte for byte, after dropping one leading newline (the one after the template literal's opening backtick) and one trailing newline (the one that ends the `.lua` file) from each. Indentation, comments and blank lines count.
- The check finds the scripts itself: it parses every `.ts` file under `src/` and takes each constant whose name ends in `SCRIPT`, exported or not. Each one needs its Rust copy, unless it is on the short Nest-only list in the script.
- A missing Rust copy fails, and so does a script written with `${}` substitutions, since its text cannot be compared.
- A Rust copy that differs fails, naming both files.
- A `.lua` file under `chat-engine/src` that no Nest constant maps to fails, so a copy cannot sit under a wrong name and go unchecked.

## Adding a script

Declare the constant as a plain template literal and add its Rust copy in the same change; the check picks it up by name, and the table above lists the copies for the Rust side. A script that only Nest runs goes on `NEST_ONLY_SCRIPTS` in `scripts/check-lua-mirrors.ts`: today the lock scripts in `src/redis/providers/redis-lock-store.ts` and the Waiting Requests dashboard scripts in `src/waiting-requests/providers/waiting-lines.ts`. Cooldowns use plain commands (`SET`, `INCR`, `PEXPIRE`), not Lua. Giving a Concurrency Limit slot back is a `MULTI` of `ZREM` and `PUBLISH`, not a script, so the Rust side copies those commands from `src/inference/providers/concurrency-slots.ts`.
