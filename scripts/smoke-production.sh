#!/usr/bin/env bash
# Boots deploy/compose.yaml against images already present locally and checks
# that migrate exits 0, Caddy routes /health and /v1 to inference and
# /integration/v1 to admin, keeps /api and /internal off the API port, sends
# the dashboard port's /api to admin, and serves the web app. Then it checks
# the experimental Rust chat engine's routing (ADR 0114): with
# EXPERIMENTAL_CHAT_ENGINE=rust and the rust-chat profile, chat completions,
# messages and responses reach chat-engine and /v1/models stays on inference;
# unset, they reach inference; with the engine stopped, they fall back to
# inference; any other value stops Caddy.
# Removes the stack and its volumes afterwards, pass or fail.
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
expect_status "http://localhost:$WEB_PORT/api/auth/me" 401 "the dashboard port sends /api to admin"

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
# Each chat endpoint answers an unknown API Key with 401 in its own error
# envelope, from whichever engine gets it: an Anthropic authentication_error
# on /v1/messages, an OpenAI invalid_request_error on the other two. Caddy's
# own failure (502 or 503) carries neither. Stopping inference tells the two
# engines apart.
OPENAI_UNAUTHORIZED='401 invalid_request_error'
ANTHROPIC_UNAUTHORIZED='401 authentication_error'
UNREACHABLE='50[23]'

chat_answer() { # path, JSON body; prints the status and the error type, if any
  answer="$(curl -s -w ' %{http_code}' -X POST \
    -H 'Authorization: Bearer rlm_smoke_unknown_key' -H 'Content-Type: application/json' \
    -d "$2" "http://localhost:$BACKEND_PORT$1")"
  error_type="$(grep -o '"type": *"[a-z_]*_error"' <<<"$answer" | head -n 1 | cut -d '"' -f 4 || true)"
  echo "${answer##* }${error_type:+ $error_type}"
}

chat_completion_answer() {
  chat_answer /v1/chat/completions '{"model":"smoke","messages":[{"role":"user","content":"hi"}]}'
}

message_answer() {
  chat_answer /v1/messages '{"model":"smoke","max_tokens":16,"messages":[{"role":"user","content":"hi"}]}'
}

response_answer() {
  chat_answer /v1/responses '{"model":"smoke","input":"hi"}'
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

every_chat_endpoint() { # label, pattern for the OpenAI endpoints, pattern for /v1/messages
  eventually "$2" "chat completions $1" chat_completion_answer
  eventually "$3" "messages $1" message_answer
  eventually "$2" "responses $1" response_answer
}

recreate_caddy() { # runs with the caller's EXPERIMENTAL_CHAT_ENGINE
  "${compose[@]}" up -d --no-deps caddy >/dev/null 2>&1
}

every_chat_endpoint "answer with the engine on" "$OPENAI_UNAUTHORIZED" "$ANTHROPIC_UNAUTHORIZED"
eventually 401 "/v1/models reaches inference with the engine on" get_status "http://localhost:$BACKEND_PORT/v1/models"

"${compose[@]}" stop inference >/dev/null 2>&1
every_chat_endpoint "reach chat-engine with inference stopped" "$OPENAI_UNAUTHORIZED" "$ANTHROPIC_UNAUTHORIZED"
eventually "$UNREACHABLE" "/v1/models stays on inference" get_status "http://localhost:$BACKEND_PORT/v1/models"

(unset EXPERIMENTAL_CHAT_ENGINE; recreate_caddy)
every_chat_endpoint "do not reach chat-engine with the setting unset" "$UNREACHABLE" "$UNREACHABLE"
"${compose[@]}" start inference >/dev/null 2>&1
wait_for "http://localhost:$BACKEND_PORT/health" "inference /health again"
every_chat_endpoint "reach inference with the setting unset" "$OPENAI_UNAUTHORIZED" "$ANTHROPIC_UNAUTHORIZED"

"${compose[@]}" stop chat-engine >/dev/null 2>&1
recreate_caddy
every_chat_endpoint "fall back to inference with chat-engine stopped" "$OPENAI_UNAUTHORIZED" "$ANTHROPIC_UNAUTHORIZED"

if EXPERIMENTAL_CHAT_ENGINE=bogus "${compose[@]}" run --rm --no-deps caddy >/dev/null 2>&1; then
  echo "Caddy started with EXPERIMENTAL_CHAT_ENGINE=bogus" >&2
  exit 1
fi
echo "ok: Caddy refuses an unknown EXPERIMENTAL_CHAT_ENGINE"
