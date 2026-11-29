# Backend reads: are reads "well cached once actors are warm"?

Read-only survey, 2026-11-29. Tree: `git rev-parse --short HEAD` = `1f9bcb11`, with 94 staged/modified
paths (`git status --porcelain | wc -l`), i.e. the Cache Components work in progress, not bare origin/main.
Client findings below are for that tree (it has `cacheComponents: true`, 0 `force-dynamic`; next.config.mjs:269,
`staleTimes.dynamic: 30` at :292). Actor/api source is unchanged by it.
Measurements: shared lane `cellar-stack` (docker ps, up 2-3 h), host load average 3.60 / 2.85 / 2.71 at 16:51,
Postgres 18 container, `shared_buffers=128MB`, `max_connections=100`. Dataset is tiny (22 cellars, 63 cellar_items,
19 users), so latencies below are a floor, not a production number.

## Answer in one paragraph

Partly true, and the true part is the smaller one. **Entity actors** (`CellarActor`, `ItemActor`, `UserActor`,
`TierListActor`, `RecipeActor`, `PlaceActor`, ...) load their aggregate from Postgres on activate and serve many
reads from memory. **Collection, search, view and map actors hold nothing**: every call is SQL (by design,
collection-actor-base.ts:6-30). Two things erode the entity-actor benefit: `CellarActor` runs a Postgres query
before **every** turn to check its cache is fresh, and every visibility check reads `friends` from Postgres.
There is **no response or data cache anywhere** between the client and Postgres (no response cache in api, no `use cache`
on user data, no Dapr state store use). Actor calls themselves are cheap (p50 1-5 ms, p95 9-22 ms here); what is expensive is
the **number** of them per page and the per-request session lookup. So per-request rendering is cheap per call but not
free, and short server-side caching in Next would save real work (api HTTP + 10s-100s of actor hops + queries), at a
staleness cost that the actor layer does not itself cover.

## 1. What holds state in memory

Mechanism: `EntityActorBase` caches one aggregate in a `#aggregate` field, loaded in `onActivate` (lib/actor-base.ts:
`onActivate` -> `load()`; header doc "loads its aggregate on activate and caches it in memory"). The Dapr actor state
store is a declared component only because Dapr requires one; actors may not use it
(actor-base.ts:15-22, enforced by `src/lib/no-actor-state.test.ts`). So: **fields in memory + Postgres; no Dapr state.**

Entity actors with a cached aggregate (grep `extends EntityActorBase`, actors/*.ts): Barcode, Brand, BrandRegistry,
CategoryVectors, Budget, Cellar, CheckIn, File, ItemOnboarding, Item, MenuScan, Place, RecipeGroup, Recipe,
ReferenceData, TierList, User.
Non-entity (no cache, SQL every call, collection-actor-base.ts:6-30 "There is no cache here at all"): Bar, AiJobsCollection,
BrandSearch, BrandsCollection, CellarItemSearch, DraftsCollection, CheckInsCollection, BrandLinksCollection,
FavoritesCollection, Embedding, GooglePlaces, Map, Maintenance, MenuScansCollection, Geocode, ItemSearch, PlaceReview,
CellarsCollection, Recap, Rankings, Outbox, DuplicatePlaceSearch, RecipeGroupsCollection, FriendsCollection, Taste,
UserSearch, MatchSuggestionsCollection, PlaceSearch, TierListsCollection, RecipeSearch (+ job actors).

Per read-heavy path (what a call touches; actor method names from Tempo spans):

| Path | Actor/method | Memory or Postgres |
|---|---|---|
| Cellar list `/cellars` | `CellarsCollectionActor.list` (ids) then `CellarActor.get` per id | list: **SQL every call** (cellars-collection-actor.ts:197-210, keyset + `canSee` predicate + `friendshipsOf`); get: in-memory aggregate **plus 2 queries** (below) |
| Cellar items | `CellarActor.items` | cached rows filtered/sorted in memory (cellar-actor.ts:304-318); NAME/maker/style/rating sorts read names/keys **fresh from SQL** (:1388-1415); `checkIns` always SQL (:1363-1384, comment: cache would go stale) |
| Item detail | `ItemActor.get/images/myReview/brands/score/reviews` | memory only (item-actor.ts:563-760, aggregate loaded at :432-480: row, images, reviews, brands, vectors). `friendsScore`/`friendsReviews` do SQL (:629-647) |
| Home / inbox | `CellarsCollectionActor.stats/openBottles`, `CellarActor.drinkSoon`, `AiJobsCollection.list`, `FriendsCollection.requests`, `RankingsActor` | SQL every call (stats = 2 statements, cellars-collection-actor.ts:229-254; openBottles = 2 statements, :268-300) |
| Search | `ItemSearchActor`, `RecipeSearchActor`, ... | no cache; DB + embedding via `EmbeddingActor` (Tempo: `embedDocument` p50 37 ms, p95 50 ms, n=11) |
| Recipes | `RecipeActor.get/ingredients` | memory (aggregate); `RecipeGroupsCollectionActor.ingredientUses` SQL |
| Tier lists | `TierListActor.get/items` | memory; `TierListsCollectionActor.list/entriesOf` SQL |
| Places / map | `PlaceActor.get` memory; `MapActor` | MapActor is non-entity: SQL |
| Friends / feed | `FriendsCollectionActor.*`, `UserActor.getProfile` | collection SQL; `getProfile` is **not** pure memory: `#profileFields` re-reads (user-actor.ts:599-604; aggregate comment :489 "mirrored rows ... `#snapshot()` reads those fresh") |
| Current user / session / JWT | not an actor | `me` is claims from the JWT, no actor call (api viewer.ts:1-8). JWT verified in api with cached JWKS (below). Session is better-auth `/get-session` on the actors host: **Postgres per call**, no `cookieCache`/`secondaryStorage` (grep auth.ts: only `session.create/update` hooks, :330-368) |

Reads do go through actors (api only talks to actors, via Dapr sidecar, api dapr.ts:1-60), not a separate query layer.

## 2. Invalidation and stale-read risks

- Write path: every write is `await this.tx(...)` then `await this.reload()` (actor-base.ts header: "~83 occurrences"),
  which re-runs `load()`. A failed reload marks the cache unusable and `onActorMethodPre` rebuilds before the next turn
  (actor-base.ts, `#cacheUnusable`). Good, deliberate.
- Cross-actor writes: the design avoids caching rows another actor writes (user-actor.ts:489; recipe-actor.ts:270;
  collection-actor-base.ts "unrepresentable"). Where a cached table can be written elsewhere, `CellarActor` self-heals:
  `onActorMethodPre` (cellar-actor.ts:1250-1275) compares row count and `max(updated_at)` with Postgres on **every turn**
  and reloads on a difference (a bottle moved in from another cellar). That is the only actor that does this.
- Stale risks I found:
  1. Any write that bypasses the owning actor (db:seed, migrations, manual SQL, a second actor host) leaves `ItemActor`,
     `UserActor`, `TierListActor`, `RecipeActor`, `PlaceActor` serving the old aggregate until idle eviction
     (`ACTOR_IDLE_TIMEOUT` default 10 m, config.ts:31). `CellarActor` is the exception for items, but **not** for
     `cellars`/`cellar_owners` (privacy, name, co-owners are only loaded at activate; the pre-turn check covers
     `cellar_items` only). Grep of writers (`insert/update/delete(cellars|cellarOwners)`) shows only cellar-actor.ts, so
     within the app this holds; the exposure is out-of-band writes. **Unconfirmed** for item tables outside item-actor:
     my grep for item/review/image writers found only item-actor/brand-actor/recipe-actor/item-arcs.ts; the brand-actor
     hits are the `brands` table, not `item_brands`.
  2. Dapr guarantees one live activation per id across hosts, but only if one placement view holds; a rolling deploy with
     two hosts briefly has two. No test of that found (**unconfirmed**).
  3. Client side: `staleTimes.dynamic: 30` plus `invalidatePages()` (`revalidatePath("/", "layout")`,
     lib/cache/invalidate-pages.ts) is what keeps the browser fresh; nothing server-side to invalidate because nothing is cached.
     Another viewer's change (a friend adds a bottle) shows after the 30 s window; unrelated to actors.

## 3. Turn-based concurrency, reentrancy, timeouts, cold cost

- Config (all read from files): `reentrancy: { enabled: false }` (services/actors/src/index.ts:119; infra/dapr/config.yaml
  feature `ActorReentrancy: false`, "Dapr deadlocks an actor called back inside its own turn"). Idle timeout 10 m, scan
  interval 30 s, drain ongoing call 20 s (config.ts:31-35, index.ts:112-116). Default actor-call timeout 15 s
  (contracts/src/actors.ts:109), per-method overrides on descriptors. DB pool max 20 (`packages/db/src/index.test.ts:39` pins
  `max: 20`, `connectionTimeoutMillis: 5000`; **unconfirmed** that the actors host's runtime pool equals that).
- Dapr runs one turn at a time per actor id. Reads are therefore serialized per id, behind writes and behind each other.
  Who is shared:
  - `ItemActor(itemId)`: shared by every viewer of that item; reads are in-memory (microseconds), so the queue is harmless
    except during a write turn (which does tx + `reload()` = 4 parallel queries, item-actor.ts:448-480).
  - `CellarActor(cellarId)`: every read holds the turn across **2 Postgres round trips** (pre-turn freshness query
    cellar-actor.ts:1257-1262, plus `friendshipsOf` in `cellarVisibility`, visibility.ts:139-152, called from
    `requireVisible` -> `canSee`). Public/popular cellars serialize on these.
  - `UserActor(userId)`: one per user; `getProfile`, `favoriteStates`, `wantToTryStates`, `favoriteCounts`, `aiCapabilities`
    all target the **viewer's** actor in one page render (Tempo counts: getProfile 122, favoriteStates 63, wantToTryStates 39,
    favoriteCounts 38 in the sample), so they queue behind each other and behind that user's writes. Each is short.
  - Collection actors keyed by viewer id (`viewerCollectionActorId(viewerId) = viewerId`, contracts/src/collections.ts:122):
    parallel section reads (`MINE/FRIENDS/DISCOVER`) on `/cellars` go to the same `CellarsCollectionActor(viewer)` and
    **serialize** (3 SQL statements back to back instead of concurrently).
  - Long writes on the same id (e.g. `TierListActor.generateInsights`, an AI call: max 5615 ms; `TierListActor.get` max 3567 ms
    in the Tempo sample, p50 1 ms) block that list's reads for the duration. Same for `ItemOnboardingActor.start` (120 s).
- Cold activation cost: `CellarActor` = 3 queries (cellar, owners, items; cellar-actor.ts:258-280); `ItemActor` = 1 + 4 parallel
  queries; `UserActor` = 1 + 8 parallel. At this dataset size each is a few ms. In Tempo the max of `CellarActor/get` is 34 ms and
  `ItemActor/get` 58 ms vs p50 2 ms, consistent with cold being roughly 10-30x warm, not 1000x. With a real library (hundreds of
  cellar_items per cellar) the `CellarActor` load grows linearly. **Unconfirmed at scale**; confirm by activating the biggest
  production cellar and timing `get`.
- Actor churn evidence: Prometheus (`dapr_runtime_actor_deactivated_total` equals `dapr_runtime_actor_rebalanced_total` for
  every actor type, e.g. CellarActor 130, BrandActor 242, FileActor 62) says activations in this lane are being drained by
  host restarts/rebalances, not by idle timeout; actors container was restarted 2 h ago. So warm-hit rates in a long-lived
  prod host are **not** measured here.

## 4. The api gateway

- JWT: `createRemoteJWKSet` with `cacheMaxAge` 10 min, `cooldownDuration` 30 s (auth/jwt.ts:167-170); EdDSA verify is local.
  No actor call, no Postgres per request. Cheap. Good.
- Batching: Pothos DataLoader plugin (schema/builder.ts:22). `Cellar` loadable batches ids into **parallel**
  `CellarActor.get` calls via `Promise.all` (schema/cellar.ts:536-547). Fine, but it is one sidecar HTTP hop per id; there is no
  batch actor method (no `getMany`).
- N+1 shape across actor calls: item cards resolve `get` + `images` + `myReview` + `brands` + `score` as separate actor calls per
  item (schema/item.ts:280, :373-388, :408, :451). Tempo (3 h window, 5,000 most-recent `CallActor/*` spans, so it is a sample,
  not all traffic): `ItemActor/get` n=1016, `images` 515, `myReview` 495, `brands` 423, `score` 350, `BrandActor/get` 303,
  `CellarActor/get` 197. A 20-item list is ~100 actor hops, each api-dapr -> actors-dapr -> host. All parallel (DataLoader/field
  resolution), so wall time is bounded by the slowest, but it is a lot of sidecar and Express work and connection pressure.
- Sequential awaits that could be parallel: none found in the api resolvers I read; the two fan-outs (cellar.ts:394, :539, :1095) use
  `Promise.all`. A second-stage cost: some item reads page (`allItemBrands/allItemCellars/allAddableCellars`) after the first query.
- Per-hop overhead: api talks to its own sidecar over HTTP (dapr.ts `sidecarBase`), sidecar to sidecar, then to the host. Dapr tracing
  `samplingRate: "1"` exports every span (infra/dapr/config.yaml; used by compose at docker-compose.yml:551,617; prod's config
  **unconfirmed**, docker-compose.prod.yml does not mention config.yaml in my grep).
- Latency measured (Tempo, sidecar span durations, last 3 h, 5,000-span cap, shared lane): ItemActor/get p50 2 / p95 20 ms; CellarActor/get
  p50 2 / p95 9; CellarsCollectionActor/list p50 5 / p95 17 (n=54), `openBottles` p50 8 / p95 19, `CellarActor/drinkSoon` p50 10 / p95 16,
  `RankingsActor/results` p50 7 / p95 17, `BudgetActor/reserveForModel` p50 12 / p95 25. No DB spans exist, so query counts per call
  are from source, not trace. No `pg_stat_statements` (extensions: plpgsql, citext, pg_trgm, pgcrypto, postgis, vector), so no
  per-statement numbers. Sidecar request count (cumulative): api sidecar POST 156,315; actors sidecar POST 1,939.

## 5. Client server-side data path

- Per-request client: `registerUrql(() => makeApiServerClient())` (urql-server.ts) gives one client per request (React `cache()`),
  document cache only, `cache: "no-store"` on every fetch (urql-server-client.ts:19-27). Identical queries in one render dedupe in
  that client (so `readStats()` called by both `CollectionLine` and `NewPersonGate`, home/sections.tsx:69,85, should be one HTTP
  request; **unconfirmed**, check api request log for one `SearchCollectionStats` per Home render).
- Token: `getApiToken` is `cache()`d per request and memoised across requests in-process for up to 60 s
  (`sharedTokenCache`, token-cache.ts, `MAX_CACHE_AGE_MS = 60_000`), keyed by a hash of the session cookie. Good: one `/token` per minute per session.
- Session: `getServerSession` is `cache()`d per request (auth-server.ts) so layout `ViewerGate` and page `getServerUser()` share one
  `/get-session`, **but not across requests**: each navigation/refresh costs one better-auth session lookup (Postgres; no cookieCache).
- Waterfalls and duplication:
  1. Home: `Today` awaits `getServerUser()` (page.tsx) before rendering anything; `NewPersonGate` then awaits `readStats()`
     before it renders `full`, so the Inbox/Continue/Nearby/Friends sections (each its own GraphQL request,
     home/sections.tsx:98,168,172,195,255,277) **start only after the stats request returns**. One avoidable serial hop on every
     Home render. Fix: start the sections' promises (or stats) at the top and pass them down, or render `full` optimistically.
  2. `/cellars`: 4 GraphQL requests in `Promise.all` (cellars/(list)/page.tsx): `ViewerQuery` just to get `me.id` plus 3 sections. The
     viewer id is already in the session the layout fetched (`getServerUser().id`), so `ViewerQuery` is a wasted request, and the 3
     sections serialize on the viewer's `CellarsCollectionActor` (section 3 above) and each fan out `CellarActor.get`.
  3. Item page: one big `ItemPageQuery` (`me`, `item`, `myCellars`, ...) plus conditional paging queries (load-item-page.ts:52); metadata
     and page share it via `cache()` (ItemPage.tsx:17). Good.
  4. Layout reads the session (`ViewerGate`) behind Suspense and pages read their own data, so no layout/page double fetch of the viewer
     beyond the `cache()`d session. `me` is requested again inside most page queries (cheap: claims only).
- `cache()` uses: auth-server.ts (3), ItemPage.tsx:17; only 4-5 sites. No `"use cache"` on user data (invalidate-pages.ts:15-19;
  `use cache` appears only in OG image routes under `app/share/`).

## 6. Ranked recommendations (impact vs effort) and what each means for front-end caching

| # | Change | Impact | Effort | Effect on front-end cache decisions |
|---|---|---|---|---|
| 1 | Remove the Home stats->sections waterfall (home/page.tsx, sections.tsx:85) and the `ViewerQuery` on `/cellars` (use `getServerUser().id`) | removes 1 serial hop on Home, 1 request on `/cellars` | S | none; pure win |
| 2 | Add `session.cookieCache` (better-auth) or short in-process session cache for `/get-session` (and keep `/token` 60 s cache) | one Postgres session read saved per page render | S-M (security: disabled-user check is done in hooks, auth.ts:330-368; short TTL ~30 s) | makes per-request rendering cheaper without touching data caching |
| 3 | Make `CellarActor.onActorMethodPre` cheaper: skip the freshness query when the turn is a read within N ms of last check, and read `friendshipsOf` once per request (pass friend ids in `Ctx` or cache per-viewer for seconds) | halves per-call queries on hottest actor; shortens serialized turns | M | keeps invalidation semantics; reads still correct |
| 4 | Batch actor methods for list cards (`ItemActor.card(id)` returning get+images+myReview+brands+score, or `getMany`) | ~5x fewer actor hops on item lists (100 -> 20 per 20 items) | M-L (contract + resolver change) | reduces the cost of an uncached render, weakening the case for server caching |
| 5 | Parallelize `/cellars` sections server-side (one `list` returning all three sections) or key by `(viewer, section)` | removes 3-way serialization on `CellarsCollectionActor(viewer)` | S-M | none |
| 6 | Short server-side caching for non-viewer-specific data only (reference data, public item/brand pages, OG images) with `use cache` + tags | saves api+actor round trips for anonymous-ish reads | M | safe because those rows are the same for all viewers; **not** safe for anything built from `canSee` (cellars, friends, my reviews) unless keyed per viewer |
| 7 | Per-viewer `use cache` with tags (`cacheTag(viewerId)`, `updateTag` in server actions, plus friend-driven changes with `revalidateTag` timeouts of 30-60 s) for Home sections and `/cellars` | highest for page-render time (skips 7+ requests per Home) | L | **correctness caveat**: actors only invalidate their own writes; a friend's change (new bottle, review, friendship) has no signal for another viewer's cache, so staleness = TTL, the same as today's `staleTimes.dynamic: 30`. Acceptable only with short `cacheLife` (<= 30-60 s) and an `updateTag` call on the viewer's own writes |
| 8 | Ensure tracing sample rate is not 1.0 in prod; measure real warm-hit rate before investing in 6/7 (prod activation churn is unmeasured) | removes per-span export cost | S | informs 7 |

Bottom line for the front-end work: the actor layer does **not** make per-request rendering free, and it provides no cross-request cache
the client can lean on. Actor reads are cheap enough (low ms) that `use cache` is a secondary lever to #1-#5; where it is added it must
be viewer-keyed or limited to viewer-independent data, and its TTL should match the 30 s `staleTimes` window already accepted.

## Checklist

- [x] 1 actors with in-memory state, per read path (covered; scale of cold cost unconfirmed)
- [x] 2 invalidation and stale risks (covered; item-table out-of-actor writers and two-host overlap unconfirmed)
- [x] 3 concurrency, reentrancy, timeouts, cold cost (covered from config and source; real cold cost at scale unconfirmed)
- [x] 4 api gateway (JWT, DataLoader, N+1, awaits; prod Dapr config unconfirmed)
- [x] 5 client server data path (covered; `readStats` dedupe unconfirmed)
- [x] 6 ranked recommendations (covered)
- Measurement: Tempo spans (5,000-span sample, 3 h), Prometheus actor metrics, Postgres sizing; **not** covered: pg_stat_statements
  (not installed), end-to-end GraphQL timing (needs a signed-in session; would write a session row, so not done), per-request
  actor-call counts per page (traces are rooted at sidecar spans; api GraphQL spans are not linked).
- Counts: 6/6 questions answered; 0 files edited outside this report; 0 services touched.
