#!/usr/bin/env bash
# Self-test for the production compose config and its deploy-time guard.
# Run by stack-ci's `compose` job; runnable by hand from any checkout:
#
#   scripts/deploy/prod-config-selftest.sh
#
# Asserts, with no .env.prod and no secret of any kind (every value below is
# generated here):
#
#   1. The overlay renders. `docker compose -f base -f prod config` with an env
#      file built FROM infra/.env.prod.example — every blank value filled with a
#      throwaway — so a `:?` variable the example forgot to list fails here,
#      not on Loki mid-deploy.
#   2. scripts/deploy/check-prod-config.mjs passes that config.
#   3. It REFUSES each published development secret, one at a time: every
#      secret-named variable the base file gives a non-empty default is set to
#      exactly that default, and the guard must exit 1 naming it. The list is
#      derived from the base render, so it cannot go stale.
#   4. A required secret left blank fails the render (the overlay's `:?`),
#      for every `:?` variable .env.prod.example leaves blank — derived from
#      the overlay, so a new required secret is covered the day it lands.
#   5. The guard REFUSES each way the edge could widen — a VIRTUAL_PATH dropped
#      or widened, a VIRTUAL_HOST on a service that must not have one,
#      VIRTUAL_DEST set, a port on every interface — by mutating the good
#      production render one way at a time.
#   6. infra/nginx-proxy/vhost.d/*.conf pass `nginx -t` inside the nginx-proxy
#      image Loki runs (NGINX_PROXY_IMAGE, digest-pinned below), as server-level
#      includes — the same test scripts/deploy/edge.sh runs before installing.
#   7. AUTH_PASSWORD_MODE reaches the containers: `enabled` on the dev render's
#      actors AND client (the e2e suite signs in by password), `signin-only` on
#      the production render's actors — from .env.prod.example, and by the
#      overlay's default when .env.prod omits it. The guard refuses
#      `enabled`, a missing or misspelled mode, and `disabled` with no OAuth
#      pair, and accepts `disabled` with one.
#   8. Edge-route parity (scripts/deploy/check-edge-routes.mjs): the api's
#      VIRTUAL_PATH forwards exactly the routes in services/api/src/routes.ts,
#      and actors' exactly better-auth's mount — and the checker refuses a
#      render that leaves a route off the edge or forwards a path no route
#      serves.
#   9. What runs (bun15, L14): the production render runs `/app/server` from
#      `/app` for api and actors, and the guard refuses each way that could
#      slip — the base file's `bun src/index.ts` or working_dir coming back,
#      the command or working_dir dropped, a node/bun command, an entrypoint.
#
# Needs docker (compose v2.24+) and node. Prints variable names, never values —
# though every value here is a throwaway anyway.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BASE="$ROOT/infra/docker-compose.yml"
PROD="$ROOT/infra/docker-compose.prod.yml"
EXAMPLE="$ROOT/infra/.env.prod.example"
CHECK="$ROOT/scripts/deploy/check-prod-config.mjs"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# A clean environment for every compose call, so nothing in the caller's shell
# (a DAPR_API_TOKEN exported for the dev lane, say) leaks into either render.
clean() {
  env -i PATH="$PATH" HOME="$HOME" ${DOCKER_HOST:+DOCKER_HOST="$DOCKER_HOST"} "$@"
}

render_dev() {
  clean docker compose -f "$BASE" --env-file /dev/null config --format json
}
render_prod() {
  clean docker compose -f "$BASE" -f "$PROD" --env-file "$1" config --format json
}
guard() {
  { printf '{"dev":'; render_dev; printf ',"prod":'; render_prod "$1"; printf '}'; } | node "$CHECK"
}
# The guard over the good render with one JS mutation applied to `prod`
# (a function of `p`, the parsed production config).
guard_mutated() {
  local mutation="$1"
  # shellcheck disable=SC2016  # JS, for node — not the shell
  { printf '{"dev":'; render_dev; printf ',"prod":'; render_prod "$GOOD" | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const p = JSON.parse(s);
        ('"$mutation"')(p);
        process.stdout.write(JSON.stringify(p));
      });'; printf '}'; } | node "$CHECK"
}

# 1 — the good env: the example, blanks filled.
GOOD="$WORK/good.env"
i=0
while IFS= read -r line || [ -n "$line" ]; do
  if [[ "$line" =~ ^([A-Z0-9_]+)=$ ]]; then
    i=$((i + 1))
    printf '%s=selftest-%s-%s\n' "${BASH_REMATCH[1]}" "$i" "$RANDOM$RANDOM" >>"$GOOD"
  else
    printf '%s\n' "$line" >>"$GOOD"
  fi
done <"$EXAMPLE"

clean docker compose -f "$BASE" -f "$PROD" --env-file "$GOOD" config --quiet
echo "ok 1 - base + prod overlay render with every blank in .env.prod.example filled"

guard "$GOOD" >/dev/null
echo "ok 2 - check-prod-config passes a config with no published secret"

# 3 — every published secret, one at a time. `name=value` pairs from the dev
# render, restricted to names .env.prod.example actually defines (those are the
# ones an operator sets; DATABASE_URL-style derived values follow them).
# shellcheck disable=SC2016  # a JS template literal, for node — not the shell
pairs="$(render_dev | node -e '
  const re = /(PASSWORD|SECRET|TOKEN|WEBHOOK_URL|API_KEY|CREDENTIALS_JSON)$/;
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const seen = new Map();
    for (const svc of Object.values(JSON.parse(s).services))
      for (const [k, v] of Object.entries(svc.environment ?? {}))
        if (re.test(k) && typeof v === "string" && v !== "") seen.set(k, v);
    for (const [k, v] of seen) console.log(`${k}\t${v}`);
  });')"
tested=0
while IFS=$'\t' read -r name value; do
  grep -q "^${name}=" "$EXAMPLE" || continue
  BAD="$WORK/bad-$name.env"
  grep -v "^${name}=" "$GOOD" >"$BAD"
  printf '%s=%s\n' "$name" "$value" >>"$BAD"
  set +e
  out="$(guard "$BAD" 2>&1)"
  rc=$?
  set -e
  if [ "$rc" -ne 1 ] || ! grep -q "\.${name} is set to a PUBLISHED" <<<"$out"; then
    echo "not ok 3 - check-prod-config accepted the published development value of $name (rc=$rc)" >&2
    echo "$out" >&2
    exit 1
  fi
  if grep -qF -- "$value" <<<"$out"; then
    echo "not ok 3 - check-prod-config printed the value of $name" >&2
    exit 1
  fi
  tested=$((tested + 1))
  echo "ok 3.$tested - refuses the published development value of $name, without printing it"
done <<<"$pairs"
# The dev render has five today (APP_API_TOKEN, AUTH_PROXY_SECRET,
# DAPR_API_TOKEN, MINIO_ROOT_PASSWORD, POSTGRES_PASSWORD — DISCORD_WEBHOOK_URL
# left with the alert webhook, 2026-10-05); fewer than three means the loop
# above stopped seeing them, not that they went away.
if [ "$tested" -lt 3 ]; then
  echo "not ok 3 - only $tested published secret(s) exercised; the derivation is broken" >&2
  exit 1
fi

# 4 — every required secret fails closed when blank. The names are the
# overlay's own `${NAME:?…}` references that are secret-named and that
# .env.prod.example leaves blank for the operator to fill.
required=0
while IFS= read -r name; do
  grep -q "^${name}=$" "$EXAMPLE" || continue
  BLANK="$WORK/blank-$name.env"
  grep -v "^${name}=" "$GOOD" >"$BLANK"
  printf '%s=\n' "$name" >>"$BLANK"
  if clean docker compose -f "$BASE" -f "$PROD" --env-file "$BLANK" config --quiet 2>/dev/null; then
    echo "not ok 4 - the prod overlay rendered with $name blank" >&2
    exit 1
  fi
  required=$((required + 1))
  echo "ok 4.$required - a blank $name fails the production render"
done < <(grep -oE '\$\{[A-Z0-9_]+:\?' "$PROD" | sed -E 's/^\$\{//; s/:\?$//' | sort -u |
  grep -E '(PASSWORD|SECRET|TOKEN|WEBHOOK_URL|API_KEY|CREDENTIALS_JSON)$')
if [ "$required" -lt 3 ]; then
  echo "not ok 4 - only $required required secret(s) exercised; the derivation is broken" >&2
  exit 1
fi

# 5 — the edge's shape fails closed.
# shellcheck disable=SC2016  # JS, for node — not the shell
mutations=(
  'drops actors VIRTUAL_PATH|(p) => { delete p.services.actors.environment.VIRTUAL_PATH; }'
  'widens actors VIRTUAL_PATH to /|(p) => { p.services.actors.environment.VIRTUAL_PATH = "/"; }'
  'widens api VIRTUAL_PATH|(p) => { p.services.api.environment.VIRTUAL_PATH = "~ ^/"; }'
  'reverts api VIRTUAL_PATH to the pre-tiles value|(p) => { p.services.api.environment.VIRTUAL_PATH = "~ ^/(graphql|healthz)$$"; }'
  'widens api tiles path|(p) => { p.services.api.environment.VIRTUAL_PATH = "~ ^/(graphql|healthz|tiles/.*)$$"; }'
  'gives postgres a VIRTUAL_HOST|(p) => { p.services.postgres.environment.VIRTUAL_HOST = "db.example.com"; }'
  'drops minio VIRTUAL_HOST|(p) => { delete p.services.minio.environment.VIRTUAL_HOST; }'
  'puts minio on the edge hostname|(p) => { p.services.minio.environment.VIRTUAL_HOST = p.services.api.environment.VIRTUAL_HOST; }'
  'sets VIRTUAL_DEST on actors|(p) => { p.services.actors.environment.VIRTUAL_DEST = "/"; }'
  'publishes postgres on every interface|(p) => { p.services.postgres.ports[0].host_ip = ""; }'
  'publishes 443 on 0.0.0.0|(p) => { p.services.api.ports.push({ mode: "ingress", host_ip: "0.0.0.0", target: 443, published: "443", protocol: "tcp" }); }'
)
n=0
for entry in "${mutations[@]}"; do
  what="${entry%%|*}"
  js="${entry#*|}"
  n=$((n + 1))
  set +e
  out="$(guard_mutated "$js" 2>&1)"
  rc=$?
  set -e
  if [ "$rc" -ne 1 ] || ! grep -q '::error::edge:' <<<"$out"; then
    echo "not ok 5.$n - check-prod-config accepted a render that $what (rc=$rc)" >&2
    echo "$out" >&2
    exit 1
  fi
  echo "ok 5.$n - refuses a render that $what"
done

# 7 — the password mode is passed through, and the guard holds the line.
# A missing pass-through has silently disabled a feature in this repo before, so
# the rendered environment is checked, not the YAML.
mode_of() { # <render json on stdin> <service>
  node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const v = JSON.parse(s).services[process.argv[1]]?.environment?.AUTH_PASSWORD_MODE;
    process.stdout.write(v === undefined ? "<unset>" : v); });' "$1"
}
for svc in actors client; do
  got="$(render_dev | mode_of "$svc")"
  if [ "$got" != "enabled" ]; then
    echo "not ok 7 - dev render: $svc AUTH_PASSWORD_MODE is $got, want enabled" >&2
    exit 1
  fi
done
echo "ok 7.1 - dev render passes AUTH_PASSWORD_MODE=enabled to actors and client"
got="$(render_prod "$GOOD" | mode_of actors)"
if [ "$got" != "signin-only" ]; then
  echo "not ok 7.2 - prod render: actors AUTH_PASSWORD_MODE is $got, want signin-only" >&2
  exit 1
fi
echo "ok 7.2 - prod render passes AUTH_PASSWORD_MODE=signin-only (from .env.prod.example) to actors"
NOMODE="$WORK/no-mode.env"
grep -v '^AUTH_PASSWORD_MODE=' "$GOOD" >"$NOMODE"
got="$(render_prod "$NOMODE" | mode_of actors)"
if [ "$got" != "signin-only" ]; then
  echo "not ok 7.3 - prod render without the variable: actors AUTH_PASSWORD_MODE is $got, want signin-only" >&2
  exit 1
fi
echo "ok 7.3 - an .env.prod without AUTH_PASSWORD_MODE still renders signin-only"
# shellcheck disable=SC2016  # JS, for node — not the shell
refused=(
  'sets it to enabled|(p) => { p.services.actors.environment.AUTH_PASSWORD_MODE = "enabled"; }'
  'drops it|(p) => { delete p.services.actors.environment.AUTH_PASSWORD_MODE; }'
  'misspells it|(p) => { p.services.actors.environment.AUTH_PASSWORD_MODE = "signin_only"; }'
  'disables it with no OAuth pair|(p) => { const e = p.services.actors.environment; e.AUTH_PASSWORD_MODE = "disabled"; for (const k of Object.keys(e)) if (/_OAUTH_CLIENT_SECRET$/.test(k)) e[k] = ""; }'
)
n=3
for entry in "${refused[@]}"; do
  what="${entry%%|*}"
  js="${entry#*|}"
  n=$((n + 1))
  set +e
  out="$(guard_mutated "$js" 2>&1)"
  rc=$?
  set -e
  if [ "$rc" -ne 1 ] || ! grep -q '::error::auth:' <<<"$out"; then
    echo "not ok 7.$n - check-prod-config accepted a render that $what (rc=$rc)" >&2
    echo "$out" >&2
    exit 1
  fi
  echo "ok 7.$n - refuses a render whose AUTH_PASSWORD_MODE $what"
done
n=$((n + 1))
# shellcheck disable=SC2016  # JS, for node — not the shell
guard_mutated '(p) => { p.services.actors.environment.AUTH_PASSWORD_MODE = "disabled"; }' >/dev/null
echo "ok 7.$n - accepts AUTH_PASSWORD_MODE=disabled when an OAuth pair is set"

# 8 — the edge forwards exactly the routes the code serves. The api's come from
# services/api/src/routes.ts, actors' from better-auth's AUTH_BASE_PATH, so a
# route added in code without its VIRTUAL_PATH (the empty production map of
# phase 5A) fails here. Then each way the parity can break is fed in, and the
# checker must refuse it.
EDGE_ROUTES="$ROOT/scripts/deploy/check-edge-routes.mjs"
render_prod "$GOOD" | node "$EDGE_ROUTES" >/dev/null
echo "ok 8.1 - the production edge forwards exactly the api's routes and actors' auth prefix"
# shellcheck disable=SC2016  # JS, for node — not the shell
parity_breaks=(
  'leaves the places tiles off the api edge (phase 5A)|(p) => { p.services.api.environment.VIRTUAL_PATH = "~ ^/(graphql|healthz)$$"; }'
  'forwards an api path no route serves|(p) => { p.services.api.environment.VIRTUAL_PATH = "~ ^/(graphql|healthz|metrics|tiles/places/[0-9]+/[0-9]+/[0-9]+[.]mvt)$$"; }'
  'widens the api tiles path|(p) => { p.services.api.environment.VIRTUAL_PATH = "~ ^/(graphql|healthz|tiles/.*)$$"; }'
  'serves the api at /|(p) => { p.services.api.environment.VIRTUAL_PATH = "/"; }'
  'moves the actors prefix off the auth mount|(p) => { p.services.actors.environment.VIRTUAL_PATH = "^~ /auth/"; }'
  'widens actors to /api/|(p) => { p.services.actors.environment.VIRTUAL_PATH = "^~ /api/"; }'
  'drops actors VIRTUAL_PATH|(p) => { delete p.services.actors.environment.VIRTUAL_PATH; }'
)
n=1
for entry in "${parity_breaks[@]}"; do
  what="${entry%%|*}"
  js="${entry#*|}"
  n=$((n + 1))
  set +e
  # shellcheck disable=SC2016  # JS, for node — not the shell
  out="$(render_prod "$GOOD" | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const p = JSON.parse(s);
        ('"$js"')(p);
        process.stdout.write(JSON.stringify(p));
      });' | node "$EDGE_ROUTES" 2>&1)"
  rc=$?
  set -e
  if [ "$rc" -ne 1 ] || ! grep -q '::error::edge-routes:' <<<"$out"; then
    echo "not ok 8.$n - check-edge-routes accepted a render that $what (rc=$rc)" >&2
    echo "$out" >&2
    exit 1
  fi
  echo "ok 8.$n - check-edge-routes refuses a render that $what"
done

# 9 — what runs: the compiled binary, from /app, in both apps.
# shellcheck disable=SC2016  # JS, for node — not the shell
shape="$(render_prod "$GOOD" | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    const p = JSON.parse(s).services;
    for (const svc of ["api", "actors"])
      console.log(`${svc} ${p[svc].working_dir} ${JSON.stringify(p[svc].command)} ${p[svc].entrypoint ?? "-"}`);
  });')"
if [ "$shape" != $'api /app ["/app/server"] -\nactors /app ["/app/server"] -' ]; then
  echo "not ok 9.1 - prod render does not run /app/server from /app for both apps:" >&2
  echo "$shape" >&2
  exit 1
fi
echo "ok 9.1 - prod render runs /app/server from /app for api and actors"
# shellcheck disable=SC2016  # JS, for node — not the shell
run_breaks=()
for svc in api actors; do
  run_breaks+=(
    "puts $svc back on bun src/index.ts|(p) => { p.services.$svc.command = [\"bun\", \"src/index.ts\"]; }"
    "puts $svc on node src/index.ts|(p) => { p.services.$svc.command = [\"node\", \"src/index.ts\"]; }"
    "drops $svc's command|(p) => { delete p.services.$svc.command; }"
    "runs $svc from the dev working_dir|(p) => { p.services.$svc.working_dir = \"/workspace/services/$svc\"; }"
    "drops $svc's working_dir|(p) => { delete p.services.$svc.working_dir; }"
    "wraps $svc's binary in an entrypoint|(p) => { p.services.$svc.entrypoint = [\"sh\", \"-c\"]; }"
  )
done
n=1
for entry in "${run_breaks[@]}"; do
  what="${entry%%|*}"
  js="${entry#*|}"
  n=$((n + 1))
  set +e
  out="$(guard_mutated "$js" 2>&1)"
  rc=$?
  set -e
  if [ "$rc" -ne 1 ] || ! grep -q '::error::run:' <<<"$out"; then
    echo "not ok 9.$n - check-prod-config accepted a render that $what (rc=$rc)" >&2
    echo "$out" >&2
    exit 1
  fi
  echo "ok 9.$n - refuses a render that $what"
done
# The overlay with its api `command:` line deleted, rendered for real: the base
# file's development command comes back, and the guard must refuse it.
NOCMD="$WORK/prod-no-api-command.yml"
awk '/^  api:$/ { inapi = 1 } /^  [a-z-]+:$/ && !/^  api:$/ { inapi = 0 }
     !(inapi && /^    command: \["\/app\/server"\]$/)' "$PROD" >"$NOCMD"
if cmp -s "$PROD" "$NOCMD"; then
  echo "not ok 9 - could not delete the api command line from the overlay" >&2
  exit 1
fi
set +e
out="$({ printf '{"dev":'; render_dev; printf ',"prod":'; clean docker compose -f "$BASE" -f "$NOCMD" --env-file "$GOOD" config --format json; printf '}'; } | node "$CHECK" 2>&1)"
rc=$?
set -e
if [ "$rc" -ne 1 ] || ! grep -q '::error::run: api.command' <<<"$out"; then
  echo "not ok 9.$((n + 1)) - an overlay without the api command line passed the guard (rc=$rc)" >&2
  echo "$out" >&2
  exit 1
fi
echo "ok 9.$((n + 1)) - an overlay that drops the api command (the base's dev command returns) is refused"

# 10 — the database's durability. The local lanes turn these three off
# (POSTGRES_DURABILITY in the base file); production must refuse each of them.
n=0
for entry in \
  'sets fsync=off|(p) => { p.services.postgres.command.push("-c", "fsync=off"); }' \
  'sets --full-page-writes=off|(p) => { p.services.postgres.command.push("--full-page-writes=off"); }' \
  'sets synchronous_commit=local|(p) => { p.services.postgres.command.push("-csynchronous_commit=local"); }' \
  'has no postgres command to check|(p) => { delete p.services.postgres.command; }'; do
  n=$((n + 1))
  set +e
  out="$(guard_mutated "${entry#*|}" 2>&1)"
  rc=$?
  set -e
  if [ "$rc" -ne 1 ] || ! grep -q '::error::durability:' <<<"$out"; then
    echo "not ok 10.$n - check-prod-config accepted a render that ${entry%%|*} (rc=$rc)" >&2
    echo "$out" >&2
    exit 1
  fi
  echo "ok 10.$n - refuses a render that ${entry%%|*}"
done
# And an operator's shell cannot switch them off: the overlay's list wins.
if env POSTGRES_DURABILITY=off docker compose -f "$BASE" -f "$PROD" --env-file "$GOOD" config --format json \
  | grep -qE '(fsync|synchronous_commit|full_page_writes)=off'; then
  echo "not ok 10.$((n + 1)) - POSTGRES_DURABILITY=off reaches the production render" >&2
  exit 1
fi
echo "ok 10.$((n + 1)) - POSTGRES_DURABILITY=off does not reach the production render"

# 6 — the vhost snippets are valid nginx, in a digest-pinned nginx-proxy build.
# Keep it in step with the image the host's edge stack runs; override with
# NGINX_PROXY_IMAGE to test against another.
NGINX_PROXY_IMAGE="${NGINX_PROXY_IMAGE:-nginxproxy/nginx-proxy@sha256:f10a13026f180df97f34a1b313881a1fe838ca2b6a728a3738a36bf8e5b02d89}"
for snippet in "$ROOT"/infra/nginx-proxy/vhost.d/*.conf; do
  name="$(basename "$snippet")"
  # shellcheck disable=SC2016  # the wrapper is expanded by the container's sh
  if ! docker run --rm --network none -v "$snippet:/snippet.conf:ro" --entrypoint sh "$NGINX_PROXY_IMAGE" -c '
      printf "%s\n" "events {}" "http {" "  server {" "    listen 127.0.0.1:65535;" \
        "    server_name selftest.invalid;" "    include /snippet.conf;" \
        "    location / { return 404; }" "  }" "}" >/tmp/t.conf
      nginx -q -t -c /tmp/t.conf' >"$WORK/nginx-$name.log" 2>&1; then
    echo "not ok 6 - infra/nginx-proxy/vhost.d/$name fails nginx -t" >&2
    cat "$WORK/nginx-$name.log" >&2
    exit 1
  fi
  if ! head -n1 "$snippet" | grep -q '^# managed-by: cellar-assistant '; then
    echo "not ok 6 - infra/nginx-proxy/vhost.d/$name lacks the ownership marker edge.sh checks" >&2
    exit 1
  fi
  echo "ok 6 - infra/nginx-proxy/vhost.d/$name passes nginx -t in the pinned nginx-proxy image"
done
