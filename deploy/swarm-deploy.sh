#!/bin/sh
# Deploys or upgrades RouterLM on Docker Swarm from stack.yaml (ADR 0108).
# Run it on a manager node, in the folder holding stack.yaml, Caddyfile and
# .env:
#
#   sh swarm-deploy.sh            # stack name routerlm-oss
#   STACK_NAME=other sh swarm-deploy.sh
#
# 1. Loads .env and checks the required settings.
# 2. Refuses image versions below 6.0.0, which this stack does not support.
# 3. Applies pending migrations and seeds the Catalog against DATABASE_URL,
#    before any new code starts.
# 4. Deploys stack.yaml and waits until every service has converged; a
#    failed update rolls back on its own.
set -eu

cd "$(dirname "$0")"
STACK_NAME=${STACK_NAME:-routerlm-oss}
MINIMUM_MAJOR_VERSION=6

if [ ! -f .env ]; then
  echo "swarm-deploy: no .env next to stack.yaml; copy env.example to .env and fill it in" >&2
  exit 1
fi
set -a
. ./.env
set +a

for name in ENCRYPTION_KEY DATABASE_URL; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "swarm-deploy: set $name in .env" >&2
    exit 1
  fi
done

ROUTERLM_VERSION=${ROUTERLM_VERSION:-latest}
export ROUTERLM_VERSION
if [ "$ROUTERLM_VERSION" != latest ]; then
  major=${ROUTERLM_VERSION%%.*}
  case $major in
    '' | *[!0-9]*)
      echo "swarm-deploy: ROUTERLM_VERSION=$ROUTERLM_VERSION is not a version like 6.7.0" >&2
      exit 1
      ;;
  esac
  if [ "$major" -lt "$MINIMUM_MAJOR_VERSION" ]; then
    echo "swarm-deploy: ROUTERLM_VERSION=$ROUTERLM_VERSION is deprecated; stack.yaml needs $MINIMUM_MAJOR_VERSION.0.0 or later" >&2
    exit 1
  fi
fi

image="ghcr.io/yhagus/routerlm-backend:$ROUTERLM_VERSION"
echo "swarm-deploy: migrating with $image"
docker pull --quiet "$image" >/dev/null
docker run --rm \
  -e DATABASE_URL \
  -e ENCRYPTION_KEY \
  -e REDIS_URL=redis://redis:6379 \
  "$image" bun dist/migrate.js

echo "swarm-deploy: deploying stack $STACK_NAME"
docker stack deploy --with-registry-auth --detach=false -c stack.yaml "$STACK_NAME"
