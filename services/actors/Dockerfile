# Production image for services/actors — the Dapr actor host + better-auth. The
# only process in the stack with a Postgres connection (target-stack.md §1).
#
# BUILD CONTEXT MUST BE THE REPO ROOT, not services/actors/:
#     docker build -f services/actors/Dockerfile -t <tag> .
# The `workspace:*` protocol needs the root package.json (the workspace globs
# live there) and this app's workspace dependency closure
# (@cellar-assistant/contracts, @cellar-assistant/db, @cellar-assistant/policy)
# present at install time, mirroring stack-ci.yaml's
# `bun install --frozen-lockfile --filter "./services/actors..."`.
#
# ## What runs: one compiled binary, not source (bun15, L4/L13; FR-6)
#
# Production runs `bun compile` output (AOT, the default). The `build` stage
# installs and compiles; the `runtime` stage holds only what the binary needs:
#
#   /app/server       services/actors/src/main.ts, the dispatcher:
#     /app/server                    the actor host (src/index.ts; the CMD)
#     /app/server migrate [--status] db:migrate (packages/db/src/migrate/cli.ts),
#                       same args and exit codes (0 up to date, 3 `--status`
#                       found pending, 1 refused or failed, 2 usage);
#                       pull-deploy.sh's MIGRATE_CMD
#     /app/server operator …         the runbook's operator (scripts/operator.ts)
#     /app/server rotate-jwks …      JWKS rotation (src/auth/rotate-jwks.ts)
#   /app/migrations   packages/db/migrations, read by `migrate` AND by the
#                     host's boot preflight through MIGRATIONS_DIR, so the
#                     preflight compares exactly what migrate applied
#   /app/sharp        sharp's native addon and libvips, as files (below)
#
# ONE binary, not one per tool: every `bun compile` output embeds the whole Bun
# runtime, so four binaries (server 121 MB, rotate-jwks 81, operator 78,
# migrate 73) made this image 958 MB against 770 MB before bun15 (F-12). The
# dispatcher imports only the module its first argument names, so a tool runs
# none of the host's boot and the host runs no tool (runtime.test.ts proves it
# on a real compile).
#
# There is no `bun`, no service source and no node_modules in the runtime
# stage, so there is no `node src/index.ts` rollback inside this image any
# more: a rollback is the previous image (pull-deploy.sh keeps it). The base
# stays node:26-bookworm-slim on purpose (L4): the deploy guard
# (`do_guard`, check-prod-config.mjs) and the prod healthchecks and
# `do_actor_turn` run `node -e` in this image.
#
# The Dapr sidecar contract (infra/dapr/components, infra/dapr/config.yaml) is
# unaffected by how the app is packaged: daprd talks to this container over
# HTTP on APP_PORT, exactly as it does to the bind-mounted dev container in
# infra/docker-compose.yml, which still runs `bun src/index.ts` (L5).
#
# AOT compiles natively for the architecture the image is built on (L6): CI
# builds amd64, a Mac builds arm64, Loki builds its own. Nothing cross-compiles.

# Both stages: bookworm, pinned by index digest (L21). Same digest as
# services/api/Dockerfile; bump them together.
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build
WORKDIR /workspace

# Bun pinned by copying the single static binary out of the official image;
# keep it equal to the root package.json's `packageManager`. Build stage only.
COPY --from=oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 /usr/local/bin/bun /usr/local/bin/bun

# bunfig.toml carries the supply-chain settings; the root package.json carries
# the workspace globs, the catalog and `trustedDependencies`.
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./

# EVERY workspace member's manifest: one root lockfile means
# `--frozen-lockfile` validates against all members, so a missing package.json
# reads as drift.
COPY services/actors/package.json ./services/actors/
COPY services/api/package.json ./services/api/
COPY services/client/package.json ./services/client/
COPY packages/analysis/package.json ./packages/analysis/
COPY packages/board-harness/package.json ./packages/board-harness/
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/db/package.json ./packages/db/
COPY packages/policy/package.json ./packages/policy/
COPY packages/schema/package.json ./packages/schema/
COPY packages/e2e/package.json ./packages/e2e/

# Not `--production`: AOT type-checks what it compiles (`bun compile` reports
# "check N lines"), and without the devDependencies' `@types/*` the checker
# sees `pg` and friends as `{}` and refuses the build. devDependencies cost
# nothing at run time: the binary contains only what its entry point imports.
#
# `--omit=peer` keeps Next.js and friends out: better-auth lists next, react,
# vitest and drizzle-kit as OPTIONAL peers, and the isolated linker links an
# optional peer whenever the lockfile holds one. Measured safe 2026-09-28 (no
# required peer edge points at an omitted package); the compiled binary
# below bundles from this same tree, so anything omitted that were needed would
# fail the compile or the boot, not pass silently.
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --omit=peer --filter "./services/actors..."

COPY packages/contracts ./packages/contracts
COPY packages/db ./packages/db
COPY packages/policy ./packages/policy
COPY services/actors ./services/actors

# One `bun compile`, of the dispatcher. `time -v` is not in bookworm-slim, so
# the AOT build time is the compiler's own report, printed in the build log,
# and the peak memory of the whole step is the cgroup's `memory.peak` (printed
# last; `cat` fails soft where the file does not exist).
RUN mkdir -p /out \
 && bun compile services/actors/src/main.ts --outfile /out/server \
 && cp -r packages/db/migrations /out/migrations \
 && echo "compile step memory.peak: $(cat /sys/fs/cgroup/memory.peak 2>/dev/null || echo n/a)"

# sharp's native addon is embedded in /out/server (a constant require of
# `@img/sharp-linux-<arch>/sharp.node`), but at run time it is written out to a
# temporary directory and dlopen'd from there, so its RUNPATH
# (`$ORIGIN/../../sharp-libvips-linux-<arch>/lib`) no longer reaches libvips.
# Ship libvips as files and point LD_LIBRARY_PATH at them (L19: a file copy,
# not a patch; MC-image's one allowed node_modules exception).
RUN set -e; mkdir -p /out/sharp/lib; \
    for d in node_modules/.bun/@img+sharp-libvips-linux-*/node_modules/@img/sharp-libvips-linux-*/lib; do \
      cp -a "$d"/. /out/sharp/lib/; \
    done; \
    test -n "$(ls /out/sharp/lib)"

# ---- runtime ----------------------------------------------------------------
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS runtime
WORKDIR /app
COPY --from=build /out/ /app/

ENV NODE_ENV=production
ENV MIGRATIONS_DIR=/app/migrations
ENV LD_LIBRARY_PATH=/app/sharp/lib
# All other env (DATABASE_URL, AUTH_DATABASE_URL, MINIO_*, AI_*, OTEL_*,
# BETTER_AUTH_*, DAPR_HOST, DAPR_HTTP_PORT, ...) comes from
# infra/docker-compose.prod.yml / infra/.env.prod, deliberately not baked in.
# A compiled binary loads no `.env` (MC-env).
ENV APP_PORT=3002
ENV APP_HOST=0.0.0.0
EXPOSE 3002
USER node
CMD ["/app/server"]
