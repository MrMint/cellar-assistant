#!/usr/bin/env bash
# Is a built services/api or services/actors image the compiled image the
# model contract describes (MC-image), and does what it ships actually run?
#
#   scripts/ci/image-smoke.sh api    <image>
#   scripts/ci/image-smoke.sh actors <image>
#
# Run by stack-ci's `images` job on every PR (against images built exactly as
# deploy-loki.yaml builds them), by deploy-loki.yaml's own build job on `main`,
# and on Loki by scripts/deploy/pull-deploy.sh on the images it builds, before
# it migrates anything — so an image that cannot start is never deployed.
#
# Both images run `bun compile` binaries (bun15, L4). A compiled binary has
# already resolved every import at build time, so the old "does the image hold
# every module the entry point imports" question moved into the build. What is
# left to prove is the image's shape, and that each binary runs on this base:
#
#   1. The image config: CMD ["/app/server"], WORKDIR /app, USER node,
#      NODE_ENV=production.
#   2. The runtime stage carries no `bun`, no /workspace (no service source),
#      and no node_modules (actors carries sharp's files as plain files under
#      /app/sharp; /app/node_modules/@img is tolerated). The node base's own npm/corepack, in
#      /usr/local/lib/node_modules, are the base's and are not counted.
#   3. `/app/server`, run with no network and no configuration, exits non-zero
#      at the app's own config check — the stack names a `config.ts` frame — and
#      not with a missing module, a missing shared library or a missing file.
#      A server that keeps running unconfigured fails too: this check would
#      then no longer prove anything.
#   4. actors only (L15, FR-6): /app holds exactly `server`, `migrations/` and
#      `sharp/` (ONE binary: each `bun compile` output embeds the whole
#      runtime, F-12); /app/migrations is non-empty; `/app/server migrate
#      --status` against an unreachable database fails with a CONNECTION
#      error, not a missing directory; `/app/server operator --help` and
#      `/app/server rotate-jwks --help` print their own usage in the subcommand
#      form (exit 0, or their usage error), not the host's config check;
#      `/app/server migrate` with no url is a usage error (exit 2); sharp's
#      libvips is at /app/sharp/lib; and the image has no Next.js or React in
#      it.
#
# Every check runs inside the image, as its own USER and WORKDIR, with
# `--network none`.
set -euo pipefail

app="${1:?usage: image-smoke.sh <api|actors> <image>}"
image="${2:?usage: image-smoke.sh <api|actors> <image>}"
case "$app" in api | actors) ;; *) echo "image-smoke: unknown app $app" >&2; exit 2 ;; esac

fail() {
  echo "::error::$app image: $1" >&2
  exit 1
}

# Signatures of a binary that cannot find something it needs at run time.
MISSING='Cannot find (module|package)|Could not resolve|ERR_MODULE_NOT_FOUND|ERR_DLOPEN_FAILED|cannot open shared object|ENOENT|no such file or directory'

# Runs a shell snippet in the image. Never fails the script by itself; callers
# read the output and the status.
in_image() {
  docker run --rm --network none --entrypoint sh "$image" -c "$1" 2>&1
}

# Runs one of the image's binaries with arguments, no entrypoint shell, with a
# deadline. Prints the output, then `EXIT <status>` as the last line.
run_binary() {
  local status=0 out name="image-smoke-$app-$$-$RANDOM"
  out="$(timeout 60 docker run --rm --name "$name" --network none --entrypoint "$1" "$image" "${@:2}" 2>&1)" || status=$?
  # `timeout` stops the docker client, not the container.
  [ "$status" != 124 ] || docker rm -f "$name" >/dev/null 2>&1 || true
  printf '%s\nEXIT %s\n' "$out" "$status"
}

echo "== $app: image config ($image)"
config="$(docker image inspect --format '{{json .Config.Cmd}} {{.Config.WorkingDir}} {{.Config.User}} {{range .Config.Env}}{{println .}}{{end}}' "$image")"
grep -qF '["/app/server"] /app node' <<<"$config" ||
  fail "expected CMD [\"/app/server\"], WORKDIR /app and USER node; got: $(head -1 <<<"$config")"
grep -qx 'NODE_ENV=production' <<<"$config" || fail "NODE_ENV is not production in the image config"
echo "   CMD /app/server, WORKDIR /app, USER node, NODE_ENV=production"

echo "== $app: runtime stage carries the binary and nothing else"
# shellcheck disable=SC2016  # expanded by the image's sh
shape="$(in_image '
  command -v bun >/dev/null 2>&1 && echo "BUN $(command -v bun)"
  [ -e /workspace ] && echo "WORKSPACE /workspace"
  [ -x /app/server ] || echo "NOSERVER"
  find / -xdev -type d -name node_modules -not -path "/usr/local/lib/node_modules*" -not -path "/proc/*" 2>/dev/null |
    while read -r d; do
      for e in "$d"/* "$d"/.[!.]*; do
        [ -e "$e" ] || continue
        case "$e" in /app/node_modules/@img) ;; *) echo "MODULES $e" ;; esac
      done
    done
  true')"
if [ -n "$shape" ]; then
  echo "$shape" >&2
  fail "the runtime stage must hold no bun, no /workspace and no node_modules beyond /app/node_modules/@img, and must hold an executable /app/server"
fi
echo "   no bun, no /workspace, no node_modules of ours"

echo "== $app: /app/server stops at its config check"
out="$(run_binary /app/server)"
status="$(tail -1 <<<"$out")"
echo "$out" | grep -vE '^\s+at ' | head -3 | sed 's/^/   /'
grep -qiE "$MISSING" <<<"$out" && fail "/app/server is missing something it needs at run time ($(grep -m1 -iE "$MISSING" <<<"$out"))"
case "$status" in
  "EXIT 0") fail "/app/server exited 0 with no configuration; it must refuse to start" ;;
  "EXIT 124") fail "/app/server kept running with no configuration; it must stop at its config check, or this check proves nothing" ;;
esac
grep -qE 'config\.ts' <<<"$out" ||
  fail "/app/server exited ($status) without a config.ts frame in its output; expected the production config check to be what stopped it"

if [ "$app" = actors ]; then
  echo "== actors: /app is one binary, its migrations and sharp"
  listing="$(in_image 'ls -A1 /app' | tr '\n' ' ')"
  [ "$listing" = "migrations server sharp " ] ||
    fail "/app must hold exactly migrations, server and sharp (one binary, tools as subcommands); got: $listing"
  echo "   $listing"

  echo "== actors: /app/migrations ships"
  count="$(in_image 'ls -1 /app/migrations 2>/dev/null | wc -l' | tr -d ' ')"
  [ "${count:-0}" -gt 0 ] || fail "/app/migrations is missing or empty"
  echo "   $count entries"

  echo "== actors: sharp's libvips ships"
  vips="$(in_image 'ls /app/sharp/lib/libvips-cpp.so.* 2>/dev/null | head -1')"
  [ -n "$vips" ] || fail "/app/sharp/lib/libvips-cpp.so.* is missing; sharp cannot load"
  echo "   $vips"

  # A subcommand that fell through to the host would stop at the host's
  # config check instead; that frame in a tool's output is a dispatch failure.
  echo "== actors: /app/server migrate with no url is a usage error"
  out="$(run_binary /app/server migrate)"
  [ "$(tail -1 <<<"$out")" = "EXIT 2" ] || fail "/app/server migrate with no url did not exit 2 (usage); got $(tail -1 <<<"$out")"
  grep -qF 'db:migrate: no database named' <<<"$out" || fail "/app/server migrate did not print migrate's own usage error"
  echo "   exit 2"

  echo "== actors: /app/server migrate --status fails on the connection, not the directory"
  out="$(run_binary /app/server migrate --status --url postgres://smoke:smoke@127.0.0.1:1/smoke)"
  echo "$out" | grep -vE '^\s+at ' | head -3 | sed 's/^/   /'
  grep -qiE 'ENOENT|no such file|migrations? (dir|directory)' <<<"$out" &&
    fail "/app/server migrate could not read its migrations directory"
  grep -qE 'config\.ts' <<<"$out" && fail "/app/server migrate booted the host instead of migrating"
  grep -qiE 'ECONNREFUSED|connect|connection' <<<"$out" ||
    fail "/app/server migrate --status against an unreachable database did not fail with a connection error"
  [ "$(tail -1 <<<"$out")" != "EXIT 0" ] || fail "/app/server migrate --status succeeded against an unreachable database"

  for tool in operator rotate-jwks; do
    echo "== actors: /app/server $tool --help runs"
    out="$(run_binary /app/server "$tool" --help)"
    echo "$out" | grep -vE '^\s+at ' | head -2 | sed 's/^/   /'
    grep -qiE "$MISSING" <<<"$out" && fail "/app/server $tool is missing something it needs at run time"
    grep -qE 'config\.ts' <<<"$out" && fail "/app/server $tool booted the host instead of running $tool"
    grep -qF "usage: /app/server $tool" <<<"$out" ||
      fail "/app/server $tool --help did not print its usage in the subcommand form"
    case "$(tail -1 <<<"$out")" in
      "EXIT 0" | "EXIT 2") ;;
      "EXIT 124") fail "/app/server $tool --help did not return" ;;
      *) fail "/app/server $tool --help exited $(tail -1 <<<"$out")" ;;
    esac
  done

  echo "== actors: no Next.js / React in the image"
  leaked="$(in_image 'find / -xdev \( -name "next" -o -name "react" -o -name "react-dom" \) -path "*node_modules*" -not -path "/usr/local/lib/node_modules*" 2>/dev/null; true')"
  if [ -n "$leaked" ]; then
    echo "$leaked" >&2
    fail "ships frontend packages (better-auth's optional peers)"
  fi
  echo "   none"
fi
echo "== $app image: ok"
