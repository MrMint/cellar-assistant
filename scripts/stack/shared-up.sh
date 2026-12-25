#!/usr/bin/env bash
# `bun run stack:up`: the shared (all-compose) lane, after two checks that
# otherwise fail silently inside a container.
#
# Measured 2026-11-29, bringing the lane up from a brand-new worktree:
#
# 1. `cellar-stack-actors-1` crash-looped on `Could not load the "sharp"
#    module using the linux-arm64 runtime`. `api` and `actors` bind-mount the
#    worktree — node_modules included — and a `bun install` on a Mac fetches
#    only the darwin build of sharp's native binding. `bun install` takes
#    `--os`/`--cpu` on the command line only (no bunfig key), so this adds the
#    container's build beside the host's. The lockfile does not change.
# 2. With no `infra/.env` the actor host exits on boot in `readAuthConfig`
#    (`BETTER_AUTH_SECRET is required`) and restarts forever. `dev:doctor --
#    --fix` creates it; this only says so before anything starts.
#
# CI never runs this: its workflows call `docker compose` directly.
#
# bash 3.2 (macOS): no associative arrays, no `mapfile`.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
COMPOSE_FILE="$REPO_ROOT/infra/docker-compose.yml"

say() { printf '==> stack:up: %s\n' "$*"; }

# --- 2. the auth secret --------------------------------------------------------
if [ ! -f "$REPO_ROOT/infra/.env" ] && [ -z "${BETTER_AUTH_SECRET:-}" ]; then
  say "no infra/.env (and no BETTER_AUTH_SECRET in the environment): the actor host would exit on boot."
  say "run: bun run dev:doctor -- --fix   (creates infra/.env with a generated secret), then stack:up again"
  exit 1
fi

# --- 1. sharp's native binding for the containers ------------------------------
node_arch() {
  case "$1" in
    aarch64 | arm64) echo arm64 ;;
    x86_64 | amd64) echo x64 ;;
    *) echo "" ;;
  esac
}
container_arch="$(node_arch "$(docker info --format '{{.Architecture}}' 2>/dev/null || true)")"
host_arch="$(node_arch "$(uname -m)")"
host_os="$(uname -s | tr '[:upper:]' '[:lower:]')"
store="$REPO_ROOT/node_modules/.bun"

if [ -n "$container_arch" ] && [ -d "$store" ] && ls "$store" | grep -q '^sharp@' \
  && ! ls "$store" | grep -q "^@img+sharp-linux-${container_arch}@"; then
  say "node_modules has no linux-${container_arch} build of sharp, which the bind-mounted actor host needs;"
  say "adding it beside the ${host_os}-${host_arch} one (bun install --os/--cpu; the lockfile does not change)"
  (cd "$REPO_ROOT" && bun install \
    --os=linux --os="$host_os" \
    --cpu="$container_arch" --cpu="${host_arch:-$container_arch}")
fi

# Local data, rebuilt by a seed: see POSTGRES_DURABILITY in infra/docker-compose.yml.
export POSTGRES_DURABILITY="${POSTGRES_DURABILITY:-off}"

exec docker compose -f "$COMPOSE_FILE" up -d "$@"
