---
status: accepted
areas: [tooling, db, backend-roles]
---
# Swarm deploys roll start-first, and migrations stay compatible within a major version

`deploy/compose.yaml` runs on one machine and restarts every container on an upgrade. Operators with a second machine and a public IP on only one of them want inference spread over both and upgrades without downtime. `docker stack deploy` cannot read compose.yaml as it is: it rejects `depends_on` conditions, inline config `content` and the top-level `name`, it misreads `${VAR:?message}` when the message holds a backtick, it does not load `.env`, it restarts a one-shot service that exits 0, and its routing mesh hides client IPs. We decided to ship a separate `deploy/stack.yaml`, with `deploy/Caddyfile` and `deploy/swarm-deploy.sh`, for images from 6.0.0 on; earlier versions are deprecated and the script refuses them.

- The script loads `.env`, runs `bun dist/migrate.js` from the target image against `DATABASE_URL`, then runs `docker stack deploy --detach=false`. Swarm has no start order, so migrations run before any new task, never as a service. Postgres is outside the stack; Redis is in it.
- Every app service updates `start-first`, one task at a time, waits for its healthcheck and rolls back on failure. Inference runs two replicas by default and gets 5 minutes to finish its streams when stopped. Caddy and Redis update `stop-first`: Caddy holds the host ports, Redis its volume.
- Caddy publishes its ports in host mode on the node labelled `routerlm.edge`, so client IPs reach `TRUST_PROXY` intact, and finds inference replicas through `tasks.inference`, keeping least-connection balancing. Redis runs on the node labelled `routerlm.data`.
- During a rolling update the previous release runs against the new schema. So within a major version, every migration must work with the previous release's code: add columns and tables in one release, and drop or rename them only in a later one. A migration that cannot do that needs a major version bump, like any other breaking change, and an upgrade across a major version is an ordinary upgrade with downtime.

## Considered options

- Make compose.yaml itself Swarm-compatible: it would lose the start order and inline Caddyfile that make a single-machine install one download and one command.
- Run migrations as a Swarm `replicated-job` inside the stack: nothing makes the app services wait for it, so new code could start against the old schema.
- Keep the routing mesh with the default ingress ports: every request would show the mesh's address instead of the client's.

## Consequences

- A release attaches `stack.yaml`, `Caddyfile` and `swarm-deploy.sh` next to compose.yaml, all pinned to its version.
- With the stack named `routerlm-oss`, the volume names match compose.yaml.
- The Caddyfile config is named per version, since a Swarm config cannot change in place.
- Whether a stopping inference task finishes its in-flight streams depends on the backend's shutdown, and is checked when the stack is first tested on a live swarm.
