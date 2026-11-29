# Database performance audit, 2026-11-29

Read-only. Tree: `git rev-parse --short HEAD` = 1f9bcb11 in `.../worktrees/cache-components`; `git status --porcelain` showed staged edits by other agents (services/client/next.config.mjs, home page.tsx, add/(index)/page.tsx, ...), none in services/actors or packages/db. Lane: shared (`cellar-stack-postgres-1`), PG 18.7, shared_buffers 128MB, work_mem 4MB, random_page_cost 4, no shared_preload_libraries (pg_stat_statements NOT available; not enabled). Shell Node v24.14.0 (only psql used). Load average 5.40/3.58/3.00. Data is tiny: 63 cellar_items, 196 item_reviews, 22 cellars, 56 wines, 398 teas. **Production volumes are not available**; every timing below is a plan-shape signal, not a latency claim.

## Checklist
1. Hot read paths (SQL, round trips, N+1, over-fetch, LIMIT, OFFSET): cellars list, cellar items, item detail, home, universal search: covered. Recipes, tier lists/rankings, map/places, favorites, recap, friends collection, taste, check-ins collection: **NOT covered** (unconfirmed; confirm by reading the matching `services/actors/src/actors/*-actor.ts` and running the same EXPLAIN pass).
2. Index coverage, missing/unused/duplicate, policy index-friendliness: covered for the paths above; duplicate scan not run (unconfirmed: query pg_index for identical indkey/indclass).
3. Pool/timeouts/prepared/transactions: covered.
4. Live checks: extensions, preload, seq-scan counts, unused indexes, four EXPLAIN ANALYZE: covered. Vector/HNSW and postgis plans not run.
5. Ranked recommendations: covered.

## 1. Read paths

**Architecture facts.** services/actors is the only Postgres client (`services/actors/src/lib/db.ts`, lazy `actorDb()`). Each request is actor calls, not one SQL statement; the API fans out one actor call per key through dataloaders (`services/api/src/schema/item.ts:89` `loadItems`, `schema/cellar.ts:535` `loadCellars`, `schema/reverse-edges.ts:502`). So "round trips" is multiplied by list length.

- **Cellars list** (`actors/cellars-collection-actor.ts`, `#read` ~608-640): keyset `(sort_key,id)` via `lib/collection-sql.ts` (good, no OFFSET). Costs: `ACTIVITY_JOIN` is a lateral aggregate over cellar_items and check_ins for every visible cellar when sorting by activity (cannot use LIMIT early); `paged()` (`lib/collection-actor-base.ts:262-286`) runs `count(*)` over the whole scope on every page (`#count` ~344); friendships fetched twice per page (`lib/visibility.ts` `friendshipsOf`); `stats` is 2 sequential queries; `openBottles` is read + count + a follow-up `select * from cellar_items where id in (...)`.
- **Cellar items** (`actors/cellar-actor.ts`): `loadAggregate` 264-287 = 3 queries, `select *` of every cellar_item, no LIMIT; `items` 304-318 and `itemGroups` ~449-480 page **in memory** with `offsetPage` (OFFSET semantics on a whole-cellar load). `#checkInsFor` 1411-1431 no LIMIT. `canSee` ~1187 issues a friends query per call; `onActorMethodPre` ~1230-1255 runs a freshness count/max(updated_at) query on every turn. Names for search via `lib/cellar-search.ts` `nameScores` and `lib/item-names.ts`: one query per item type, parallel.
- **Item detail** (`actors/item-actor.ts`): `loadAggregate` 432-486 = item row, then parallel `select *` on images, ALL reviews, brands, vector metadata; no LIMIT on reviews/images. Reads 563-700 re-derive score/friendsScore/friendsReviews from the loaded reviews, but `#friendsNewestReviews` calls `friendshipsOf` again. Filters by `wine_id`/`beer_id`/`spirit_id`/`coffee_id` (see index gap below).
- **Home** (`services/client/src/app/(authenticated)/(home)/page.tsx`, `components/home/queries.ts`): `HomeContinue` asks `openBottles(first:12)`, `HomeInbox` asks `openBottles(first:100)` plus `aiJobs(first:30)`; `HomeAiJobs` repeats `aiJobs(first:30)`. Two overlapping openBottles scans and a duplicate aiJobs query per load; one `first:100` call could serve both (slice client side).
- **Universal search** (`actors/item-search-actor.ts` #search 243-385, #lexicalRows 419-463): vector arm is `order by v.vector <=> q limit k` in a MATERIALIZED CTE (correct HNSW shape, documented at ~318); lexical arm is `union all` of one `strict_word_similarity ... <<%` select per type, then `order by score limit`. Both run in one transaction (`withHnswScan`, plus `set_config` for the trigram threshold). Bounded by `requireLimit` / `ITEM_SEARCH_RESULT_CAP`; name-only path not cached. The vector arm joins up to 6 item tables by id (PK, fine). No OFFSET.

## 2. Indexes

**Missing (confirmed in baseline, not drift): wine/beer/spirit/coffee FK columns have no index** on `cellar_items`, `item_reviews`, `item_image`; sake and tea have them (`packages/db/baseline/schema.sql:2954-2968,3087-3115`, `packages/db/src/schema/tables.ts:194-206`; `target-indexes.test.ts` makes declared == built). Live proof: `explain (analyze,buffers)` with seqscan disabled on `cellar_items where wine_id=...` still Seq Scan ("Disabled: true", no index exists to choose), same for `item_reviews`. `cellar_items` already has 99,863 seq scans vs 6,299 idx scans (live `pg_stat_user_tables`); that is mostly this gap plus per-cellar scans. 91 FK columns overall have no leading index (scratch list `/private/tmp/claude-501/dbaudit-fk-noindex.txt`; may be lost on cleanup, regenerate from pg_constraint/pg_index).
- Trigram: GIN `gin_trgm_ops` exists on wines, beers, spirits, coffees, teas, sakes `name`, brands.name, places.name and locality, plus places compact-name expression (`schema.sql:2916-3355`; live pg_indexes). Live plan for `'cab' <<% name` on wines: Bitmap Index Scan on idx_wines_name_trgm, 1.2 ms. OK. Note a seq scan counted 14,583 on teas (398 rows) is planner choice at small size.
- Friends: `friends_pkey (user_id, ...)` + `idx_friends_friend_user (friend_id)`; the `user_id=$1 OR friend_id=$1` query plans as BitmapOr over both (0.016 ms). Index-friendly. friends has 110,946 seq scans vs 79,328 index scans: read per call, tiny table so seq wins; will flip to indexes at scale.
- Visibility: policy clause is `created_by_id = me OR visibility='PUBLIC' OR (visibility='FRIENDS' AND created_by_id = any('{...}'::uuid[]))` with an inlined uuid-array literal (`collection-sql.ts` `uuidArray`, `visibility-sql.ts`). OR across three arms cannot use one btree; fine now, **unconfirmed at scale** (needs partial/composite indexes on `(created_by_id)` and `(visibility)`; confirm with EXPLAIN on a production-sized clone). The literal gives each distinct friend set a distinct statement text (plan cache churn, no server-named prepared statements anyway). `cellar-ownership.ts` `cellarOwnedBySql` is OR + `exists` on cellar_owners.
- Unused (idx_scan=0, non-pk): 93 on the live lane; largest are the trigram/places ones above (teas 200 kB, brands 80 kB, ...). Meaningless at this data size and a stats window of one lane; do not drop any from this evidence. **Duplicates: not checked.**
- Vector/ANN: `item_vectors_vector_hnsw_idx` (halfvec cosine) is the only shape used (`lib/hnsw.ts`). PostGIS GiST on places not EXPLAINed (unconfirmed).

## 3. Pool, timeouts, transactions
`packages/db/src/index.ts:104-139`: pg.Pool max 20, connectionTimeoutMillis 5000, statement_timeout 30000, idle_in_transaction_session_timeout 60000, keepAlive, application_name `cellar-actors`; no `query_timeout`; no server-named prepared statements (the extended protocol unnamed statement is used). `max_connections` 100 is documented in the same comment. Reads are not wrapped in transactions except search (`withHnswScan`, lexical `set_config`); `tx()` in `lib/actor-base.ts` wraps writes only. 30 s is long for an interactive read path; one pool for all actors means 20 concurrent slow reads starve everything (5 s then error).

## 4. Live lane measurements (tree and load above)
EXPLAIN (ANALYZE, BUFFERS) inside `BEGIN READ ONLY` ... `ROLLBACK`, user test@test.com = 760a436d-..., wine 79a67bbf-...:
- cellar_items by wine_id: Seq Scan, 3 buffers hit, 0.024 ms (61 rows removed).
- item_reviews by wine_id: Seq Scan, 5 buffers, 0.017 ms (192 removed).
- friends OR: BitmapOr, 3 buffers, 0.016 ms.
- wines trigram: Bitmap Index Scan, 1.184 ms (cold read=3).
These prove plan shape only; at 63 rows a seq scan is correct.

## 5. Ranked recommendations (impact vs effort)
1. **Add btree indexes on wine_id/beer_id/spirit_id/coffee_id for cellar_items, item_reviews, item_image** (mirror the sake/tea ones; 12 indexes, Drizzle `tables.ts` + a hand migration `CREATE INDEX CONCURRENTLY`; `target-indexes.test.ts` must be updated). High impact, low effort. Risk: write amplification on cellar_items (small); CONCURRENTLY cannot run in a transaction, so the migration runner must support it (check `packages/db/src/migrate/cli.ts`).
2. **Read friendships once per request and pass them down** (cellar list reads them twice per page, plus per `canSee`, plus `#friendsNewestReviews`). High, medium effort; risk: staleness inside one turn (acceptable).
3. **Stop the per-page `count(*)`** in `paged()`: return a lower-bound/`hasMore` flag (as search does with `totalIsLowerBound`) or cache the count per scope. Medium-high, medium; changes the API contract if clients render totals.
4. **Home: collapse `openBottles(first:12)` and `first:100` into one call; remove duplicate `aiJobs(first:30)`** (`components/home/queries.ts`). Medium, low; pure client change.
5. **Bound the aggregate loads**: ItemActor reviews/images and CellarActor `loadAggregate` have no LIMIT; push paging into SQL (keyset) or cap. High at scale, high effort.
6. **Cellars activity sort**: precompute last-activity on cellars (trigger/column) instead of the lateral over cellar_items+check_ins. High at scale, medium-high effort; risk: denormalised data drift.
7. Index the visibility predicate (partial indexes `where visibility='PUBLIC'`, composite `(created_by_id, visibility)`) only after EXPLAIN on a production-sized clone. Unconfirmed benefit.
8. Pool: split a small read pool or lower `statement_timeout` for reads (e.g. 5-10 s); add `query_timeout`. Low effort, some risk of timing out genuinely slow admin work.
9. Enable pg_stat_statements on the lane (needs `shared_preload_libraries` and restart; not done here) to replace guesses with measured top queries.

## Counts
Paths covered 5 of 13 named; uncovered 8 (recipes, tier lists/rankings, map/places, favorites, recap, friends collection, taste, check-ins collection). EXPLAINs run 4. Findings 9 recommendations; confirmed index gaps 12 (4 types x 3 tables); FK columns unindexed 91; unused indexes on live lane 93 (not actionable).
