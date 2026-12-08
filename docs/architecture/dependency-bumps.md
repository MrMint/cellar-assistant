# Dependency bumps — every pin, how to move it, and what is held

A full bump moves every dependency this repo pins to its newest release that is at least a day old,
in one PR. This file lists every place a version is pinned, how to check and move each one, the
standing holds, and the checks that tell you a bump broke something. A person or a scheduled agent
can follow it from top to bottom.

Past sweeps, whose PR descriptions record what each one found: MrMint/cellar-assistant#640
(2026-10), #751 (2026-11), and the 2026-12-07 sweep. Read the newest one's **Held** list before you
start.

## The release-age floor

Take nothing published less than **24 hours** before the run. `bunfig.toml`'s
`minimumReleaseAge = 86400` enforces this for npm at resolution time. For everything else (images,
Actions, Node, Dapr) apply the same rule yourself. Hold a **major** published less than 48 hours
before the run, and say so in the PR. Renovate (`renovate.json`) uses 3 days. That is its own
setting and does not change this floor.

## Where versions live

| What | Pinned in | How to find the newest |
|---|---|---|
| npm, per package | every `package.json` (`git ls-files '*package.json'`) | registry `dist-tags.latest` and `time`. Skip a `latest` under 24 h old and take the newest stable version older than that. |
| npm, shared | root `package.json` → `workspaces.catalog` | same |
| transitive npm | `bun.lock` | regenerate it from scratch (below) |
| bun | `packageManager`; `BUN_VERSION` in app-ci, stack-ci, harness-ci; `COPY --from=oven/bun:<v>` in the three service Dockerfiles and `infra/docker-compose.yml` | `gh api repos/oven-sh/bun/releases` |
| Biome | root and `packages/board-harness` `devDependencies`; `BIOME_VERSION` in app-ci and stack-ci; `biome.json` `$schema` | npm. **CI fails if the workflow pins drift from `package.json`.** |
| Node | `.nvmrc`, `engines` in the root and client `package.json`, the bug-report template, AGENTS/README/CONTRIBUTING prose, `scripts/stack/stack.sh` comments | `https://nodejs.org/dist/index.json`, newest of the current LTS major. The images use the floating `node:26-bookworm-slim` tag and need no edit within a major. |
| Dapr runtime | `daprd`/`placement`/`scheduler` tags in `infra/docker-compose.yml`; `--runtime-version` in `scripts/stack/stack.sh`, AGENTS.md, `local-dev-stacks.md` | `gh api repos/dapr/dapr/releases` |
| `@dapr/dapr` SDK | `services/*/package.json` | npm. Keep its minor in step with the runtime. |
| otel-lgtm | both compose files, `infra/.env.prod.example`, `deploy-loki.md` §9, `local-dev-stacks.md`, `target-stack.md` | `gh api repos/grafana/docker-otel-lgtm/releases`. **Run `deploy-loki.md` §9.5 first** (below). |
| silo + mc (S3) | `infra/docker-compose.yml`, `infra/.env.prod.example`, `scripts/backup/minio-*.sh`, by tag **and digest** | `gh api repos/pgsty/minio/releases`. Get the digest with `docker buildx imagetools inspect`. Re-check the healthcheck, entrypoint, `MINIO_*` names and CORS on a throwaway container (#751 says how). |
| Postgres + PostGIS | `infra/postgres/Dockerfile` (`imresamu/postgis:18-3.6-bookworm`) | Docker Hub tags. A new PostGIS minor is fine. **A new Postgres major is a data migration, not a bump:** propose it as its own task. |
| GitHub Actions | `uses:` in `.github/workflows/*`. Most float on a major tag; `deploy-loki.yaml` pins SHAs with a `# vX.Y.Z` comment. | `gh api repos/<owner>/<action>/releases`. Move a SHA pin to the new tag's commit and update its comment. |
| Local MCP tooling | root `docker-compose.yaml` (qdrant, context7), `Dockerfile.serena` | GitHub releases. Dev-only, so nothing in CI checks it. Check the server command still exists (serena 2.x renamed `serena-mcp-server` to `serena start-mcp-server`). |
| Playwright | `packages/e2e`, `packages/board-harness` (and its README) | npm. **Compare `playwright-core/browsers.json` revisions** between the old and new versions. The browser cache is machine-wide (AGENTS.md, "Worktrees"). If the revision changed, the PR says every worktree needs a serialised `playwright install`. Never run that install concurrently. |

`renovate.json`'s custom managers cover the bun and Biome workflow pins and the compose `COPY`.
Renovate still opens its own PRs. A sweep PR supersedes them, so close those it covers and link
the sweep.

## Procedure

1. Work in a worktree cut from a fresh `origin/main`
   (`git -C "$(git rev-parse --git-common-dir)/.." worktree add .claude/worktrees/<name> origin/main`).
   Put the pinned Node on `PATH`:
   `export PATH="$HOME/.local/share/fnm/node-versions/v$(cat .nvmrc)/installation/bin:$PATH"`. If
   that version is not installed yet, run `fnm install <v>`.
2. **Survey.** Do not trust `bun outdated`. For every name in every `package.json` and the catalog,
   ask the registry for `dist-tags` and `time`, and print current against the newest stable
   version older than 24 h. For the other rows of the table, use the sources given there.
3. **Read the changelog for every major and every notable minor** before you take it. Adopt a small,
   safe, clearly useful new feature in the same PR. List a larger one as a follow-up.
4. Edit the pins. Then **regenerate the lockfile**: `rm bun.lock`, remove every `node_modules`
   (in zsh use `services/*/node_modules(N)`, or the glob aborts the command), then `bun install`.
   Then run `bun run check:builds` (never `bun pm untrusted`, which lies under the isolated linker).
5. If Biome moved, run `bunx biome migrate --write`, then `bun run check`. Warnings that the old
   version also reports are not from the bump. Check by running the old version once.
6. Verify (next section).
7. Commit with explicit paths (`git commit -- <paths>`) under a `fix(deps):` message, push, and open one PR titled
   `fix(deps): dependency sweep YYYY-MM-DD` (`fix`, not `chore`: the `releasable` check fails a PR that changes deployed files unless both its title and at least one of its commits carry a type release-please releases). The description has these sections: **What moved**
   (a table), **Adopted**, **Held** (each hold with its reason and the condition that would clear
   it), **Upgrade checks** (otel-lgtm, silo, Dapr, Playwright revisions), **Verification**
   (`git rev-parse --short HEAD` plus the load average), **Not run locally**, and **After merge**
   (what every worktree must install).

## Verification

- `(cd services/client && bun run typegen)`, then `bun run typecheck -- --force --continue`.
- `bun run test -- --force --continue`. Read every red file. **At a load average much above the
  core count, 5 s test timeouts and "No built test database" hook failures are load, not the bump**
  (AGENTS.md, "Three ways a suite result lies here"). Rerun those files alone with
  `--testTimeout=60000 --hookTimeout=180000` once the machine is quieter. If they are still red,
  run the same files on `origin/main` and compare. CI runs these suites on a clean runner, so CI is
  the tiebreak. Do not merge on a local red you have not explained.
- When a Dockerfile or base image moves, build the three service images.
- Never `bun run dev`/`build` on the host. stack-ci covers the e2e suite and the compose stack.

### Traps that pass typecheck

Every one of these went green in typecheck and broke at runtime. Look for the same kind of thing
whenever the same package moves:

- **drizzle**: raw `execute()` type parsers (`nodePgRawTextTypes` in `createDb`,
  `raw-execute-types.test.ts`).
- **express / router**: the `Layer.match` return shape read by the boot-time routing probe in
  `host-app.ts`. If that probe fails, the actor host does not boot.
- **graphql-yoga**: request-id trust (`requestId: false`) and the logger API.
- **maplibre-gl**: worker file layout (the copy script and its guard test).
- **otel-lgtm**: upstream `prometheus.yaml` must be re-copied (§9.5). An unchanged tag override
  silently keeps old OTLP settings.
- **Biome**: a new rule can red-wall the check. Turn it off narrowly with a reason, or fix the code.

## otel-lgtm (deploy-loki.md §9.5, in short)

Extract `/otel-lgtm/prometheus.yaml` and the `run-*.sh` scripts from the old and the new image
(`docker create` + `docker cp`, because the image has no `tar`), and diff them. If `prometheus.yaml`
changed, re-copy its upstream half and keep the CELLAR ADDITIONS section. Confirm every flag in
`LOKI_EXTRA_ARGS`, `PROMETHEUS_EXTRA_ARGS` and `TEMPO_EXTRA_ARGS` still appears in its server's
`-help`. Record the component versions in the compose comment and in `deploy-loki.md` §9.

## Standing holds

Re-check each condition on every run, and restate the hold in the PR:

- **TypeScript 6.x.** TS 7's package exports only `typescript/unstable/*`, with no classic
  compiler API, and `packages/analysis` and the writers scan need that API. Re-check with
  `npm view typescript@latest exports`. Measured 2026-12-07 on 7.0.2: still unstable-only.
  `@0no-co/graphqlsp` now peers `^7.1.0-0`, so the API is the only blocker.
- **drizzle-orm / drizzle-kit 1.0.0-rc.x.** Follow the `rc` dist-tag, not `latest`. `latest` is the
  0.x line, and going to it would be a downgrade.
- **Postgres major.** It needs a dump and restore or a `pg_upgrade`. Propose it as its own task.
- **Node major.** Move only to an LTS line. Moving within a major is a normal bump.
