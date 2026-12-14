<div align="center">

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png" />
    <img alt="RouterLM overview: requests, cost, cache hit rate and error rate over the last 7 days" src="docs/images/overview.png" width="800" />
  </picture>

  # RouterLM

  **One endpoint for every model you pay for.**

  A self-hosted AI gateway with fallback across providers, per-request cost tracking and a dashboard to run it all.

  [![Latest release](https://img.shields.io/github/v/release/yhagus/routerlm-oss?label=release)](https://github.com/yhagus/routerlm-oss/releases/latest)
  [![CI](https://github.com/yhagus/routerlm-oss/actions/workflows/ci.yml/badge.svg)](https://github.com/yhagus/routerlm-oss/actions/workflows/ci.yml)
  [![Images](https://img.shields.io/badge/ghcr.io-amd64%20%7C%20arm64-blue?logo=github)](https://github.com/yhagus?tab=packages&repo_name=routerlm-oss)
  [![License](https://img.shields.io/github/license/yhagus/routerlm-oss)](LICENSE)

  [Quick start](#quick-start) • [Endpoints](#endpoints) • [Configuration](#configuration) • [Development](#development)

</div>

---

## Why RouterLM?

Your tools speak OpenAI or Anthropic. You keep keys at Anthropic, OpenAI, DeepSeek, Moonshot, MiniMax, Alibaba and a couple of coding plans.

**RouterLM sits between your tools and those providers:**

- **One key per app.** Cursor, Claude Code, your CI and your internal tools each get their own `rlm_…` API Key, limited to the Models you allow. Copy, edit or rotate a key from the dashboard, and see the history of its rotations.
- **Chat and media.** Besides chat, a Model can generate and edit images, synthesize speech, transcribe audio or run video jobs. Alibaba Model Studio serves these Kinds today.
- **Automatic fallback.** A Model is an ordered list of Routes. A rate limit, a 5xx or a timeout moves the request to the next Route, and the failing account rests in Cooldown.
- **Subscription plans, used to the last token.** Kimi Code and MiniMax M Plan accounts show their quota meters. RouterLM skips an exhausted account until its quota resets.
- **Know what every request cost.** RouterLM records tokens, cache reads and writes, latency, time to first token and USD cost for each request. View them per key and per Model.
- **Debug failures without logging prompts.** RouterLM never stores prompt or response content. It keeps only failed requests, as Error Captures with credentials redacted, for 7 days by default.

---

## Quick start

You need Docker with Compose. No clone is necessary: each release publishes the images `ghcr.io/yhagus/routerlm-backend` and `ghcr.io/yhagus/routerlm-web` (amd64 and arm64) and a `compose.yaml` that runs them.

**1. Download and start the stack:**

```bash
mkdir routerlm && cd routerlm
curl -LO https://github.com/yhagus/routerlm-oss/releases/latest/download/compose.yaml
curl -L https://github.com/yhagus/routerlm-oss/releases/latest/download/env.example \
  | sed -e "s|^ENCRYPTION_KEY=$|ENCRYPTION_KEY=$(openssl rand -base64 32)|" \
        -e "s|^POSTGRES_PASSWORD=$|POSTGRES_PASSWORD=$(openssl rand -hex 16)|" > .env
docker compose up -d
```

The dashboard opens at http://localhost:3001. Enter your email, password and Brand Name to create the first Maintainer. You can upload a logo later in **Profile**.

To invite a Tenant, configure **Settings → Email settings**, send a test email, then choose **Users → Invite User**. Without SMTP, choose **Add User** and provide a temporary password. See [Company profiles, invitations and password recovery](docs/user-onboarding.md) for upgrade instructions and operator recovery.

**2. Set up a route in the dashboard:**

```
Providers → add a key to a Provider
Models    → create a Model and add Routes to it
API Keys  → create a key for your app
```

**3. Point any OpenAI or Anthropic client at the gateway:**

```bash
curl http://localhost:3000/v1/chat/completions \
  -H "Authorization: Bearer $RLM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "smart", "messages": [{"role": "user", "content": "Hello"}]}'
```

```bash
# Claude Code
export ANTHROPIC_BASE_URL=http://localhost:3000
export ANTHROPIC_AUTH_TOKEN=$RLM_API_KEY
```

The web app serves the full client docs at http://localhost:3001/docs.

> **Back up `ENCRYPTION_KEY`.** RouterLM encrypts Provider Account keys, API Keys and the SMTP password with it (AES-256-GCM). Without it, nobody can read the Provider Account keys, and the dashboard can no longer copy the API Keys. The API Keys still work, because RouterLM checks them against a hash.

> **Going to production:** by default the stack serves the gateway on port 3000 and the dashboard on 3001, over plain HTTP. Set `ROUTERLM_API_ADDRESS` and `ROUTERLM_DASHBOARD_ADDRESS` in `.env` to two hostnames whose DNS points at the machine, open ports 80 and 443, and set `WEB_ORIGIN` and `NUXT_PUBLIC_GATEWAY_URL` to the new URLs. The bundled Caddy then serves both over HTTPS and gets the certificates itself.
>
> The gateway does not rate limit `/v1`. Set rate limits in Caddy, or in a proxy in front of it.

**Other ways to deploy:** [deploy/README.md](deploy/README.md) compares the options: this Compose stack, Docker Swarm (below), and serving the dashboard from Cloudflare so your server runs only the gateway and the backend.

---

## Docker Swarm (several machines)

For inference spread over more than one machine and upgrades without downtime, each release (6.0.0 and later) also attaches `stack.yaml`, its `Caddyfile` and `swarm-deploy.sh`. Postgres stays outside the stack: bring your own and set `DATABASE_URL`. Redis runs in the stack. See [ADR 0108](docs/adr/0108-swarm-deploys-roll-start-first-and-migrations-stay-compatible-within-a-major.md).

**1. Join the machines into a swarm** over their private network (TCP 2377, TCP and UDP 7946, UDP 4789 open between them), with the machine that has the public IP as the manager:

```bash
docker swarm init --advertise-addr <manager private IP>     # on the public machine
docker swarm join --token <token> <manager private IP>:2377 # on each other machine
docker node update --label-add routerlm.edge=true <public machine>  # Caddy, host ports
docker node update --label-add routerlm.data=true <public machine>  # Redis and its volume
```

**2. Download, configure and deploy** on the manager:

```bash
mkdir routerlm && cd routerlm
for f in stack.yaml Caddyfile swarm-deploy.sh; do
  curl -LO https://github.com/yhagus/routerlm-oss/releases/latest/download/$f
done
curl -L -o .env https://github.com/yhagus/routerlm-oss/releases/latest/download/env.example
# set ENCRYPTION_KEY and DATABASE_URL in .env
sh swarm-deploy.sh
```

The script runs the migrations against `DATABASE_URL` first, then deploys the stack and waits for it. Upgrade by raising `ROUTERLM_VERSION` in `.env`, or by downloading the newer files, and running the script again. Every service except Caddy and Redis updates one task at a time, starting the new task before stopping the old one, and rolls back if the new one fails its healthcheck. Inference runs two replicas by default (`INFERENCE_REPLICAS`), so the gateway keeps answering during an upgrade.

## Endpoints

One API Key calls every endpoint. A media endpoint answers only for Models of its Kind.

| Endpoint                                                                 | Format                  | Model Kind    |
| ------------------------------------------------------------------------ | ----------------------- | ------------- |
| `POST /v1/chat/completions`                                              | OpenAI Chat Completions | chat          |
| `POST /v1/responses`                                                     | OpenAI Responses        | chat          |
| `POST /v1/messages`                                                      | Anthropic Messages      | chat          |
| `POST /v1/images/generations`, `POST /v1/images/edits`                   | Images                  | image         |
| `POST /v1/audio/speech`                                                  | Speech                  | speech        |
| `POST /v1/audio/transcriptions`                                          | Transcription           | transcription |
| `POST /v1/videos`, `GET /v1/videos/{id}`, `GET /v1/videos/{id}/content`  | Videos                  | video         |
| `GET /v1/models`                                                         | Model list              | all           |

The client docs at http://localhost:3001/docs describe each format.

---

## Architecture

```
clients ──► caddy :3000 ─┬─ /v1, /health ──────► inference ──► upstream providers
                         └─ /integration/v1 ──► admin
browser ──► caddy :3001 ──► web ── /api ──────► admin
inference, admin ──► PostgreSQL, Redis ──► worker (usage, Error Captures, retention)
```

The backend runs as two containers of the same image, so Customers' inference never competes with the dashboard, the Playground or the control plane for the same processes and database connections ([ADR 0094](docs/adr/0094-backend-roles-split-inference-from-admin-behind-an-edge-proxy.md)). The dashboard API is never on a public port.

| Service     | What it does                                                        |
| ----------- | ------------------------------------------------------------------- |
| `caddy`     | The edge proxy: the only service on the host's ports. Routes by path, balances inference replicas, and serves HTTPS when given hostnames. |
| `inference` | Inference endpoints under `/v1` (`BACKEND_ROLE=inference`).         |
| `admin`     | The dashboard API under `/api`, the Playground and the control plane under `/integration/v1` (`BACKEND_ROLE=admin`). |
| `worker`  | Writes Usage Logs and Error Captures, deletes expired captures; serves the control plane over gRPC when `CONTROL_PLANE_PORT` is set. |
| `web`     | The dashboard and the client docs.                                  |
| `db`      | PostgreSQL 18, through Drizzle ORM.                                 |
| `redis`     | BullMQ queues between the backend and the worker.                   |
| `migrate` | One-shot: applies migrations and seeds the Catalog on every `up`.   |

A request to `/v1` stays off the database on its hot path:

```
API Key ─► Spend Limit and Request Rate (Redis) ─► Model's Routes (in-memory snapshot)
        ─► first healthy Provider Account ─► upstream ── fails? ─► Cooldown, next Route
        ─► answer streamed to the client ─► Usage Log queued for the worker
```

Each role keeps a snapshot of API Keys, Models, Routes and Provider Accounts in memory, reloaded on change and every 30 seconds ([ADR 0020](docs/adr/0020-snapshot-reloads-on-an-interval-as-well-as-on-change.md), [ADR 0078](docs/adr/0078-api-keys-sign-in-from-the-snapshot-integration-secrets-from-postgresql.md)). Scale inference with `INFERENCE_PROCESSES` (processes on one port, [ADR 0025](docs/adr/0025-the-backend-runs-n-processes-on-one-port-with-node-cluster.md)) or with `docker compose up --scale inference=N`, which Caddy balances by least connections.

### Experimental: Rust chat engine

An experimental second chat engine, written in Rust, can serve the chat endpoints in place of Nest so its cost per stream can be measured ([ADR 0114](docs/adr/0114-an-experimental-rust-chat-engine-serves-the-chat-endpoints-behind-a-setting.md)). Nest stays the default, and nothing changes until you turn it on.

**What it covers.** All three chat endpoints: `POST /v1/chat/completions`, `POST /v1/messages` and `POST /v1/responses`. Every other endpoint always stays on Nest.

**Turn it on.** In the `.env` next to `compose.yaml`, set:

```sh
EXPERIMENTAL_CHAT_ENGINE=rust
COMPOSE_PROFILES=rust-chat
```

then run `docker compose up -d`. The `rust-chat` profile starts the `chat-engine` container, and Caddy sends the chat endpoints to it. Add capacity with `docker compose up -d --scale chat-engine=N`, which Caddy balances by least connections. On Docker Swarm, set `CHAT_ENGINE_REPLICAS` instead of the profile and rerun `swarm-deploy.sh`.

**Falling back.** Caddy sends a chat request to Nest instead while the engine is not running, refuses connections, or has not loaded its snapshot yet, so a stopped engine never stops chat. A stream that breaks midway still fails.

**Turn it off.** Set `EXPERIMENTAL_CHAT_ENGINE=nest` and restart Caddy with `docker compose up -d` (a plain `docker compose restart` keeps the old setting). Any value other than `nest` or `rust` stops Caddy from starting.

[GLOSSARY.md](GLOSSARY.md) defines the domain terms (Model, Route, Provider Account, Cooldown, Exhausted…). [docs/adr/](docs/adr/) records the design decisions.

---

## Benchmark

We measured RouterLM with [k6](https://k6.io). Provider time is left out, so the results show the cost of RouterLM alone. Each run sends `POST /v1/chat/completions`, `/v1/messages` and `/v1/responses` from 600 virtual users (VUs) for one minute; each VU sends its next request as soon as the last one ends. The node serving chat gets 2 CPUs and 2 GB in both runs, and both runs happened back to back.

**Nest gateway** (the default):

<img alt="Nest gateway benchmark: 408,335 requests, 6,761 requests per second, 4,364 failed requests, CPU and memory per node, and latency" src="docs/images/benchmark.svg" width="100%" />

**Rust chat engine** (experimental, `EXPERIMENTAL_CHAT_ENGINE=rust`):

<img alt="Rust chat engine benchmark: 627,159 requests, 10,443 requests per second, 0 failed requests, CPU and memory per node, and latency" src="docs/images/benchmark-rust.svg" width="100%" />

|                         | Nest gateway         | Rust chat engine | Rust vs Nest   |
| ----------------------- | -------------------- | ---------------- | -------------- |
| Total requests (60 s)   | 408,335              | 627,159          | +54%           |
| Requests / s            | 6,761                | 10,443           | +54%           |
| Failed requests         | 4,364 (1.07%, 502)   | 0                |                |
| CPU of the chat node    | 1.94 of 2 cores      | 1.64 of 2 cores  | −15%           |
| Memory of the chat node | 643 MiB              | 80 MiB           | 8× less        |
| Latency median / p95    | 64 ms / 183 ms       | 55 ms / 71 ms    | p95 −61%       |
| Latency p99 / max       | 514 ms / 1.01 s      | 102 ms / 281 ms  | p99 −80%       |

At this load the Nest gateway sits at its CPU limit and starts answering 502, while the Rust chat engine serves 54% more requests with none failing and CPU to spare. With the Rust chat engine on, the Nest gateway still runs beside it, but only to answer the engine's internal API.

<details>
<summary><b>Test setup</b></summary>

- **Node serving chat:** the Nest gateway as 1 container of 2 CPUs / 2 GB running 2 processes (`BACKEND_PROCESSES=2`), or the Rust chat engine as 1 container of 2 CPUs / 2 GB. k6 calls it directly: the benchmark stack has no edge proxy and no admin container, since it sends only inference traffic.
- **Worker:** 1 CPU / 1 GB. **PostgreSQL:** 1 CPU / 1 GB. **Redis:** 0.5 CPU / 512 MB.
- **Load:** 600 VUs for 60 s. CPU and memory are averaged over samples taken about every 5 s while k6 ran.

Run the same tests with `TOPOLOGY=cluster BENCH_RAW_VUS=600 bun run perf:k6` and `TOPOLOGY=cluster BENCH_RAW_VUS=600 CHAT_ENGINE=rust bun run perf:k6` (the first scenario of each). [tests/k6/README.md](tests/k6/README.md) describes the setup, the other scenarios, and how to find a node's limit.

</details>

---

## Configuration

Set environment variables in the `.env` next to `compose.yaml` (see [deploy/.env.example](deploy/.env.example)).

Settings a User changes in the dashboard live in the database instead. Examples are the Error Capture Retention Period and "Allow private upstreams". Turn on "Allow private upstreams" to give a Provider an http URL or a host on your network, such as Ollama or vLLM.

<details>
<summary><b>Environment variables</b></summary>

| Variable                        | Default                   | Purpose                                                                  |
| ------------------------------- | ------------------------- | ------------------------------------------------------------------------ |
| `ENCRYPTION_KEY`                | required                  | Encrypts Provider Account keys and API Keys. 32 bytes, base64.           |
| `POSTGRES_PASSWORD`             | required                  | Postgres uses it only when it first creates the db volume.               |
| `ROUTERLM_VERSION`              | the release's version     | The image version to run.                                                |
| `ROUTERLM_API_ADDRESS`          | `:3000`                   | What Caddy serves the gateway on. A hostname turns on HTTPS.             |
| `ROUTERLM_DASHBOARD_ADDRESS`    | `:3001`                   | What Caddy serves the dashboard on. A hostname turns on HTTPS.           |
| `WEB_ORIGIN`                    | `http://localhost:3001`   | The dashboard's public URL.                                              |
| `NUXT_PUBLIC_GATEWAY_URL`       | browser host, port `3000` | Gateway base URL shown in the `/docs` examples.                          |
| `SNAPSHOT_RELOAD_INTERVAL_MS`   | `30000`                   | How often each backend instance reloads its snapshot (ms).               |
| `INFERENCE_PROCESSES`           | `1`                       | Gateway processes in the inference container. Give it the VM's CPUs.     |
| `ADMIN_PROCESSES`               | `1`                       | Gateway processes in the admin container.                                |
| `ROUTERLM_SUBNET`               | `172.29.84.0/24`          | The compose network, and the only `X-Forwarded-For` source trusted.      |
| `BACKEND_PORT` / `WEB_PORT`     | `3000` / `3001`           | Host ports for the API and the dashboard over plain HTTP.                |
| `HTTP_PORT` / `HTTPS_PORT`      | `80` / `443`              | Host ports Caddy uses for hostname addresses.                            |
| `POSTGRES_USER` / `POSTGRES_DB` | `routerlm`                | Postgres uses them only when it first creates the db volume.             |
| `CONTROL_PLANE_PORT`            | unset                     | The worker's gRPC port for Integrations. Unset: no gRPC server starts.   |

</details>

<details>
<summary><b>Control plane over gRPC</b></summary>

An Integration manages its Customers' API Keys through the control plane: over HTTP/JSON under `/integration/v1` on the gateway's address, or over gRPC. Both serve [src/control-plane/data/control_plane.proto](src/control-plane/data/control_plane.proto) with the same results ([ADR 0033](docs/adr/0033-integrations-manage-keys-through-one-contract-over-http-and-grpc.md)).

Set `CONTROL_PLANE_PORT` (for example `50051`) to have the worker serve gRPC on that port. It is plaintext HTTP/2 (h2c), with no TLS. The Integration Secret goes in the `authorization` metadata as `Bearer rlmi_…`.

Never publish this port to the internet. The worker runs on Bun, whose HTTP/2 server accepts but ignores some flood and reset protections (such as limits on rapid stream resets). Keep the port on a private network that only your Integrations reach, or put a TLS proxy in front that speaks h2c to the worker. The compose file passes the variable to the worker but publishes no port: services on the compose network reach it at `worker:<port>`. Integrations on the public internet should use the HTTP adapter through Caddy instead.

</details>

---

## Development

The development stack in `docker-compose.yml` builds from the source and reloads on change:

```bash
git clone https://github.com/yhagus/routerlm-oss.git
cd routerlm-oss
sed "s|^ENCRYPTION_KEY=$|ENCRYPTION_KEY=$(openssl rand -base64 32)|" .env.example > .env
docker compose up -d
```

It takes its project name from the folder. For a default clone, that name is `routerlm-oss`, the same name that `deploy/compose.yaml` uses. In that folder, the two stacks share containers and data.

It runs the same layout as `deploy/compose.yaml`: Caddy on `localhost:3000` sends `/v1` and `/health` to the `inference` container and `/integration/v1` to `admin`, and `localhost:3001` serves the dashboard, whose `/api` reaches `admin` on the compose network only. Both backend containers reload on change. It uses plain HTTP and ports instead of HTTPS and hostnames.

Unlike `deploy/compose.yaml`, the development stack always serves the control plane over gRPC and publishes it on `127.0.0.1:50051` (change the host port with `CONTROL_PLANE_PORT`).

<details>
<summary><b>Try the production images locally</b></summary>

Build the images and run `scripts/smoke-production.sh`. The script uses its own project name and throwaway volumes:

```bash
docker build --target production -t ghcr.io/yhagus/routerlm-backend:local .
docker build --target production -t ghcr.io/yhagus/routerlm-web:local web
ROUTERLM_VERSION=local scripts/smoke-production.sh
```

</details>

[AGENTS.md](AGENTS.md) lists the checks, the test setup and the project conventions.

---

## License

[Apache License 2.0](LICENSE).
