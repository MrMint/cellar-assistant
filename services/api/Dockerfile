# Production image for services/api — graphql-yoga + Pothos. Holds no database
# credentials (services/api/src/config.ts asserts this on boot).
#
# BUILD CONTEXT MUST BE THE REPO ROOT, not services/api/:
#     docker build -f services/api/Dockerfile -t <tag> .
# The `workspace:*` protocol needs the root package.json — which is where the
# workspace globs live now that bun is the package manager — and the workspace
# member(s) services/api depends on (@cellar-assistant/contracts) present at
# install time, same as stack-ci.yaml's
# `bun install --frozen-lockfile --filter "./services/api..."` — which also
# runs from the repo root.
#
# ## Production runs a compiled binary (bun15, L4)
#
# The `build` stage runs `bun compile ./src/index.ts` — ahead-of-time, to
# machine code (L6: AOT, the default; never `--no-aot`) — and the `runtime`
# stage holds that one file at `/app/server` and nothing else of ours: no
# `bun`, no TypeScript source, no `node_modules` (the model contract's
# MC-image). AOT compiles natively wherever the image is built — linux/arm64 on
# a Mac, linux/amd64 on CI and Loki — so nothing cross-compiles.
#
# The dev lane does not change (L5): infra/docker-compose.yml still mounts the
# tree and runs `bun src/index.ts`. There is no `node src/index.ts` lane any
# more; the A/B against the JIT is the bun15 measurement, not a runtime switch.
#
# ## Why the runtime base is still node:26-bookworm-slim
#
# `node` stays for tooling only: the production healthcheck is `node -e
# fetch(…)` (infra/docker-compose.prod.yml) — neither curl nor wget is in this
# base. The build stage is bookworm too, so the binary links against the same
# glibc it runs on; never an oven/bun (trixie) base. Both are pinned by digest
# (L21); the bun binary is copied out of the digest-pinned official image.
#
# The release version (`api.version` on `api.boot`) is a static JSON import of
# the root package.json in src/events.ts (MC-version), so the bundler embeds it
# and the runtime stage needs no package.json.

FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS base
WORKDIR /workspace
# Corepack cannot pin bun, so the version is pinned by copying the single
# static binary out of the official image; keep it equal to the root
# package.json's `packageManager`. Only the build stages inherit it: `runtime`
# starts again from the node base, so it carries no bun.
COPY --from=oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 /usr/local/bin/bun /usr/local/bin/bun

# ---- deps: install with the workspace visible, production deps only -------
FROM base AS deps

# bunfig.toml carries the supply-chain settings; the root package.json carries
# the workspace globs, the catalog and `trustedDependencies` (bun reads the
# globs from there and nowhere else).
COPY package.json bun.lock bunfig.toml ./

# EVERY workspace member's manifest, not just this app's closure. There is one
# lockfile at the root — bun has no other shape — and `--frozen-lockfile`
# compares it against every member it can see; a member whose package.json is
# absent reads as lockfile drift and fails the install, even though nothing
# here depends on it.
# .dockerignore excludes services/client, packages/e2e and packages/analysis but
# re-includes their package.json with `!` for exactly this reason.
# services/api/src/dockerfile-workspaces.test.ts derives the list from the root
# `workspaces` globs and fails when a member is missing here.
COPY services/api/package.json ./services/api/
COPY services/actors/package.json ./services/actors/
COPY services/client/package.json ./services/client/
COPY packages/analysis/package.json ./packages/analysis/
COPY packages/board-harness/package.json ./packages/board-harness/
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/db/package.json ./packages/db/
COPY packages/policy/package.json ./packages/policy/
COPY packages/schema/package.json ./packages/schema/
COPY packages/e2e/package.json ./packages/e2e/

# `--filter "./services/api..."` installs only this app's own dependency
# closure plus its workspace-linked packages. `--production` keeps dev
# dependencies out of what the compiler can see, so nothing test-only can be
# bundled into the binary by accident.
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production --filter "./services/api..."

# ---- build: compile the entry point to one executable ----------------------
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/contracts ./packages/contracts
COPY services/api ./services/api
WORKDIR /workspace/services/api
# `bun compile` is `bun build --compile --aot`. It resolves every import at
# build time, so a module missing from this stage fails here, not at boot. A
# binary built with --aot loads no .env and no bunfig.toml at run time.
RUN bun compile ./src/index.ts --outfile /out/server

# ---- runtime ----------------------------------------------------------------
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/server /app/server
ENV APP_PORT=3001
ENV APP_HOST=0.0.0.0
EXPOSE 3001
USER node
# infra/docker-compose.prod.yml sets the same working_dir and command
# explicitly (L14), and scripts/deploy/check-prod-config.mjs refuses any other.
CMD ["/app/server"]
