#!/usr/bin/env bash
# Start the actor host on a chosen runtime, drive representative traffic at it,
# and leave the evidence on disk.
#
#   services/actors/scripts/soak/run-soak.sh bun       --seconds 1800
#   services/actors/scripts/soak/run-soak.sh compiled  --seconds 1800
#   services/actors/scripts/soak/run-soak.sh bun       --seconds 86400 --detach
#   services/actors/scripts/soak/run-soak.sh ab        --seconds 1800  # bun, then compiled
#
# `bun` is the TypeScript source under `bun src/index.ts` (the dev lanes);
# `compiled` is `bun compile src/index.ts`, what production runs (bun15, L4),
# built into `.stack/<slug>/soak/bin/` first. The Node arm is gone with
# `start:node`: production has no Node path to measure.
#
# Run both arms with `NODE_ENV=production` in the environment if you are
# comparing them (bun15, L18): `bun compile` inlines NODE_ENV as "production"
# into bundled dependencies whatever the run-time value, so a dev-mode JIT arm
# against a compiled arm measures two different programs.
#
# The host-run lane (`bun run dev:up`, docs/architecture/local-dev-stacks.md)
# starts both apps under `dapr run -f .stack/<slug>/dapr.yaml`. This script does
# the same thing with a **variant** run file: the actors app's `command:` is
# rewritten to the runtime under test plus `scripts/soak/instrument.mjs`, and
# `SOAK_*` is added to its `env:`. Everything else — placement, scheduler,
# components, the API app, the environment `stack.sh` exports — is untouched, so
# the only difference between the two arms of an A/B is the interpreter.
#
# ## Why it goes through `stack.sh run-file`
#
# A bare `dapr run -f` inherits none of what `dev:up` sets up; the isolation
# proof learned that the hard way (its stack B died on boot with
# `BETTER_AUTH_SECRET is required`, which made the crossed phase look like
# isolation). `stack.sh run-file` is the supported entry point for a variant run
# file and exports the same environment `up` does.
#
# ## Why the variant run file is written into `.stack/<slug>/`
#
# The generated run file carries `DATABASE_URL`. It is gitignored, per-worktree,
# and written 0600 — so its variants live beside it and are never printed.
#
# macOS ships bash 3.2: no associative arrays, no `${var,,}`.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$HERE/../.." && pwd)"
REPO_ROOT="$(cd "$APP_DIR/../.." && pwd)"
STACK_SH="$REPO_ROOT/scripts/stack/stack.sh"

die() { echo "ERROR $*" >&2; exit 1; }
say() { printf '\n==> %s\n' "$*"; }

ARM_OUT=""
RUNTIME=""
SECONDS_ARG=1800
DETACH=0
VERIFY=1
DRIVER_RUNTIME=""
PASSTHROUGH=""

[ $# -gt 0 ] || die "usage: run-soak.sh <bun|compiled|ab> [--seconds N] [--detach] [--no-verify] [driver flags...]"
case "$1" in
  bun|compiled|ab) RUNTIME="$1"; shift ;;
  *) die "first argument must be bun, compiled or ab (got '$1')" ;;
esac

while [ $# -gt 0 ]; do
  case "$1" in
    --seconds) shift; SECONDS_ARG="$1" ;;
    --detach|-d) DETACH=1 ;;
    --no-verify) VERIFY=0 ;;
    --driver-runtime) shift; DRIVER_RUNTIME="$1" ;;
    *) PASSTHROUGH="$PASSTHROUGH $1" ;;
  esac
  shift
done

# ---------------------------------------------------------------------------
# This stack's identity and ports. `stack.sh env` prints `export` lines and
# deliberately omits DATABASE_URL (services/api refuses to start if it can see
# one); the driver does not need it — it reaches Postgres through
# `docker exec … psql`.
# ---------------------------------------------------------------------------
[ -x "$STACK_SH" ] || die "no $STACK_SH"
eval "$("$STACK_SH" env)"
: "${CELLAR_STACK_SLUG:?stack.sh env did not export CELLAR_STACK_SLUG}"
STACK_DIR="$REPO_ROOT/.stack/$CELLAR_STACK_SLUG"
RUN_FILE="$STACK_DIR/dapr.yaml"
[ -f "$RUN_FILE" ] || die "no $RUN_FILE — run \`bun run dev:up --detach\` first"

COMPILED_BIN="$STACK_DIR/soak/bin/server"

# ---------------------------------------------------------------------------
# write_variant <runtime> <out-file> <sample-file>
#
# Rewrites the FIRST app block's `command:` (the actors app — the run template
# puts it first, and the substitution asserts it found exactly one actors block)
# and adds the env it needs: SOAK_* for the instrument (bun arm), and for the
# compiled arm MIGRATIONS_DIR, because the binary's import.meta.url is inside
# the executable and cannot reach packages/db/migrations on its own.
# ---------------------------------------------------------------------------
write_variant() {
  local runtime="$1" out="$2" samples="$3"
  ( umask 077
    RUNTIME="$runtime" SAMPLES="$samples" BIN="$COMPILED_BIN" \
      MIGRATIONS="$REPO_ROOT/packages/db/migrations" \
      python3 - "$RUN_FILE" "$out" <<'PY'
import os, sys

src, dst = sys.argv[1], sys.argv[2]
runtime = os.environ["RUNTIME"]
samples = os.environ["SAMPLES"]

if runtime == "bun":
    command = '["bun", "--preload", "./scripts/soak/instrument.mjs", "src/index.ts"]'
    extra = {"SOAK_SAMPLE_PATH": samples, "SOAK_SAMPLE_INTERVAL_MS": "5000"}
else:
    # A compiled binary takes no --preload (an AOT build loads no code from
    # disk), so the instrument cannot ride along; the driver reads RSS off the
    # process with `ps` instead (soak.ts, `--host-pid` with no host samples).
    command = '["%s"]' % os.environ["BIN"]
    extra = {"MIGRATIONS_DIR": os.environ["MIGRATIONS"]}

lines = open(src).read().split("\n")
out, replaced, in_actors, injected = [], 0, False, False
for line in lines:
    stripped = line.strip()
    if stripped.startswith("- appID:"):
        in_actors = "actors-" in stripped
    if in_actors and stripped.startswith("command:"):
        indent = line[: len(line) - len(line.lstrip())]
        out.append(f"{indent}command: {command}")
        replaced += 1
        continue
    if in_actors and not injected and stripped == "env:":
        out.append(line)
        indent = line[: len(line) - len(line.lstrip())] + "  "
        for key, value in extra.items():
            out.append(f'{indent}{key}: "{value}"')
        injected = True
        continue
    out.append(line)

if replaced != 1:
    sys.exit(f"expected exactly one actors `command:` line, rewrote {replaced}")
if not injected:
    sys.exit("could not find the actors app's `env:` block")

open(dst, "w").write("\n".join(out))
PY
  ) || die "could not write the $runtime variant run file"
}

# ---------------------------------------------------------------------------
# Stop whatever is serving this stack, WITHOUT touching the compose project.
#
# `stack.sh down` takes the infra down too, which would mean a fresh Postgres
# and a fresh scheduler between the two arms of an A/B — i.e. not an A/B. This
# is `stop_run_for_stack` from stack.sh, replicated rather than exported: two
# `dapr run -f` sets for one stack fight over the same ports and the survivor
# answers `did not find address for actor '<Type>/<id>'`.
# ---------------------------------------------------------------------------
stop_apps() {
  local f
  for f in "$STACK_DIR"/dapr*.yaml; do
    [ -f "$f" ] || continue
    dapr stop -f "$f" >/dev/null 2>&1 || true
  done
  for f in "$STACK_DIR"/*.pid "$STACK_DIR"/soak/*/dapr-run.pid; do
    [ -f "$f" ] || continue
    kill "$(cat "$f")" 2>/dev/null || true
    rm -f "$f"
  done
  # `dapr stop` is not synchronous about the app's own children, and a
  # machine-wide `pgrep` would match another worktree's stack, so this waits on
  # the clock rather than on a process match it cannot scope.
  sleep 3
}

# ---------------------------------------------------------------------------
# one_arm <runtime>
# ---------------------------------------------------------------------------
one_arm() {
  local runtime="$1"
  local stamp out variant samples log pid
  stamp="$(date +%Y%m%d-%H%M%S)"
  out="$STACK_DIR/soak/$runtime-$stamp"
  mkdir -p "$out"
  variant="$STACK_DIR/dapr.soak-$runtime.yaml"
  samples="$out/host-samples.jsonl"
  log="$out/dapr-run.log"
  pid="$out/dapr-run.pid"

  say "arm: $runtime — out $out"
  if [ "$runtime" = compiled ]; then
    mkdir -p "$(dirname "$COMPILED_BIN")"
    ( cd "$APP_DIR" && bun compile src/index.ts --outfile "$COMPILED_BIN" ) \
      || die "bun compile failed"
  fi
  write_variant "$runtime" "$variant" "$samples"

  stop_apps
  "$STACK_SH" run-file "$variant" --detach --log "$log" --pid "$pid" \
    || die "could not start the $runtime arm"

  say "waiting for the actor path"
  "$STACK_SH" wait || die "$runtime arm never became ready — see $log"

  # Which interpreter actually ended up running it — asserted, not assumed: the
  # whole experiment is void if the run file did not take.
  #
  # The pid comes from the instrument's own `boot` record, not from `pgrep`. A
  # machine-wide `pgrep -f src/index.ts` matches every other worktree's actor
  # host too — the command line is relative, so it carries no app directory to
  # filter on — and sampling the wrong process is exactly the kind of quiet
  # wrongness this exercise exists to avoid. The sample file is per-arm, so its
  # boot record can only be this arm's process.
  local host_pid host_samples="$samples"
  if [ "$runtime" = compiled ]; then
    # No instrument, so no boot record: the process holding this stack's app
    # port is the host, and its command line must be this arm's binary (an
    # absolute path under this worktree's .stack/, so it cannot be another
    # stack's process).
    host_pid="$(lsof -nP -t -iTCP:"$ACTORS_PORT" -sTCP:LISTEN 2>/dev/null | head -1)"
    [ -n "$host_pid" ] || die "nothing is listening on the actors port $ACTORS_PORT"
    [ "$(ps -o command= -p "$host_pid")" = "$COMPILED_BIN" ] \
      || die "the process on $ACTORS_PORT is not $COMPILED_BIN: $(ps -o command= -p "$host_pid")"
    printf 'runtime  compiled %s\npid      %s\n' "$COMPILED_BIN" "$host_pid" | tee "$out/host-command.txt"
    host_samples=""
  else
    host_pid="$(SAMPLES="$samples" RUNTIME="$runtime" python3 "$HERE/boot-record.py" \
      | tee "$out/host-command.txt" | tail -1)" \
      || die "could not confirm the runtime from $samples"
  fi
  [ -n "$host_pid" ] || die "cannot find the actor host process"

  if [ "$VERIFY" -eq 1 ]; then
    say "functional acceptance ($runtime)"
    "$APP_DIR/scripts/runtime-acceptance.sh" | tee "$out/acceptance.txt" \
      || die "acceptance failed on $runtime — see $out/acceptance.txt"
  fi

  say "soak ($runtime, ${SECONDS_ARG}s)"
  local driver="${DRIVER_RUNTIME:-$runtime}"
  # shellcheck disable=SC2086
  ARM_OUT="$out"
  ( cd "$APP_DIR" && "$driver" scripts/soak/soak.ts \
      --seconds "$SECONDS_ARG" \
      --out "$out" \
      --label "$runtime" \
      --dapr-port "$ACTORS_DAPR_HTTP_PORT" \
      --actors-port "$ACTORS_PORT" \
      --pg-container "$COMPOSE_PROJECT_NAME-postgres-1" \
      --host-samples "$host_samples" \
      --host-pid "$host_pid" \
      $PASSTHROUGH ) 2>&1 | tee "$out/driver.log"
}

main() {
  if [ "$DETACH" -eq 1 ]; then
    # Unattended: re-exec detached so a 24 h run outlives the shell.
    local log="$STACK_DIR/soak/detached-$RUNTIME-$(date +%Y%m%d-%H%M%S).log"
    mkdir -p "$(dirname "$log")"
    say "detaching; log: $log"
    # shellcheck disable=SC2086
    nohup "$0" "$RUNTIME" --seconds "$SECONDS_ARG" \
      $([ "$VERIFY" -eq 0 ] && echo --no-verify) $PASSTHROUGH \
      > "$log" 2>&1 &
    echo "pid $!"
    return 0
  fi

  case "$RUNTIME" in
    ab)
      say "A/B: bun (source) first, then compiled, same stack, same traffic"
      one_arm bun;      bun_out="$ARM_OUT"
      one_arm compiled; compiled_out="$ARM_OUT"
      say "comparison"
      python3 "$HERE/compare.py" "$bun_out/summary.json" "$compiled_out/summary.json"
      ;;
    *)
      one_arm "$RUNTIME"
      ;;
  esac
}

main
