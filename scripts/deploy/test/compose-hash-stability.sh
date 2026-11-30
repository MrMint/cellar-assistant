#!/usr/bin/env bash
# Self-test: which production services a deploy recreates when nothing about
# them changed. Run by stack-ci's `compose` job; runnable by hand:
#
#   scripts/deploy/test/compose-hash-stability.sh
#
# The deployer (scripts/deploy/pull-deploy.sh) exports every release into its
# own tree, releases/<sha>/, and runs compose from there. `docker compose up`
# recreates a container when its service's config hash changes, and a bind
# mount's source path is part of that hash — so a service that bind-mounts
# anything relative to infra/ is recreated on EVERY deploy, whatever changed.
# For postgres that meant a database restart under the still-running old app
# in the migrate step, ~45 s of 500s on 1.2.0 and 1.3.0 (2026-11-29).
#
# This copies the same commit's infra/ to two different paths, renders the
# production config from each with `docker compose config --hash`, and asserts:
#
#   1. postgres, minio, placement and scheduler hash the SAME from both paths:
#      a deploy that does not change their definition or image leaves them up.
#   2. actors-dapr and api-dapr hash DIFFERENTLY: their config is bind-mounted
#      from the release tree on purpose, so they are swapped with every release
#      alongside the apps (whose images change per sha, which hashing the same
#      env cannot show). If this starts passing as "same", the sidecars stopped
#      following the release and a Dapr component change would not deploy.
#   3. The production sidecars mount infra/dapr/config.prod.yaml at
#      /dapr/config.yaml, the development render still mounts config.yaml, and
#      the two files differ only in tracing.samplingRate ("0.1" vs "1").
#
# Needs docker (compose v2.24+, `config --hash`) and jq. No daemon state is
# touched: `config` only renders.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

FAILED=0
PASSED=0
pass() { PASSED=$((PASSED + 1)); printf 'HASH PASS %s\n' "$*"; }
fail() { FAILED=$((FAILED + 1)); printf 'HASH FAIL %s\n' "$*"; }
check() { local what="$1"; shift; if "$@"; then pass "$what"; else fail "$what"; fi; }

clean() { env -i PATH="$PATH" HOME="$HOME" ${DOCKER_HOST:+DOCKER_HOST="$DOCKER_HOST"} "$@"; }

# Every blank value in the example filled with a throwaway, as
# prod-config-selftest.sh does, so every `:?` in the overlay is satisfied.
sed -E 's/^([A-Z_][A-Z0-9_]*)=$/\1=selftest-value/' "$ROOT/infra/.env.prod.example" > "$WORK/env"

for r in release-a release-b; do
  mkdir -p "$WORK/$r"
  cp -R "$ROOT/infra" "$WORK/$r/infra"
done

hashes() {
  clean docker compose -p cellar-prod -f "$WORK/$1/infra/docker-compose.yml" \
    -f "$WORK/$1/infra/docker-compose.prod.yml" --env-file "$WORK/env" config --hash '*'
}
hashes release-a | sort > "$WORK/a.hash"
hashes release-b | sort > "$WORK/b.hash"
hash_of() { awk -v s="$2" '$1 == s { print $2 }' "$WORK/$1.hash"; }

for svc in postgres minio placement scheduler; do
  a="$(hash_of a "$svc")"
  b="$(hash_of b "$svc")"
  if [ -z "$a" ]; then
    fail "$svc: not in the production render"
  elif [ "$a" = "$b" ]; then
    pass "$svc: same hash from two release paths (not recreated by an unrelated deploy)"
  else
    fail "$svc: hash depends on the release path, so every deploy recreates it"
    clean docker compose -f "$WORK/release-a/infra/docker-compose.yml" \
      -f "$WORK/release-a/infra/docker-compose.prod.yml" --env-file "$WORK/env" \
      config --format json | jq --arg s "$svc" '.services[$s].volumes // []' | sed 's/^/    /'
  fi
done

for svc in actors-dapr api-dapr; do
  a="$(hash_of a "$svc")"
  b="$(hash_of b "$svc")"
  if [ -n "$a" ] && [ "$a" != "$b" ]; then
    pass "$svc: follows the release tree (swapped with every release)"
  else
    fail "$svc: no longer bind-mounts its config from the release tree"
  fi
done

# --- the production Dapr Configuration
prod_json="$(clean docker compose -f "$ROOT/infra/docker-compose.yml" \
  -f "$ROOT/infra/docker-compose.prod.yml" --env-file "$WORK/env" config --format json)"
dev_json="$(clean docker compose -f "$ROOT/infra/docker-compose.yml" --env-file /dev/null config --format json)"
config_source() { # json service
  jq -r --arg s "$2" '.services[$s].volumes[] | select(.target == "/dapr/config.yaml") | .source' <<< "$1"
}
for svc in actors-dapr api-dapr; do
  src="$(config_source "$prod_json" "$svc")"
  if [ "$src" = "$ROOT/infra/dapr/config.prod.yaml" ]; then
    pass "$svc: production mounts infra/dapr/config.prod.yaml"
  else
    fail "$svc: production mounts [$src] at /dapr/config.yaml, not config.prod.yaml"
  fi
  n="$(jq --arg s "$svc" '[.services[$s].volumes[] | select(.target == "/dapr/config.yaml")] | length' <<< "$prod_json")"
  check "$svc: exactly one mount at /dapr/config.yaml (found $n)" test "$n" = 1
  src="$(config_source "$dev_json" "$svc")"
  if [ "$src" = "$ROOT/infra/dapr/config.yaml" ]; then
    pass "$svc: development still mounts infra/dapr/config.yaml"
  else
    fail "$svc: development mounts [$src], not config.yaml"
  fi
done

strip() { grep -vE '^[[:space:]]*(#|$)' "$1" | grep -v 'samplingRate:'; }
rate() { sed -n 's/^[[:space:]]*samplingRate:[[:space:]]*//p' "$1"; }
if diff <(strip "$ROOT/infra/dapr/config.yaml") <(strip "$ROOT/infra/dapr/config.prod.yaml") > "$WORK/dapr.diff"; then
  pass "config.prod.yaml matches config.yaml apart from samplingRate"
else
  fail "config.prod.yaml has drifted from config.yaml:"
  sed 's/^/    /' "$WORK/dapr.diff"
fi
dev_rate="$(rate "$ROOT/infra/dapr/config.yaml")"
prod_rate="$(rate "$ROOT/infra/dapr/config.prod.yaml")"
check "dev samplingRate is \"1\" (found $dev_rate)" test "$dev_rate" = '"1"'
check "prod samplingRate is \"0.1\" (found $prod_rate)" test "$prod_rate" = '"0.1"'

printf '\n%s passed, %s failed\n' "$PASSED" "$FAILED"
[ "$FAILED" = 0 ]
