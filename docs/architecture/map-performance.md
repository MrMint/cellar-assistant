# Map performance

The map has to be at least as fast at production scale (7.17M places) as it was before the move
off Nhost. This page says what "fast" means (the budgets), how to measure it again with one
command, and the last numbers, each with the tree, data and machine load it was measured
against (AGENTS.md § Testing and validation: a number without those is an anecdote).

## Budgets (mapperf L1)

Measured at production scale against a worktree stack (never production, never the shared lane:
L8), API timings, by `tools/map-perf.ts`:

| what | budget |
| --- | --- |
| an unfiltered tile, at every zoom, in every city (Tokyo included) | p95 ≤ 150 ms, max ≤ 500 ms |
| a phone gesture's tiles, all answered, six at a time | p95 ≤ 300 ms |
| In view, first page | p95 ≤ 300 ms |
| In view, each later page | p95 ≤ 150 ms |
| towns (`mapTownPoints`) | p95 ≤ 100 ms |
| unfiltered requests | zero 5xx, zero 57014 (statement timeout) |

Filtered tiles and lists are measured and reported, not budgeted. Two client budgets sit beside
these and are checked in the browser, not by the harness: no app request per animation frame,
and at most one In-view chain per settled box (see "Client gestures" below).

## Running it

### 1. Data

A worktree stack starts with a few seeded places. Load production-scale places into **this
worktree's own** Postgres with `scripts/perf/load-places.sh`:

```bash
bun run dev:bootstrap
```

```bash
scripts/perf/load-places.sh /path/to/places-overture.tsv.gz
```

```bash
scripts/perf/load-places.sh --synthetic 2000000 --seed 1
```

- A dump is a gzipped `COPY … TO STDOUT` of `public.places`, every column in table order (the
  lead's 2026-12-10 dump: 7,173,575 Overture rows, 1.4 GB, no user rows). The loader stages it in
  an unlogged table, drops the places indexes that back no constraint, disables the user
  triggers (the dump already carries `search_text` and `updated_at`), inserts with an explicit
  column list (`primary_category` is generated), rebuilds the indexes and runs `VACUUM ANALYZE`.
  The lead's load of the full dump the same way took about 5 minutes, and `places` is about
  6 GB at that size, so check free disk first.
- `--synthetic <n>` is for anyone without a dump: 85 % of the rows around twelve metros
  (Chicago, Milwaukee, Tokyo, New York, London, Paris, Los Angeles, Osaka, Berlin, São Paulo,
  Sydney, Madison; a normal spread per metro, weighted), 15 % a long tail over the inhabited
  latitudes. The same `n` and `--seed` always give the same rows, ids included (checked: two
  loads of 20,000 at seed 1 gave the same checksum; about 6 s each on a worktree stack).
- It refuses any host but `127.0.0.1`, any Postgres port but this worktree's (`bun run
  dev:ports`), the shared lane (port 5433, project `cellar-stack`), and a container that does
  not publish 5432 on `127.0.0.1:<that port>`. It never connects to production.
- Then it rebuilds the map's cluster index (`MapIndexActor.rebuild` over the actor host's
  sidecar, polling `status` until the build ends). `--no-index` skips that; tiles then take the
  live path until the nightly build or the next boot's watchdog builds it. `--dry-run` checks
  the target and loads nothing.

### 2. The run

```bash
node tools/map-perf.ts --api http://127.0.0.1:<API port> --auth http://127.0.0.1:<auth port> --check --json run.json
```

Node 26 (the repo's `.nvmrc`) runs it directly; `--help` lists every flag. It signs in as the
seeded `test@test.com` to mint a bearer token (better-auth checks the origin: the default is the
stack's web port, two below the auth port; `--origin` overrides), or takes `--token`. `--cities`,
`--viewports`, `--zooms` and `--no-filters` narrow a run; `--label` names what was measured.
`--check` exits 1 when any L1 budget is breached. A full run takes a few minutes on a stack that
meets the budgets and much longer on one that does not.

### What it replays

The scenario is `tools/map-perf.scenario.json`: Chicago, Milwaukee and Tokyo; a phone
(390 × 844) and a desktop (1440 × 900); map zooms 3, 6, 9, 12, 14, 16 and 17. For each city,
viewport and zoom it plays four gestures in order, keeping a tile cache across them as MapLibre
does, so a gesture asks only for tiles it has not already got:

1. **cold open** at the zoom;
2. **pan** 150 CSS px east;
3. **zoom in** one level;
4. **zoom out** back.

Each gesture's tiles are the ones MapLibre 6 requests for the places source (512-px tiles,
`maxzoom` `PLACES_TILE_MAX_ZOOM` = 18): the tile zoom is `floor(zoom)` and every tile whose
square overlaps the viewport, nearest the centre first. They are fired six at a time (the
browser's per-host limit), and the gesture's time is until the last one answers. Then the In-view
chain for the settled box (`mapInView`, the client's own selection, 100 a page, up to 5 pages,
one after another) and, on a cold open, the towns (`mapTownPoints` over the viewer's place lists,
at most 50; an account with none has its towns unmeasured, which fails `--check`, so give a
fresh stack's `test@test.com` a place list first). The whole replay runs once unfiltered and once per filter set in the scenario (by
default "drinks": `categories=bar,brewery,pub,wine_bar`).

The tile cover is unit-tested against hand-worked cases at both viewports
(`tools/map-perf.test.ts`). Two places it simplifies MapLibre, on purpose:

- **Wrapping at z0–z2 and across the antimeridian.** When the viewport is wider than the world
  (a desktop below about z1.5) or crosses ±180°, MapLibre draws wrapped copies of the same
  canonical tile. The request URL is the canonical tile's, so the harness requests each canonical
  tile once. MapLibre can fetch a wrapped copy again while the first is still in flight; the tile
  route's `private, max-age=60` lets the browser's cache answer it, so it is not counted.
- **Edges.** A tile that only touches the viewport's edge is left out; MapLibre's frustum test
  can count it. They differ only on an exact pixel alignment.

### Reading the report

Requests are classed: `ok`; **503 with `retry-after`**, the tile route's answer to a statement
timeout (L5, which is how an unfiltered 57014 shows up from outside); **other 5xx** (a 503
without `retry-after`, a 502, a request that got no answer within 30 s); and 4xx or GraphQL /
typed errors. The 503-with-`retry-after` and the other 5xx are counted apart in every table, and
both fail the "zero 5xx" budget for unfiltered requests.

## Client gestures (PR #1049)

From the client stream ([MrMint/cellar-assistant#1049](https://github.com/MrMint/cellar-assistant/pull/1049)):
headless Chromium against that worktree's `dev:client` container, main's api/actors at
`ab5c67e3`, 13,998 places (Milwaukee and suburbs, Chicago, Madison; **not** production scale),
load average 12–18 on 14 cores. Tiles are counted from the Playwright request log (worker fetches
included), app requests from a fetch hook. "Before" is `ab5c67e3`, "after" is
`claude/mapperf-client` at `264b8f29`.

| viewport | gesture | before: tiles · app · app during animation | after |
|---|---|---|---|
| 390×844 | cold open | 30 · 37 · 0 · **2 basemap styles** | 24 · 36 · 0 · **1 style** |
| 390×844 | pan | 3 · 7 (incl. **MapBrowse ×2**) · 0 | 3 · 5 · 0 |
| 390×844 | zoom in / out | 6 · 3 / 0 · 3 · 0 | 6 · 2 / 0 · 1 · 0 |
| 390×844 | zoom 15→12 / back | 6 · 11 / 0 · 9 | 6 · 10 / 0 · 7 |
| 390×844 | search (typed) | 1 MapPlaceSearch (debounced 600 ms) | same |
| 1440×900 | cold open | 36 · 42 · **1** · 2 styles | 25 · 32 · 0 · 1 style |
| 1440×900 | pan | 0 · 13 (MapBrowse ×3) · 0 | 0 · 9 · 0 |
| 1440×900 | zoom 15→12 / back | 9 · 12 / 0 · 12 | 9 · 8 / 0 · 6 |

Time to first pins and to idle on a cold open: 1260→1372 / 2105→3339 ms (phone) and
1553→1425 / 2375→2044 ms (desktop), noisy at that load. No app request fires per animation
frame, before or after, and a pan or zoom causes no style mutation. Fixed in that PR: a
`mapBrowse` chain on every settle that duplicated In view's `mapInView` over the same box, and a
light page loading the dark basemap first. Left: `MapPlaceRanksAdded` fires once per In-view page,
up to 5 per settle (`hooks/usePlaceRanks.ts`).

## Before (main f6486535)

Run 2026-12-10 21:33–22:40 CST by `tools/map-perf.ts` (harness at `7735bf17`), default
scenario, against the lead's measurement stack: api and actors running `main` at `6a49925b`, whose
map code is the same as `f6486535` (the commits between them only re-stamp a migration). Postgres
held 7,173,607 places (production's 7,173,575 Overture rows from the 2026-12-10 dump, plus the
seed's). Load average 45–51 on 14 cores at the start, 24 at the end: other streams were building
and testing on the same machine, so treat the fast end of these numbers as inflated too. The raw
run (every request) is `harness-before-main-6a49925b.json.gz` in the build's notes folder.

What the failures are. Every 5xx here is a **502 "the tile could not be drawn" at 15 s**: `main`'s
tile route gives up at the actor call's timeout with no `retry-after` (L5's 503 does not exist
yet), so none of them is a `503 retry-after`. Every In-view "error" is a GraphQL `Unexpected
error.` after the same 15 s. Zoom out asks for no tiles because the zoom-in left the cache
holding them, as MapLibre's would; pan asks for none at most zooms because 150 px stays inside the
tiles already drawn.

Summary: 6 of 39 city × zoom tile budgets pass (Chicago z15, z17, z18; Milwaukee z16, z18; Tokyo
z18); every tile from z3 to z7 fails at 15 s in all three cities, and Tokyo fails up to z14. No
other L1 budget passes.

#### Unfiltered (budgeted)

Tiles by tile zoom (all cities, both viewports):

| tile z | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 40 | 1 | 15016 | 15080 | 15089 | 0 | 40 | 0 |
| 4 | 46 | 11 | 15033 | 15112 | 15113 | 0 | 31 | 0 |
| 6 | 60 | 15 | 15026 | 15060 | 15186 | 0 | 55 | 0 |
| 7 | 42 | 25 | 15020 | 15041 | 15069 | 0 | 30 | 0 |
| 9 | 54 | 58 | 3980 | 15096 | 15097 | 0 | 25 | 0 |
| 10 | 44 | 42 | 4260 | 15063 | 15063 | 0 | 18 | 0 |
| 12 | 57 | 89 | 613 | 15229 | 15237 | 0 | 16 | 0 |
| 13 | 42 | 51 | 270 | 15073 | 15073 | 0 | 14 | 0 |
| 14 | 52 | 4504 | 117 | 8160 | 9344 | 0 | 0 | 0 |
| 15 | 48 | 1710 | 109 | 396 | 512 | 0 | 0 | 0 |
| 16 | 48 | 480 | 69 | 194 | 207 | 0 | 0 | 0 |
| 17 | 87 | 265 | 69 | 186 | 247 | 0 | 0 | 0 |
| 18 | 40 | 22 | 55 | 83 | 98 | 0 | 0 | 0 |

Tile p95 / max ms by city and tile zoom:

| tile z | Chicago | Milwaukee | Tokyo |
| --- | ---: | ---: | ---: |
| 3 | 15089 / 15089 | 15028 / 15028 | 15047 / 15047 |
| 4 | 15051 / 15051 | 15050 / 15050 | 15113 / 15113 |
| 6 | 15186 / 15186 | 15056 / 15060 | 15030 / 15030 |
| 7 | 15069 / 15069 | 15030 / 15030 | 15041 / 15041 |
| 9 | 15051 / 15052 | 1256 / 1256 | 15097 / 15097 |
| 10 | 4716 / 4716 | 774 / 774 | 15063 / 15063 |
| 12 | 1038 / 1038 | 417 / 417 | 15237 / 15237 |
| 13 | 321 / 321 | 265 / 265 | 15073 / 15073 |
| 14 | 261 / 261 | 195 / 195 | 9344 / 9344 |
| 15 | 118 / 118 | 164 / 164 | 512 / 512 |
| 16 | 207 / 207 | 82 / 82 | 199 / 199 |
| 17 | 91 / 91 | 180 / 219 | 223 / 247 |
| 18 | 77 / 77 | 98 / 98 | 85 / 85 |

Gestures: wall time until every tile of the gesture answered, six at a time (gestures with tiles):

| viewport | gesture | gestures | tiles each (mean) | p50 ms | p95 ms | max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| phone | cold open | 21 | 4.7 | 1259 | 15090 | 15240 |
| phone | pan | 6 | 0.8 | 9344 | 15020 | 15020 |
| phone | zoom in | 21 | 4.4 | 210 | 15051 | 15054 |
| phone | zoom out | 0 | 0.0 | – | – | – |
| desktop | cold open | 21 | 10.7 | 1025 | 30113 | 30122 |
| desktop | pan | 6 | 0.8 | 1924 | 15186 | 15186 |
| desktop | zoom in | 21 | 10.0 | 510 | 30119 | 30136 |
| desktop | zoom out | 0 | 0.0 | – | – | – |

In view and towns:

| request | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| In view, first page | 168 | 3470 | 141 | 15098 | 15568 | 0 | 0 | 49 |
| In view, later pages | 282 | 9369 | 107 | 5557 | 15032 | 0 | 0 | 3 |
| towns | 42 | 45 | 47 | 1976 | 4220 | 0 | 0 | 0 |

#### Filtered: drinks (not budgeted)

Tiles by tile zoom (all cities, both viewports):

| tile z | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 40 | 1 | 15019 | 15081 | 15085 | 0 | 40 | 0 |
| 4 | 46 | 5 | 15017 | 15104 | 15105 | 0 | 32 | 0 |
| 6 | 60 | 11 | 15038 | 15122 | 15194 | 0 | 56 | 0 |
| 7 | 42 | 59 | 15014 | 15127 | 15141 | 0 | 22 | 0 |
| 9 | 54 | 58 | 9445 | 15080 | 15092 | 0 | 21 | 0 |
| 10 | 44 | 44 | 1756 | 15050 | 15059 | 0 | 16 | 0 |
| 12 | 57 | 73 | 363 | 15063 | 15064 | 0 | 14 | 0 |
| 13 | 42 | 42 | 181 | 15061 | 15062 | 0 | 13 | 0 |
| 14 | 52 | 1438 | 155 | 11756 | 13198 | 0 | 0 | 0 |
| 15 | 48 | 598 | 155 | 671 | 865 | 0 | 0 | 0 |
| 16 | 48 | 127 | 117 | 268 | 321 | 0 | 0 | 0 |
| 17 | 87 | 60 | 76 | 264 | 392 | 0 | 0 | 0 |
| 18 | 40 | 5 | 68 | 422 | 447 | 0 | 0 | 0 |

Tile p95 / max ms by city and tile zoom:

| tile z | Chicago | Milwaukee | Tokyo |
| --- | ---: | ---: | ---: |
| 3 | 15085 / 15085 | 15017 / 15017 | 15082 / 15082 |
| 4 | 15105 / 15105 | 15019 / 15019 | 15066 / 15066 |
| 6 | 15194 / 15194 | 15120 / 15122 | 15096 / 15096 |
| 7 | 15028 / 15028 | 15023 / 15023 | 15141 / 15141 |
| 9 | 15088 / 15092 | 10960 / 10960 | 15048 / 15048 |
| 10 | 2313 / 2313 | 285 / 285 | 15059 / 15059 |
| 12 | 384 / 384 | 1131 / 1131 | 15064 / 15064 |
| 13 | 164 / 164 | 297 / 297 | 15062 / 15062 |
| 14 | 258 / 258 | 237 / 237 | 13198 / 13198 |
| 15 | 141 / 141 | 351 / 351 | 865 / 865 |
| 16 | 171 / 171 | 225 / 225 | 321 / 321 |
| 17 | 86 / 87 | 164 / 191 | 292 / 392 |
| 18 | 123 / 123 | 184 / 184 | 447 / 447 |

Gestures: wall time until every tile of the gesture answered, six at a time (gestures with tiles):

| viewport | gesture | gestures | tiles each (mean) | p50 ms | p95 ms | max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| phone | cold open | 21 | 4.7 | 2331 | 15097 | 15128 |
| phone | pan | 6 | 0.8 | 891 | 15018 | 15018 |
| phone | zoom in | 21 | 4.4 | 351 | 15055 | 15107 |
| phone | zoom out | 0 | 0.0 | – | – | – |
| desktop | cold open | 21 | 10.7 | 11272 | 30123 | 30219 |
| desktop | pan | 6 | 0.8 | 5392 | 15021 | 15021 |
| desktop | zoom in | 21 | 10.0 | 624 | 30098 | 30212 |
| desktop | zoom out | 0 | 0.0 | – | – | – |

In view and towns:

| request | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| In view, first page | 168 | 2283 | 168 | 15111 | 15300 | 0 | 0 | 58 |
| In view, later pages | 183 | 5934 | 146 | 5271 | 15248 | 0 | 0 | 2 |
| towns | 42 | 45 | 60 | 1096 | 5895 | 0 | 0 | 0 |

#### L1 verdicts

| budget |  | measured |
| --- | ---: | ---: |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z3 | **FAIL** | n 12, p95 15089, max 15089 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z4 | **FAIL** | n 12, p95 15051, max 15051 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z6 | **FAIL** | n 18, p95 15186, max 15186 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z7 | **FAIL** | n 12, p95 15069, max 15069 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z9 | **FAIL** | n 24, p95 15051, max 15052 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z10 | **FAIL** | n 18, p95 4716, max 4716 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z12 | **FAIL** | n 18, p95 1038, max 1038 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z13 | **FAIL** | n 12, p95 321, max 321 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z14 | **FAIL** | n 18, p95 261, max 261 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z15 | pass | n 12, p95 118, max 118 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z16 | **FAIL** | n 12, p95 207, max 207 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z17 | pass | n 27, p95 91, max 91 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z18 | pass | n 12, p95 77, max 77 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z3 | **FAIL** | n 12, p95 15028, max 15028 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z4 | **FAIL** | n 16, p95 15050, max 15050 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z6 | **FAIL** | n 24, p95 15056, max 15060 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z7 | **FAIL** | n 12, p95 15030, max 15030 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z9 | **FAIL** | n 12, p95 1256, max 1256 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z10 | **FAIL** | n 8, p95 774, max 774 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z12 | **FAIL** | n 18, p95 417, max 417 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z13 | **FAIL** | n 12, p95 265, max 265 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z14 | **FAIL** | n 16, p95 195, max 195 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z15 | **FAIL** | n 18, p95 164, max 164 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z16 | pass | n 18, p95 82, max 82 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z17 | **FAIL** | n 24, p95 180, max 219 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z18 | pass | n 12, p95 98, max 98 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z3 | **FAIL** | n 16, p95 15047, max 15047 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z4 | **FAIL** | n 18, p95 15113, max 15113 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z6 | **FAIL** | n 18, p95 15030, max 15030 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z7 | **FAIL** | n 18, p95 15041, max 15041 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z9 | **FAIL** | n 18, p95 15097, max 15097 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z10 | **FAIL** | n 18, p95 15063, max 15063 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z12 | **FAIL** | n 21, p95 15237, max 15237 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z13 | **FAIL** | n 18, p95 15073, max 15073 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z14 | **FAIL** | n 18, p95 9344, max 9344 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z15 | **FAIL** | n 18, p95 512, max 512 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z16 | **FAIL** | n 18, p95 199, max 199 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z17 | **FAIL** | n 36, p95 223, max 247 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z18 | pass | n 16, p95 85, max 85 |
| phone gesture's tiles p95 ≤ 300 ms | **FAIL** | n 48, p95 15089, max 15240 |
| In view first page p95 ≤ 300 ms | **FAIL** | n 168, p95 15098, max 15568 |
| In view later pages p95 ≤ 150 ms | **FAIL** | n 282, p95 5557, max 15032 |
| towns p95 ≤ 100 ms | **FAIL** | n 42, p95 1976, max 4220 |
| zero 5xx, timeouts or errors (unfiltered) | **FAIL** | 5xx 229, gqlError 52 |

## After (claude/mapperf c43c5026)

Run 1, 2026-12-10 23:32–23:41 CST, by `tools/map-perf.ts`, default scenario, against this
worktree's own stack running `claude/mapperf-harness-after` at `13cf6af0`, with nothing uncommitted:
`claude/mapperf` at `c43c5026`, so with the tile (#1050), client (#1049), index (#1055) and In view
(#1060) streams merged, plus this harness. Postgres held 7,173,575 places (the 2026-12-10 dump, no
user rows), loaded by `scripts/perf/load-places.sh` in 16 min 11 s; the cluster index build took
389 s (21,563,323 marks), and run 1 started one minute after it ended. The account had one place
list of 30 places (10 each in Chicago, Milwaukee and Tokyo) for the towns. Load average 9.7–10.3
on 14 cores at the start, 8.2 at the end.

**Cold and warm.** The tile actors keep no cache (`MapActor.tile`: "a tile is a fresh read every
time"), so what warms is Postgres: its shared buffers and the Docker VM's page cache. Run 1 came
straight after the index build, which had just written `map_clusters`, so even its first reads
are not cold from disk. The table splits each tile's **first read in the run** from its
**repeats**; a repeat, or another city's tile at a low zoom (Milwaukee's z3 tiles are Chicago's), is
**warm**. Every figure in the per-zoom and per-city tables mixes the two, as a person's session
does. The fully cold figures are in "Cold and warm, measured" below.

**Summary.** In view and towns meet their budgets with room: first page p95 102 ms, later pages
88 ms, towns 11 ms. There are no 5xx, timeouts or errors anywhere. 35 of the 39 city × zoom tile
budgets pass. The four that fail all fail on first reads: Tokyo z14 (first reads 1.6–2.2 s, the
same 1.6–2.4 s the index stream saw on its provisional index), and Chicago z3, z9 and z13 (206,
429 and 348 ms). Those same tiles' repeats are at most 77 ms at any zoom. The phone-gesture budget
fails at p95 430 ms on the same first reads. Main's 15 s 502s are gone at every zoom. Chicago z12,
which the index stream measured at 1.6–2.4 s cold, read at 13–46 ms here, but warm, because Chicago
z9 and z10 had just read the same region.

First read in the run vs repeat, unfiltered tiles, by tile zoom (ms):

| tile z | first reads | p50 | p95 | max | repeats | p50 | p95 | max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 18 | 42 | 206 | 206 | 22 | 11 | 32 | 77 |
| 4 | 24 | 14 | 101 | 106 | 22 | 10 | 26 | 26 |
| 6 | 27 | 34 | 98 | 149 | 33 | 13 | 22 | 27 |
| 7 | 23 | 23 | 74 | 102 | 19 | 10 | 26 | 26 |
| 9 | 35 | 28 | 358 | 429 | 19 | 11 | 24 | 24 |
| 10 | 30 | 19 | 45 | 51 | 14 | 12 | 26 | 26 |
| 12 | 39 | 32 | 124 | 127 | 18 | 11 | 22 | 22 |
| 13 | 29 | 21 | 303 | 348 | 13 | 12 | 21 | 21 |
| 14 | 36 | 54 | 1842 | 2165 | 16 | 16 | 47 | 47 |
| 15 | 32 | 26 | 91 | 93 | 16 | 10 | 33 | 33 |
| 16 | 32 | 19 | 47 | 54 | 16 | 10 | 20 | 20 |
| 17 | 37 | 14 | 36 | 40 | 50 | 10 | 19 | 19 |
| 18 | 29 | 9 | 25 | 33 | 11 | 9 | 17 | 17 |

Filtered tiles ("drinks") take the live path, not the index, and are not budgeted. They work
as L5 means them to, and are slow at low zoom. 13 tiles (Chicago, Milwaukee and Tokyo at z3,
Tokyo z4) hit the 5 s statement timeout and answered **503 with `retry-after`**. 9 filtered In-view
calls at z3 answered `BudgetExceededError` / `STATEMENT_TIMEOUT` ("the map read took longer than
5 s"). A filtered low-zoom gesture took up to 9.1 s.

### Cold and warm, measured

Four more runs on the same stack and data, 2026-12-10 23:41–23:54 CST, load average 3.8–10 on 14
cores. "Restarted" means `bun run dev:down` then `dev:up`: both the Postgres container and the actor
host start fresh, so shared buffers and every actor are cold. The Docker VM's OS page cache
**survives** a container restart, so a page read in a run minutes earlier can still be warm. Every
row says which it was.

| run | what was cold | Chicago z12, phone | Tokyo z14, phone | budgets |
| --- | --- | --- | --- | --- |
| run 1, right after the index build (23:32) | actors; Postgres had just written the index | 13–46 ms (**warm**: Chicago z9/z10 had read the region) | first reads 1,576–2,165 ms | 35 / 39 tiles, phone gesture p95 430 ms |
| run 2, repeat of run 1 (23:41) | nothing: **warm** throughout | 30–56 ms | 63–340 ms (each tile's second read overall) | 37 / 39 tiles (Chicago z10 169 ms, Tokyo z14 340 ms); phone gesture passes |
| restarted, Chicago z12 alone (23:51) | Postgres + actors; OS cache not dropped | **cold:** tiles 90–138 ms, gesture 139 ms | – | Chicago z12 passes |
| restarted, Tokyo z14 alone (23:52) | Postgres + actors; OS cache not dropped | – | **cold:** tiles 289–1,788 ms, gesture 1,788 ms; z15 73–111 ms | **Tokyo z14 fails** |
| restarted, full unfiltered sweep (23:53) | Postgres + actors; OS cache **warm** from the four runs before | – | first reads ≤ 120 ms (OS-warm) | 38 / 39 tiles (Tokyo z9, max 213 ms); phone gesture, In view and towns pass |

What this says:

- **Tokyo z14 is the one real gap.** Cold, it takes 289–1,788 ms. On its second read overall
  (run 2), its phone tiles still took 63–340 ms. Only a read seconds after the same tile
  (26–46 ms, the desktop repeats in the isolated run) is clearly fast. Each tile is about 5 KB, so
  the cost is in reading the dense z14 index rows, not in the tile's size. The index stream saw the same 1.6–2.4 s on its provisional index. That figure
  breaches both the 150 ms tile p95 and the 300 ms phone-gesture budget. It shows up once per
  region per cache lifetime, which is exactly what someone opening the map on Tokyo would hit.
- **Chicago z12 cold now meets the budget:** 90–138 ms per tile, against 1.6–2.4 s on the
  provisional index.
- **Warm, everything but Tokyo z14 is inside budget:** in-run tile repeats ≤ 91 ms at every zoom,
  In view first page p95 66 ms, towns 7 ms. Run 2 also had Chicago z10 at 169 ms on one read.
- **Not measured:** OS-cold reads (dropping the VM's page cache affects every stack on the
  machine, so it wasn't done), and anything under heavy load. Every run here had load 4–10 on 14
  cores; Before ran at 45–50.

Raw runs (every request) are `harness-after-c43c5026-run{1,2}.json.gz` and
`harness-cold-*.json.gz` in the build's notes folder.

### Run 1 in full

#### Unfiltered (budgeted)

Tiles by tile zoom (all cities, both viewports):

| tile z | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 40 | 126 | 20 | 205 | 206 | 0 | 0 | 0 |
| 4 | 46 | 98 | 11 | 99 | 106 | 0 | 0 | 0 |
| 6 | 60 | 242 | 16 | 72 | 149 | 0 | 0 | 0 |
| 7 | 42 | 153 | 14 | 61 | 102 | 0 | 0 | 0 |
| 9 | 54 | 178 | 21 | 336 | 429 | 0 | 0 | 0 |
| 10 | 44 | 149 | 18 | 36 | 51 | 0 | 0 | 0 |
| 12 | 57 | 209 | 22 | 105 | 127 | 0 | 0 | 0 |
| 13 | 42 | 153 | 15 | 240 | 348 | 0 | 0 | 0 |
| 14 | 52 | 171 | 36 | 1657 | 2165 | 0 | 0 | 0 |
| 15 | 48 | 127 | 20 | 79 | 93 | 0 | 0 | 0 |
| 16 | 48 | 100 | 15 | 42 | 54 | 0 | 0 | 0 |
| 17 | 87 | 127 | 10 | 29 | 40 | 0 | 0 | 0 |
| 18 | 40 | 22 | 9 | 24 | 33 | 0 | 0 | 0 |

Tile p95 / max ms by city and tile zoom:

| tile z | Chicago | Milwaukee | Tokyo |
| --- | ---: | ---: | ---: |
| 3 | 206 / 206 | 13 / 13 | 42 / 42 |
| 4 | 41 / 41 | 14 / 14 | 106 / 106 |
| 6 | 149 / 149 | 41 / 57 | 38 / 38 |
| 7 | 102 / 102 | 31 / 31 | 23 / 23 |
| 9 | 358 / 429 | 30 / 30 | 48 / 48 |
| 10 | 36 / 36 | 16 / 16 | 51 / 51 |
| 12 | 46 / 46 | 127 / 127 | 51 / 81 |
| 13 | 348 / 348 | 15 / 15 | 45 / 45 |
| 14 | 97 / 97 | 65 / 65 | 2165 / 2165 |
| 15 | 39 / 39 | 33 / 33 | 93 / 93 |
| 16 | 32 / 32 | 27 / 27 | 54 / 54 |
| 17 | 36 / 40 | 14 / 15 | 29 / 36 |
| 18 | 33 / 33 | 10 / 10 | 17 / 17 |

Gestures: wall time until every tile of the gesture answered, six at a time (gestures with tiles):

| viewport | gesture | gestures | tiles each (mean) | p50 ms | p95 ms | max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| phone | cold open | 21 | 4.7 | 42 | 430 | 2165 |
| phone | pan | 6 | 0.8 | 51 | 1842 | 1842 |
| phone | zoom in | 21 | 4.4 | 33 | 106 | 348 |
| phone | zoom out | 0 | 0.0 | – | – | – |
| desktop | cold open | 21 | 10.7 | 51 | 148 | 362 |
| desktop | pan | 6 | 0.8 | 40 | 1030 | 1030 |
| desktop | zoom in | 21 | 10.0 | 29 | 107 | 252 |
| desktop | zoom out | 0 | 0.0 | – | – | – |

In view and towns:

| request | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| In view, first page | 168 | 5201 | 11 | 102 | 270 | 0 | 0 | 0 |
| In view, later pages | 484 | 16532 | 37 | 88 | 184 | 0 | 0 | 0 |
| towns | 42 | 240 | 6 | 11 | 19 | 0 | 0 | 0 |

#### Filtered: drinks (not budgeted)

Tiles by tile zoom (all cities, both viewports):

| tile z | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | 40 | 96 | 4653 | 5558 | 6734 | 11 | 0 | 0 |
| 4 | 46 | 102 | 2137 | 5017 | 5539 | 2 | 0 | 0 |
| 6 | 60 | 342 | 1037 | 2948 | 3852 | 0 | 0 | 0 |
| 7 | 42 | 223 | 328 | 2295 | 2603 | 0 | 0 | 0 |
| 9 | 54 | 213 | 183 | 1401 | 2163 | 0 | 0 | 0 |
| 10 | 44 | 173 | 43 | 1488 | 2443 | 0 | 0 | 0 |
| 12 | 57 | 232 | 19 | 865 | 1072 | 0 | 0 | 0 |
| 13 | 42 | 163 | 14 | 191 | 236 | 0 | 0 | 0 |
| 14 | 52 | 156 | 15 | 75 | 86 | 0 | 0 | 0 |
| 15 | 48 | 98 | 11 | 33 | 43 | 0 | 0 | 0 |
| 16 | 48 | 57 | 12 | 21 | 24 | 0 | 0 | 0 |
| 17 | 87 | 49 | 9 | 17 | 19 | 0 | 0 | 0 |
| 18 | 40 | 5 | 9 | 16 | 17 | 0 | 0 | 0 |

Tile p95 / max ms by city and tile zoom:

| tile z | Chicago | Milwaukee | Tokyo |
| --- | ---: | ---: | ---: |
| 3 | 5254 / 5254 | 5430 / 5430 | 6734 / 6734 |
| 4 | 4007 / 4007 | 5252 / 5252 | 5539 / 5539 |
| 6 | 1368 / 1368 | 1359 / 1535 | 3852 / 3852 |
| 7 | 488 / 488 | 403 / 403 | 2603 / 2603 |
| 9 | 297 / 313 | 36 / 36 | 2163 / 2163 |
| 10 | 59 / 59 | 21 / 21 | 2443 / 2443 |
| 12 | 36 / 36 | 20 / 20 | 1070 / 1072 |
| 13 | 21 / 21 | 13 / 13 | 236 / 236 |
| 14 | 23 / 23 | 15 / 15 | 86 / 86 |
| 15 | 11 / 11 | 43 / 43 | 33 / 33 |
| 16 | 13 / 13 | 21 / 21 | 24 / 24 |
| 17 | 16 / 17 | 10 / 11 | 19 / 19 |
| 18 | 13 / 13 | 17 / 17 | 16 / 16 |

Gestures: wall time until every tile of the gesture answered, six at a time (gestures with tiles):

| viewport | gesture | gestures | tiles each (mean) | p50 ms | p95 ms | max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| phone | cold open | 21 | 4.7 | 26 | 5130 | 5446 |
| phone | pan | 6 | 0.8 | 195 | 1118 | 1118 |
| phone | zoom in | 21 | 4.4 | 33 | 4008 | 4624 |
| phone | zoom out | 0 | 0.0 | – | – | – |
| desktop | cold open | 21 | 10.7 | 44 | 6348 | 9138 |
| desktop | pan | 6 | 0.8 | 190 | 1359 | 1359 |
| desktop | zoom in | 21 | 10.0 | 29 | 5366 | 5787 |
| desktop | zoom out | 0 | 0.0 | – | – | – |

In view and towns:

| request | requests | KB | p50 ms | p95 ms | max ms | 503 retry-after | other 5xx | 4xx/err |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| In view, first page | 168 | 4067 | 23 | 4062 | 6188 | 0 | 0 | 6 |
| In view, later pages | 392 | 13033 | 156 | 3664 | 5010 | 0 | 0 | 3 |
| towns | 42 | 240 | 6 | 12 | 27 | 0 | 0 | 0 |

#### L1 verdicts

| budget |  | measured |
| --- | ---: | ---: |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z3 | **FAIL** | n 12, p95 206, max 206 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z4 | pass | n 12, p95 41, max 41 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z6 | pass | n 18, p95 149, max 149 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z7 | pass | n 12, p95 102, max 102 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z9 | **FAIL** | n 24, p95 358, max 429 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z10 | pass | n 18, p95 36, max 36 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z12 | pass | n 18, p95 46, max 46 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z13 | **FAIL** | n 12, p95 348, max 348 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z14 | pass | n 18, p95 97, max 97 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z15 | pass | n 12, p95 39, max 39 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z16 | pass | n 12, p95 32, max 32 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z17 | pass | n 27, p95 36, max 40 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Chicago z18 | pass | n 12, p95 33, max 33 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z3 | pass | n 12, p95 13, max 13 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z4 | pass | n 16, p95 14, max 14 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z6 | pass | n 24, p95 41, max 57 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z7 | pass | n 12, p95 31, max 31 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z9 | pass | n 12, p95 30, max 30 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z10 | pass | n 8, p95 16, max 16 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z12 | pass | n 18, p95 127, max 127 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z13 | pass | n 12, p95 15, max 15 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z14 | pass | n 16, p95 65, max 65 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z15 | pass | n 18, p95 33, max 33 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z16 | pass | n 18, p95 27, max 27 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z17 | pass | n 24, p95 14, max 15 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Milwaukee z18 | pass | n 12, p95 10, max 10 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z3 | pass | n 16, p95 42, max 42 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z4 | pass | n 18, p95 106, max 106 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z6 | pass | n 18, p95 38, max 38 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z7 | pass | n 18, p95 23, max 23 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z9 | pass | n 18, p95 48, max 48 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z10 | pass | n 18, p95 51, max 51 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z12 | pass | n 21, p95 51, max 81 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z13 | pass | n 18, p95 45, max 45 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z14 | **FAIL** | n 18, p95 2165, max 2165 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z15 | pass | n 18, p95 93, max 93 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z16 | pass | n 18, p95 54, max 54 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z17 | pass | n 36, p95 29, max 36 |
| tile p95 ≤ 150 ms, max ≤ 500 ms · Tokyo z18 | pass | n 16, p95 17, max 17 |
| phone gesture's tiles p95 ≤ 300 ms | **FAIL** | n 48, p95 430, max 2165 |
| In view first page p95 ≤ 300 ms | pass | n 168, p95 102, max 270 |
| In view later pages p95 ≤ 150 ms | pass | n 484, p95 88, max 184 |
| towns p95 ≤ 100 ms | pass | n 42, p95 11, max 19 |
| zero 5xx, timeouts or errors (unfiltered) | pass | none |
