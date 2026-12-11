#!/usr/bin/env bash
# Loads places into THIS worktree's stack, for map performance runs (mapperf P4).
#
#   scripts/perf/load-places.sh <dump.tsv.gz>            a places dump (COPY text, every column of
#                                                       public.places in table order, gzipped)
#   scripts/perf/load-places.sh --synthetic <n> [--seed <s>]
#                                                       n city-heavy places, the same n and seed
#                                                       always giving the same rows
#   options:  --host <h>   must be 127.0.0.1 (the default); anything else is refused
#             --port <p>   must be this worktree's Postgres port (the default, from
#                          `scripts/stack/stack.sh env`); the shared lane's 5433 is refused
#             --no-index   skip the map index rebuild after the load
#             --index-only load nothing, only rebuild the map index and wait for it
#             --dry-run    check the target and print what would run, load nothing
#
# It never connects to anything but this worktree's own Postgres container, through `docker exec`,
# after checking that the container publishes 5432 on 127.0.0.1:<port>. Production is read-only
# for this work (mapperf L8) and the shared lane is everyone's (AGENTS.md § Dev environment).
#
# The load: stage the dump in an unlogged table, drop the places indexes that back no constraint,
# disable the user triggers (the dump already carries search_text and updated_at), insert with an
# explicit column list (places has a generated column, primary_category), re-enable the triggers,
# rebuild the indexes, VACUUM ANALYZE, then rebuild the map's cluster index (MapIndexActor.rebuild)
# and wait until it is ready. Before the load it checks the Docker VM disk has room for the load
# and for the rebuild's shadow copy (6 GB at production scale; LOAD_PLACES_REBUILD_FREE_GB).
#
# Environment, for tests: LOAD_PLACES_STACK_ENV names a file to read the stack's `export X=Y`
# lines from instead of running `scripts/stack/stack.sh env`; DOCKER names the docker binary.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOCKER="${DOCKER:-docker}"
SHARED_LANE_PG_PORT=5433

die() { printf 'load-places: %s\n' "$*" >&2; exit 2; }
say() { printf 'load-places: %s\n' "$*" >&2; }

usage() { sed -n '2,28p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

host=127.0.0.1
port=""
dump=""
synthetic=""
seed=1
index=1
index_only=0
dry=0
while [ $# -gt 0 ]; do
  case "$1" in
    -h | --help) usage; exit 0 ;;
    --host) host="${2:-}"; shift 2 ;;
    --port) port="${2:-}"; shift 2 ;;
    --synthetic) synthetic="${2:-}"; shift 2 ;;
    --seed) seed="${2:-}"; shift 2 ;;
    --no-index) index=0; shift ;;
    --index-only) index_only=1; shift ;;
    --dry-run) dry=1; shift ;;
    -*) die "unknown option $1 (--help)" ;;
    *) [ -z "$dump" ] || die "one dump at a time"; dump="$1"; shift ;;
  esac
done

# --- what to load -------------------------------------------------------------------------------
if [ "$index_only" = 1 ]; then
  [ -z "$dump$synthetic" ] || die "--index-only loads nothing: drop the dump or --synthetic"
  [ "$index" = 1 ] || die "--index-only and --no-index together do nothing"
elif [ -n "$synthetic" ]; then
  [ -z "$dump" ] || die "give a dump or --synthetic, not both"
  [[ "$synthetic" =~ ^[1-9][0-9]*$ ]] || die "--synthetic takes a positive count"
  [[ "$seed" =~ ^[0-9]+$ ]] || die "--seed takes a whole number"
else
  [ -n "$dump" ] || die "give a dump file or --synthetic <n> (--help)"
  [ -f "$dump" ] || die "no such file: $dump"
fi

# --- where: this worktree's stack, on 127.0.0.1, nothing else ------------------------------------
[ "$host" = "127.0.0.1" ] || die "refusing host $host: only 127.0.0.1, this worktree's own stack"

if [ -n "${LOAD_PLACES_STACK_ENV:-}" ]; then
  stack_env="$(cat "$LOAD_PLACES_STACK_ENV")"
else
  stack_env="$("$ROOT/scripts/stack/stack.sh" env)"
fi
env_get() { printf '%s\n' "$stack_env" | sed -n "s/^export $1=//p" | head -1; }
own_port="$(env_get POSTGRES_PORT)"
project="$(env_get COMPOSE_PROJECT_NAME)"
sidecar_port="$(env_get ACTORS_DAPR_HTTP_PORT)"
[ -n "$own_port" ] && [ -n "$project" ] || die "could not read this worktree's stack ports"
[ "$project" != "cellar-stack" ] || die "refusing the shared lane (cellar-stack)"
[ -n "$port" ] || port="$own_port"
[ "$port" != "$SHARED_LANE_PG_PORT" ] || die "refusing port $port: that is the shared lane"
[ "$port" = "$own_port" ] || die "refusing port $port: this worktree's Postgres is $own_port (bun run dev:ports)"

container="${project}-postgres-1"
published="$("$DOCKER" port "$container" 5432/tcp 2>/dev/null || true)"
printf '%s\n' "$published" | grep -qx "127.0.0.1:$port" ||
  die "refusing: $container does not publish 5432 on 127.0.0.1:$port (got: ${published:-nothing}); is this worktree's stack up? (bun run dev:up)"

say "target $container (127.0.0.1:$port)"
if [ "$dry" = 1 ]; then
  if [ "$index_only" = 1 ]; then say "dry run: would rebuild the map index only"
  elif [ -n "$synthetic" ]; then say "dry run: would load $synthetic synthetic places (seed $seed)"
  else say "dry run: would load $dump"; fi
  [ "$index" = 1 ] && say "dry run: would rebuild the map index" || say "dry run: --no-index"
  exit 0
fi

psql() { "$DOCKER" exec -i "$container" psql -U cellar -d cellar -X -q -v ON_ERROR_STOP=1 "$@"; }

# The map's cluster index (mapperf P1, L14): MapIndexActor.rebuild over the actor host's own
# sidecar with a `system` ctx, as scripts/operator.ts invokes privileged methods. It answers at
# once ("started", or "running" when a build is already going, such as the boot watchdog's);
# `status` is polled until no build runs, and the index is ready when map_index_state says so and
# map_clusters holds its z=0 row. 7.17M places built in 352-367 s on a quiet machine and took up
# to 40 minutes under load, hence the long default timeout.
rebuild_index() {
  [ -n "$sidecar_port" ] || die "no ACTORS_DAPR_HTTP_PORT in the stack env; rerun with --no-index"
  need_free "$REBUILD_FREE_BYTES" "the index rebuild's shadow copy"
  local token actor ctx started status deadline ready
  token="${DAPR_API_TOKEN:-cellar-dev-dapr-api-token}"
  actor="http://127.0.0.1:$sidecar_port/v1.0/actors/MapIndexActor/singleton/method"
  ctx='{"viewerId":null,"kind":"system","requestId":"load-places"}'
  say "rebuilding the map index (MapIndexActor.rebuild)"
  started="$(curl -sS --fail-with-body -X POST -H "dapr-api-token: $token" \
    -H 'content-type: application/json' -d "[$ctx,{}]" "$actor/rebuild")" ||
    die "MapIndexActor.rebuild failed: $started (is the actor host up? bun run dev:status)"
  say "rebuild: $started"
  deadline=$((SECONDS + ${LOAD_PLACES_INDEX_TIMEOUT_S:-5400}))
  while :; do
    status="$(curl -sS --fail-with-body -X POST -H "dapr-api-token: $token" \
      -H 'content-type: application/json' -d "[$ctx]" "$actor/status")" ||
      die "MapIndexActor.status failed: $status"
    case "$status" in *'"building":false'*) break ;; esac
    [ "$SECONDS" -lt "$deadline" ] || die "map index still building after the timeout: $status"
    sleep 15
  done
  ready="$(psql -Atc "select (select status from public.map_index_state where id = 1) = 'ready'
                       and exists (select 1 from public.map_clusters where z = 0)")"
  [ "$ready" = "t" ] || die "the build ended but the index is not ready (no z=0 row): $status"
  say "map index ready: $status"
}

# Free bytes on the Docker VM's disk, where Postgres keeps its data.
free_bytes() {
  "$DOCKER" exec "$container" df -P -B1 /var/lib/postgresql/data | awk 'NR == 2 { print $4 }'
}
need_free() {
  local have
  have="$(free_bytes)"
  [[ "$have" =~ ^[0-9]+$ ]] || die "could not read free disk in $container"
  [ "$have" -ge "$1" ] ||
    die "$2 needs $(($1 / 1073741824)) GB free on the Docker VM disk; it has $((have / 1073741824)) GB (docker system df; prune, or grow the VM disk)"
}
REBUILD_FREE_BYTES=$(( ${LOAD_PLACES_REBUILD_FREE_GB:-6} * 1073741824 ))

if [ "$index_only" = 1 ]; then rebuild_index; exit 0; fi

# The load's own room: a dump grows about 5x its gzip size once indexed, and the staging table
# holds another copy until the insert ends, so 9x at the peak; a synthetic row about 1 kB. Plus
# the rebuild's shadow copy after it, unless --no-index.
if [ -n "$synthetic" ]; then load_bytes=$((synthetic * 1024))
else load_bytes=$(( $(wc -c < "$dump") * 9 )); fi
[ "$index" = 1 ] && load_bytes=$((load_bytes + REBUILD_FREE_BYTES))
need_free "$load_bytes" "this load"

before="$(psql -Atc 'select count(*) from public.places')"
say "places before: $before"

# Indexes that back no constraint: these are dropped around the insert and rebuilt after.
index_defs="$(psql -At <<'SQL'
select indexdef || ';'
  from pg_indexes i
 where i.schemaname = 'public' and i.tablename = 'places'
   and not exists (select 1 from pg_constraint c
                    where c.conindid = format('%I.%I', i.schemaname, i.indexname)::regclass);
SQL
)"
drop_indexes="$(printf '%s\n' "$index_defs" |
  sed -nE 's/^CREATE (UNIQUE )?INDEX ([A-Za-z0-9_]+) ON .*/drop index if exists public.\2;/p')"

# Every column the insert may write: not generated, not dropped, in table order.
cols="$(psql -Atc "select string_agg(quote_ident(attname), ',' order by attnum)
                     from pg_attribute
                    where attrelid = 'public.places'::regclass and attnum > 0
                      and not attisdropped and attgenerated = ''")"

if [ -n "$synthetic" ]; then
  say "generating $synthetic synthetic places (seed $seed)"
  # City-heavy: 85 % around twelve metros (Box-Muller normal, each metro's spread in degrees),
  # weighted; 15 % a long tail over the inhabited latitudes. One process, no parallel workers,
  # one setseed: the same n and seed give the same rows, ids included (md5 of seed and row).
  psql <<SQL
begin;
set local max_parallel_workers_per_gather = 0;
$drop_indexes
\\o /dev/null
select setseed(($seed % 1000003) / 1000003.0);
\\o
with metro(name, lng, lat, spread, weight) as (values
  ('chicago', -87.6298, 41.8781, 0.25, 14), ('milwaukee', -87.9065, 43.0389, 0.12, 6),
  ('tokyo', 139.6917, 35.6895, 0.30, 18), ('new york', -73.9857, 40.7484, 0.25, 14),
  ('london', -0.1276, 51.5072, 0.22, 10), ('paris', 2.3522, 48.8566, 0.15, 8),
  ('los angeles', -118.2437, 34.0522, 0.35, 10), ('osaka', 135.5023, 34.6937, 0.18, 6),
  ('berlin', 13.4050, 52.5200, 0.15, 4), ('sao paulo', -46.6333, -23.5505, 0.25, 4),
  ('sydney', 151.2093, -33.8688, 0.25, 3), ('madison', -89.4012, 43.0731, 0.08, 3)),
cum as (select *, sum(weight) over (order by name)::float8 / sum(weight) over () as hi,
               (sum(weight) over (order by name) - weight)::float8 / sum(weight) over () as lo
          from metro),
draw as (select i, random() as pick, random() as which, 1 - random() as u1, random() as u2,
                random() as tail_lng, random() as tail_lat, random() as cat, random() as conf
           from generate_series(1, $synthetic) as i),
placed as (
  select d.i, d.cat, d.conf,
         case when d.pick < 0.85
              then m.lng + m.spread * sqrt(-2 * ln(d.u1)) * cos(2 * pi() * d.u2)
              else -180 + 360 * d.tail_lng end as lng,
         case when d.pick < 0.85
              then m.lat + m.spread * sqrt(-2 * ln(d.u1)) * sin(2 * pi() * d.u2)
              else -45 + 110 * d.tail_lat end as lat
    from draw d
    left join cum m on d.pick < 0.85 and d.which >= m.lo and d.which < m.hi)
insert into public.places (id, name, display_name, categories, confidence, location, source,
                           review_status, is_active, is_verified, first_cached_reason)
select md5('synthetic-places:$seed:' || i)::uuid,
       'Synthetic place ' || i, 'Synthetic place ' || i,
       case floor(cat * 9)::int
         when 0 then array['restaurant'] when 1 then array['bar']
         when 2 then array['cafe', 'coffee_shop'] when 3 then array['pub', 'bar']
         when 4 then array['brewery', 'bar'] when 5 then array['wine_bar', 'bar']
         when 6 then array['liquor_store'] when 7 then array['japanese_restaurant', 'restaurant']
         else array['hotel'] end,
       round((0.5 + conf / 2)::numeric, 2),
       st_setsrid(st_makepoint(greatest(-179.999, least(179.999, lng)),
                               greatest(-84.9, least(84.9, lat))), 4326)::geography,
       'overture', 'approved', true, false, 'mapperf_synthetic'
  from placed
on conflict do nothing;
commit;
SQL
else
  say "staging $dump"
  psql -c 'drop table if exists public.perf_places_stage' \
       -c 'create unlogged table public.perf_places_stage (like public.places)'
  gzip -dc "$dump" | psql -c 'copy public.perf_places_stage from stdin'
  say "staged $(psql -Atc 'select count(*) from public.perf_places_stage') rows; inserting"
  psql <<SQL
begin;
$drop_indexes
alter table public.places disable trigger user;
insert into public.places ($cols) select $cols from public.perf_places_stage on conflict do nothing;
alter table public.places enable trigger user;
commit;
drop table public.perf_places_stage;
SQL
fi

say "rebuilding $(printf '%s\n' "$index_defs" | grep -c . || true) places indexes"
printf "set maintenance_work_mem = '1GB';\n%s\n" "$index_defs" | psql
psql -c 'vacuum analyze public.places'
after="$(psql -Atc 'select count(*) from public.places')"
say "places after: $after (+$((after - before)))"

if [ "$index" = 0 ]; then
  say "--no-index: the map's cluster index was not rebuilt; tiles take the live path until it is"
  exit 0
fi

rebuild_index
