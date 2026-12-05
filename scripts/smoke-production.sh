#!/usr/bin/env bash
# Boots deploy/compose.yaml against images already present locally and checks
# that migrate exits 0, Caddy routes /health and /v1 to inference and
# /integration/v1 to admin, keeps /api and /internal off the API port, and
# serves the web app. Then it checks the experimental Rust chat engine's
# routing (ADR 0114): with EXPERIMENTAL_CHAT_ENGINE=rust and the rust-chat
# profile, chat completions reach chat-engine; unset, they reach inference;
# with the engine stopped, they fall back to inference; any other value stops
# Caddy. Removes the stack and its volumes afterwards, pass or fail.
#
#   ROUTERLM_VERSION=<local tag> scripts/smoke-production.sh
#
# Runs under its own project name, subnet and free-ish ports so it never
# touches a real install's routerlm-oss volumes or network.
set -euo pipefail

: "${ROUTERLM_VERSION:?set ROUTERLM_VERSION to the tag of the local images}"
cd "$(dirname "$0")/../deploy"

export COMPOSE_PROJECT_NAME="routerlm-smoke-$$"
export ENCRYPTION_KEY="$(openssl rand -base64 32)"
export POSTGRES_PASSWORD="smoke-$$"
export BACKEND_PORT="${BACKEND_PORT:-43000}"
export WEB_PORT="${WEB_PORT:-43001}"
export HTTP_PORT="${HTTP_PORT:-43080}"
export HTTPS_PORT="${HTTPS_PORT:-43443}"
export ROUTERLM_SUBNET="${ROUTERLM_SUBNET:-172.29.85.0/24}"
export EXPERIMENTAL_CHAT_ENGINE=rust
export COMPOSE_PROFILES=rust-chat
compose=(docker compose -f compose.yaml)

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then "${compose[@]}" logs --no-color || true; fi
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

# The RouterLM images under test were built here and are already present, so
# only Postgres and Redis get pulled.
"${compose[@]}" up -d

wait_for() { # url, label
  for _ in $(seq 1 60); do
    if curl -fs -o /dev/null "$1"; then echo "ok: $2"; return 0; fi
    sleep 2
  done
  echo "timed out waiting for $2 ($1)" >&2
  return 1
}

wait_for "http://localhost:$BACKEND_PORT/health" "inference /health"
wait_for "http://localhost:$WEB_PORT/" "web"

expect_status() { # url, status, label
  actual="$(curl -s -o /dev/null -w '%{http_code}' "$1")"
  if [ "$actual" != "$2" ]; then
    echo "$3: expected $2 from $1, got $actual" >&2
    return 1
  fi
  echo "ok: $3"
}

expect_status "http://localhost:$BACKEND_PORT/v1/models" 401 "inference serves /v1"
expect_status "http://localhost:$BACKEND_PORT/integration/v1/models" 401 "admin serves /integration/v1"
expect_status "http://localhost:$BACKEND_PORT/api/auth/me" 404 "/api is not on the API port"
expect_status "http://localhost:$WEB_PORT/api/auth/me" 401 "web reaches admin's /api"

# Caddy's own 404 has an empty body; Nest's has a JSON one.
internal_url="http://localhost:$BACKEND_PORT/internal/chat-engine/oauth-tokens"
internal_status="$(curl -s -o /dev/null -w '%{http_code} %{size_download}' "$internal_url")"
if [ "$internal_status" != "404 0" ]; then
  echo "/internal is not closed at Caddy: expected '404 0' (status, body bytes), got '$internal_status'" >&2
  exit 1
fi
echo "ok: /internal answers 404 at Caddy"

migrate_exit="$(docker inspect -f '{{.State.ExitCode}}' "$("${compose[@]}" ps -aq migrate)")"
if [ "$migrate_exit" != "0" ]; then
  echo "migrate exited with $migrate_exit" >&2
  exit 1
fi
echo "ok: migrate exited 0"

# --- Rust chat engine routing (ADR 0114) -------------------------------------
# A chat completion with an unknown API Key answers 401 from whichever engine
# gets it, and the failure Caddy answers when it reaches none. Stopping
# inference tells the two engines apart.
chat_status() {
  curl -s -o /dev/null -w '%{http_code}' -X POST \
    -H 'Authorization: Bearer rlm_smoke_unknown_key' -H 'Content-Type: application/json' \
    -d '{"model":"smoke","messages":[{"role":"user","content":"hi"}]}' \
    "http://localhost:$BACKEND_PORT/v1/chat/completions"
}

get_status() { # url
  curl -s -o /dev/null -w '%{http_code}' "$1"
}

# Caddy notices a stopped or recreated container within seconds, not at once.
eventually() { # status pattern (a case pattern), label, command printing a status
  pattern="$1" label="$2" actual=""
  shift 2
  for _ in $(seq 1 30); do
    actual="$("$@")"
    # shellcheck disable=SC2254
    case "$actual" in $pattern) echo "ok: $label"; return 0 ;; esac
    sleep 2
  done
  echo "$label: expected $pattern, last got $actual" >&2
  return 1
}

recreate_caddy() { # runs with the caller's EXPERIMENTAL_CHAT_ENGINE
  "${compose[@]}" up -d --no-deps caddy >/dev/null 2>&1
}

eventually 401 "chat completions answer with the engine on" chat_status

"${compose[@]}" stop inference >/dev/null 2>&1
eventually 401 "chat completions reach chat-engine with inference stopped" chat_status
eventually '50[23]' "other /v1 paths stay on inference" get_status "http://localhost:$BACKEND_PORT/v1/models"

(unset EXPERIMENTAL_CHAT_ENGINE; recreate_caddy)
eventually '50[23]' "with the setting unset, chat completions do not reach chat-engine" chat_status
"${compose[@]}" start inference >/dev/null 2>&1
wait_for "http://localhost:$BACKEND_PORT/health" "inference /health again"
eventually 401 "with the setting unset, chat completions reach inference" chat_status

"${compose[@]}" stop chat-engine >/dev/null 2>&1
recreate_caddy
eventually 401 "with chat-engine stopped, chat completions fall back to inference" chat_status

if EXPERIMENTAL_CHAT_ENGINE=bogus "${compose[@]}" run --rm --no-deps caddy >/dev/null 2>&1; then
  echo "Caddy started with EXPERIMENTAL_CHAT_ENGINE=bogus" >&2
  exit 1
fi
echo "ok: Caddy refuses an unknown EXPERIMENTAL_CHAT_ENGINE"
