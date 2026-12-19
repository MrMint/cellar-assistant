/**
 * The map's cluster index (mapperf P1, rulings L2, L3, L13, L14): build it,
 * keep it current, and the one tie-break the build and the tiles share.
 *
 * ## The rule
 *
 * At zoom z (0..{@link INDEX_MAX_ZOOM}, ruling L17: from z13 tiles carry raw
 * points), two marks fold when their centres are less than
 * `clusterRadiusPxAt(z)` apart on a {@link MAP_TILE_PX}-px tile: big when
 * zoomed out, thinning toward z12. Zoom 12's items are the places of
 * `map_points`; zoom z's items are
 * zoom z+1's marks. Items are visited best first ({@link clusterOrderSql}; a
 * mark ranks by its best place) and an unvisited item claims every unvisited
 * item within the radius. The mark sits at the weighted mean of its places
 * (EPSG:3857) and counts `n`, and by kind `kinds` (L18: `MAP_KINDS` order, the
 * rest last).
 *
 * Its best place (`best_id`, the name a small cluster shows) is its top-rated
 * place (rating, then rating count, then id; name order is not used), and when
 * none of its places is rated, the place nearest its centre (then id). Its
 * `area` is the district (`places.locality`) at least {@link AREA_SHARE} of its
 * places share, when there is one.
 *
 * That is supercluster's rule, kept pure (ruling L15): seeds (the item that
 * founds a mark) are never nearer than the radius, but the mean drifts toward
 * whatever the claim took in, so two marks may sit nearer than r (never nearer
 * than about r/2). Every place is drawn once, as a pin or in one count (L3).
 *
 * ## Exact, bounded, deterministic
 *
 * The build holds the places as typed arrays (about 60 bytes a place at peak,
 * so ~0.5 GB for prod's 7.17M) and a uniform grid per zoom (counting sorts, no
 * hashing), writes each zoom as soon as its parents are known, into shadow
 * tables, and swaps them in in one transaction. The input order is the SQL
 * tie-break and every pass is a fixed loop over it, so the same `map_points`
 * gives the same rows.
 *
 * ## Incremental upkeep (P1 "Change")
 *
 * {@link applyPlacesChanged} never moves an existing mark: a place that leaves
 * takes one off `n` all the way up its chain (a mark at 0 is deleted), and one
 * that arrives joins the nearest mark within the radius at each zoom, or
 * becomes its own mark there and goes on up. Nothing moves and a new mark is
 * only made where no mark is within the radius, so a change never brings two
 * marks nearer than the build left them; the marks' positions drift from their means until
 * the nightly rebuild re-normalises them, and counts never drift at all.
 *
 * Every write here takes {@link lockMapIndex}, the swap included, so an update
 * and a swap never interleave; ids an update applies while a build runs are
 * also recorded in `map_index_pending` and re-applied to the shadow before the
 * swap, because the build's snapshot predates them.
 *
 * Owner: `MapIndexActor` (`../actors/map-index-actor.ts`). Nothing else
 * writes these tables.
 */
import { randomUUID } from "node:crypto";
import {
  clusterRadiusPxAt,
  MAP_KINDS,
  MAP_TILE_PX,
  MARKS_CLUSTER_MAX_ZOOM,
  mapKindSlotOf,
  project3857,
  tileOf3857,
  WEB_MERCATOR_HALF_WORLD,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import type { DbOrTx, Tx } from "./db.ts";
import { withStatementTimeout } from "./statement-timeout.ts";

/**
 * The deepest zoom the index holds (contracts `MARKS_CLUSTER_MAX_ZOOM`, L17);
 * a place's leaf is its mark here.
 */
export const INDEX_MAX_ZOOM = MARKS_CLUSTER_MAX_ZOOM;

const R = WEB_MERCATOR_HALF_WORLD;

/** Slots in `kinds`: one per `MAP_KINDS`, then the rest. */
export const KIND_SLOTS = MAP_KINDS.length + 1;

/** The slot a place of primary category `category` is counted in (contracts). */
export const kindSlotOf = mapKindSlotOf;

/** A mark's `area` is the district at least this share of its places share. */
export const AREA_SHARE = 0.9;

/** The radius at zoom `z`, in EPSG:3857 metres. */
export const radius3857 = (z: number): number =>
  (clusterRadiusPxAt(z) * 2 * R) / (MAP_TILE_PX * 2 ** z);

/**
 * The tie-break over a row with `rating`, `rating_count` and `id`
 * (`map_points`' columns): rating desc nulls last, rating count desc, id.
 * Name order is not used (F-1, C-6): it would depend on the collation. A mark
 * ranks by its best place. The build orders its input by it.
 */
export const clusterOrderFor = (alias: string): SQL => {
  const a = sql.raw(alias === "" ? "" : `${alias}.`);
  return sql`${a}rating desc nulls last, ${a}rating_count desc, ${a}id asc`;
};

/** {@link clusterOrderFor} over unqualified columns. */
export const clusterOrderSql: SQL = clusterOrderFor("");

/* -------------------------------------------------------------------------- */
/* The clustering, in memory                                                   */
/* -------------------------------------------------------------------------- */

/**
 * One zoom's items or marks, best first: position sums (`sx`, `sy`; a mark's
 * centre is `sx / n`), place count, the rank of its best-ranked place, and its
 * places by kind: `kinds` ({@link KIND_SLOTS} a mark) for marks, or `kind`
 * (one slot a place) for the places themselves.
 */
export type Level = {
  readonly count: number;
  readonly sx: Float64Array;
  readonly sy: Float64Array;
  readonly n: Int32Array;
  readonly best: Int32Array;
  readonly kinds?: Int32Array;
  readonly kind?: Uint8Array;
};

/**
 * A uniform grid over points, cell at least the query radius, so every point
 * within the radius of a query lies in the 3×3 cells around it. Built with two
 * counting sorts (by column, then stably by row); a lookup binary-searches the
 * sorted cell keys.
 */
class Grid {
  readonly #order: Uint32Array;
  readonly #keys: Float64Array;
  readonly #cell: number;
  readonly #cells: number;

  constructor(
    count: number,
    xOf: (i: number) => number,
    yOf: (i: number) => number,
    include: (i: number) => boolean,
    cell: number,
  ) {
    this.#cell = cell;
    this.#cells = Math.max(1, Math.ceil((2 * R) / cell));
    const cells = this.#cells;
    const col = (i: number) =>
      Math.min(cells - 1, Math.max(0, Math.floor((xOf(i) + R) / cell)));
    const row = (i: number) =>
      Math.min(cells - 1, Math.max(0, Math.floor((yOf(i) + R) / cell)));

    let size = 0;
    for (let i = 0; i < count; i += 1) if (include(i)) size += 1;
    const counts = new Uint32Array(cells + 1);
    const byCol = new Uint32Array(size);
    const bump = (k: number) => {
      counts[k] = (counts[k] ?? 0) + 1;
    };
    for (let i = 0; i < count; i += 1) if (include(i)) bump(col(i) + 1);
    for (let c = 0; c < cells; c += 1) {
      counts[c + 1] = (counts[c + 1] ?? 0) + (counts[c] ?? 0);
    }
    for (let i = 0; i < count; i += 1) {
      if (!include(i)) continue;
      const c = col(i);
      byCol[counts[c] ?? 0] = i;
      counts[c] = (counts[c] ?? 0) + 1;
    }
    counts.fill(0);
    for (let k = 0; k < size; k += 1) bump(row(byCol[k] ?? 0) + 1);
    for (let c = 0; c < cells; c += 1) {
      counts[c + 1] = (counts[c + 1] ?? 0) + (counts[c] ?? 0);
    }
    const order = new Uint32Array(size);
    for (let k = 0; k < size; k += 1) {
      const i = byCol[k] ?? 0;
      const r = row(i);
      order[counts[r] ?? 0] = i;
      counts[r] = (counts[r] ?? 0) + 1;
    }
    const keys = new Float64Array(size);
    for (let k = 0; k < size; k += 1) {
      const i = order[k] ?? 0;
      keys[k] = row(i) * cells + col(i);
    }
    this.#order = order;
    this.#keys = keys;
  }

  /** Calls `visit` for every point in the 3×3 cells around (x, y). */
  near(x: number, y: number, visit: (i: number) => void): void {
    const cells = this.#cells;
    const cx = Math.floor((x + R) / this.#cell);
    const cy = Math.floor((y + R) / this.#cell);
    const keys = this.#keys;
    for (let dy = -1; dy <= 1; dy += 1) {
      const r = cy + dy;
      if (r < 0 || r >= cells) continue;
      for (let dx = -1; dx <= 1; dx += 1) {
        const c = cx + dx;
        if (c < 0 || c >= cells) continue;
        const key = r * cells + c;
        let lo = 0;
        let hi = keys.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if ((keys[mid] ?? 0) < key) lo = mid + 1;
          else hi = mid;
        }
        for (let k = lo; k < keys.length && keys[k] === key; k += 1) {
          visit(this.#order[k] ?? 0);
        }
      }
    }
  }
}

/**
 * One zoom of the rule (module doc): the marks `items` fold into at radius
 * `r`, best first, and each item's mark.
 */
export const clusterLevel = (
  items: Level,
  r: number,
): { readonly marks: Level; readonly parent: Int32Array } => {
  const count = items.count;
  const r2 = r * r;
  const ix = (i: number) => (items.sx[i] ?? 0) / (items.n[i] ?? 1);
  const iy = (i: number) => (items.sy[i] ?? 0) / (items.n[i] ?? 1);

  const parent = new Int32Array(count).fill(-1);
  const sx = new Float64Array(count);
  const sy = new Float64Array(count);
  const mn = new Int32Array(count);
  const mb = new Int32Array(count);
  let marks = 0;
  const ik = items.kinds;
  const k1 = items.kind;

  {
    const grid = new Grid(count, ix, iy, () => true, r);
    let m = 0;
    let px = 0;
    let py = 0;
    const claim = (j: number) => {
      if ((parent[j] ?? 0) >= 0) return;
      const dx = ix(j) - px;
      const dy = iy(j) - py;
      if (dx * dx + dy * dy >= r2) return;
      parent[j] = m;
      sx[m] = (sx[m] ?? 0) + (items.sx[j] ?? 0);
      sy[m] = (sy[m] ?? 0) + (items.sy[j] ?? 0);
      mn[m] = (mn[m] ?? 0) + (items.n[j] ?? 0);
    };
    for (let i = 0; i < count; i += 1) {
      if ((parent[i] ?? 0) >= 0) continue;
      m = marks;
      marks += 1;
      parent[i] = m;
      sx[m] = items.sx[i] ?? 0;
      sy[m] = items.sy[i] ?? 0;
      mn[m] = items.n[i] ?? 0;
      mb[m] = items.best[i] ?? 0;
      px = ix(i);
      py = iy(i);
      grid.near(px, py, claim);
    }
  }
  // No settle pass (ruling L15): a mark sits at its members' weighted mean,
  // which may drift nearer than r to a neighbour; its seed never does.
  const kinds = new Int32Array(marks * KIND_SLOTS);
  for (let i = 0; i < count; i += 1) {
    const m = (parent[i] ?? 0) * KIND_SLOTS;
    if (ik !== undefined) {
      const at = i * KIND_SLOTS;
      for (let k = 0; k < KIND_SLOTS; k += 1) {
        kinds[m + k] = (kinds[m + k] ?? 0) + (ik[at + k] ?? 0);
      }
    } else {
      const k = k1?.[i] ?? KIND_SLOTS - 1;
      kinds[m + k] = (kinds[m + k] ?? 0) + (items.n[i] ?? 1);
    }
  }
  const out: Level = {
    count: marks,
    sx: sx.subarray(0, marks),
    sy: sy.subarray(0, marks),
    n: mn.subarray(0, marks),
    best: mb.subarray(0, marks),
    kinds,
  };
  return { marks: out, parent };
};

/** The places as zoom {@link INDEX_MAX_ZOOM}'s items: positions in tie-break order, n = 1. */
export const placesLevel = (
  x: Float64Array,
  y: Float64Array,
  kind?: Uint8Array,
): Level => {
  const best = new Int32Array(x.length);
  for (let i = 0; i < x.length; i += 1) best[i] = i;
  return {
    count: x.length,
    sx: x,
    sy: y,
    n: new Int32Array(x.length).fill(1),
    best,
    ...(kind === undefined ? {} : { kind }),
  };
};

/**
 * Each mark's best place and area at one zoom (module doc), from `placeMark`
 * (each place's mark at this zoom). Places `0..rated - 1` are the rated ones,
 * best first, so a mark whose best rank is below `rated` has a rated place
 * and that is its best; any other takes the place nearest its centre, lowest
 * index on a tie. `loc` is each place's district id (-1 for none): a
 * majority vote, then a count, gives the district {@link AREA_SHARE} of a
 * mark's places share, or -1.
 */
export const pickBestAndArea = (
  marks: Level,
  placeMark: Int32Array,
  x: Float64Array,
  y: Float64Array,
  rated: number,
  loc: Int32Array | null,
): { readonly best: Int32Array; readonly area: Int32Array } => {
  const count = marks.count;
  const best = new Int32Array(count);
  const dist = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
  for (let m = 0; m < count; m += 1) {
    const b = marks.best[m] ?? 0;
    best[m] = b < rated ? b : -1;
  }
  for (let i = rated; i < placeMark.length; i += 1) {
    const m = placeMark[i] ?? 0;
    if ((marks.best[m] ?? 0) < rated) continue;
    const n = marks.n[m] ?? 1;
    const dx = (x[i] ?? 0) - (marks.sx[m] ?? 0) / n;
    const dy = (y[i] ?? 0) - (marks.sy[m] ?? 0) / n;
    const d = dx * dx + dy * dy;
    if (d < (dist[m] ?? 0)) {
      dist[m] = d;
      best[m] = i;
    }
  }
  const area = new Int32Array(count).fill(-1);
  if (loc !== null) {
    const votes = new Int32Array(count);
    for (let i = 0; i < placeMark.length; i += 1) {
      const m = placeMark[i] ?? 0;
      const l = loc[i] ?? -1;
      if (votes[m] === 0) {
        area[m] = l;
        votes[m] = 1;
      } else if (area[m] === l) votes[m] = (votes[m] ?? 0) + 1;
      else votes[m] = (votes[m] ?? 0) - 1;
    }
    votes.fill(0);
    for (let i = 0; i < placeMark.length; i += 1) {
      const m = placeMark[i] ?? 0;
      if ((loc[i] ?? -1) === area[m]) votes[m] = (votes[m] ?? 0) + 1;
    }
    for (let m = 0; m < count; m += 1) {
      if ((votes[m] ?? 0) < AREA_SHARE * (marks.n[m] ?? 1)) area[m] = -1;
    }
  }
  return { best, area };
};

/**
 * Every zoom from {@link INDEX_MAX_ZOOM} down to 0: `items` (the places at
 * the deepest zoom, else zoom z+1's marks), each item's mark at z (`parent`), and the marks.
 */
export function* clusterZooms(places: Level): Generator<{
  readonly z: number;
  readonly items: Level;
  readonly parent: Int32Array;
  readonly marks: Level;
}> {
  let items = places;
  for (let z = INDEX_MAX_ZOOM; z >= 0; z -= 1) {
    const { marks, parent } = clusterLevel(items, radius3857(z));
    yield { z, items, parent, marks };
    items = marks;
  }
}

/* -------------------------------------------------------------------------- */
/* Tables, lock, state                                                         */
/* -------------------------------------------------------------------------- */

type IndexTables = { readonly clusters: SQL; readonly leaf: SQL };

const LIVE: IndexTables = {
  clusters: sql.raw("public.map_clusters"),
  leaf: sql.raw("public.map_place_leaf"),
};
const SHADOW: IndexTables = {
  clusters: sql.raw("public.map_clusters_next"),
  leaf: sql.raw("public.map_place_leaf_next"),
};

/**
 * Serialises every write to the index — an update, a build's claim, the swap
 * — for the rest of the transaction. `MapIndexActor`'s turns are serial
 * already; this also orders them against its own background build.
 */
export const lockMapIndex = async (db: DbOrTx): Promise<void> => {
  await db.execute(
    sql`select pg_advisory_xact_lock(hashtext('MapIndexActor'))`,
  );
};

export type MapIndexState = {
  readonly status: "empty" | "ready";
  readonly buildId: string | null;
  readonly startedAt: Date | null;
  readonly builtAt: Date | null;
  readonly marks: number | null;
  readonly ms: number | null;
  readonly places: number | null;
  readonly clamped: number | null;
  readonly heartbeatAt: Date | null;
  /** Consecutive failed builds since the last swap (F-2's backoff). */
  readonly failures: number;
};

/** The index's one state row. Tiles read the index only when `ready` (L14). */
export const readMapIndexState = async (db: DbOrTx): Promise<MapIndexState> => {
  const { rows } = await db.execute<{
    status: "empty" | "ready";
    build_id: string | null;
    started_at: Date | string | null;
    built_at: Date | string | null;
    marks: string | null;
    ms: number | null;
    places: string | null;
    clamped: number | null;
    heartbeat_at: Date | string | null;
    failures: number | null;
  }>(sql`select status, build_id, started_at, built_at, marks, ms, places, clamped,
                heartbeat_at, failures
         from public.map_index_state where id = 1`);
  const row = rows[0];
  const date = (v: Date | string | null) =>
    v === null ? null : v instanceof Date ? v : new Date(v);
  return {
    status: row?.status ?? "empty",
    buildId: row?.build_id ?? null,
    startedAt: date(row?.started_at ?? null),
    builtAt: date(row?.built_at ?? null),
    marks: row?.marks == null ? null : Number(row.marks),
    ms: row?.ms ?? null,
    places: row?.places == null ? null : Number(row.places),
    clamped: row?.clamped ?? null,
    heartbeatAt: date(row?.heartbeat_at ?? null),
    failures: row?.failures ?? 0,
  };
};

/**
 * A running build stamps `heartbeat_at` this often, from a timer, so a stamp
 * goes out between any two statements and between zooms (F-4).
 */
export const BUILD_HEARTBEAT_MS = 20 * 1000;

/**
 * A claim whose heartbeat is older than this is taken to have died, and the
 * next rebuild takes it over (F-2, F-4). The longest the timer can be held off
 * is one synchronous clustering pass, measured at prod scale in the PR; the
 * window is several times that, and short enough that a host that dies
 * mid-build has its build taken over within FR-7's 15 minutes.
 */
export const BUILD_STALE_MS = 5 * 60 * 1000;

/** True while `state` names a build whose heartbeat is not stale. */
export const buildIsLive = (state: MapIndexState, now: number): boolean => {
  const beat = state.heartbeatAt ?? state.startedAt;
  return (
    state.buildId !== null &&
    beat !== null &&
    now - beat.getTime() < BUILD_STALE_MS
  );
};

/**
 * Claims the build: records `buildId` as running and clears the pending ids
 * (the build's snapshot, taken after this commits, covers them). Returns
 * `null` when a build that is not stale is already running.
 */
export const claimMapIndexBuild = async (
  db: DbOrTx,
  buildId: string = randomUUID(),
): Promise<string | null> =>
  db.transaction(async (tx) => {
    await lockMapIndex(tx);
    const state = await readMapIndexState(tx);
    if (buildIsLive(state, Date.now())) return null;
    await tx.execute(sql`delete from public.map_index_pending`);
    await tx.execute(sql`update public.map_index_state
      set build_id = ${buildId}::uuid, started_at = now(), heartbeat_at = now()
      where id = 1`);
    return buildId;
  });

/* -------------------------------------------------------------------------- */
/* The build                                                                   */
/* -------------------------------------------------------------------------- */

/** A forced collection where the runtime offers one (Bun); a no-op elsewhere. */
function collect(): void {
  (globalThis as { Bun?: { gc(force: boolean): void } }).Bun?.gc(true);
}

/**
 * Write batches (and load fetches) between collections: 100 k rows written,
 * 250 k loaded. Measured at 7.17 M places, 25 batches let the strings and
 * driver buffers outgrow the arrays they serve.
 */
const COLLECT_EVERY = 5;

const HEX = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, "0"),
);

const putUuid = (into: Uint8Array, at: number, uuid: string): void => {
  const hex = uuid.replaceAll("-", "");
  for (let k = 0; k < 16; k += 1) {
    into[at + k] = Number.parseInt(hex.slice(k * 2, k * 2 + 2), 16);
  }
};

const getUuid = (from: Uint8Array, at: number): string => {
  let s = "";
  for (let k = 0; k < 16; k += 1) {
    s += HEX[from[at + k] ?? 0];
    if (k === 3 || k === 5 || k === 7 || k === 9) s += "-";
  }
  return s;
};

type LoadedPlaces = {
  readonly count: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** 16 bytes a place, in tie-break order. */
  readonly ids: Uint8Array;
  /** Each place's kind slot ({@link kindSlotOf}). */
  readonly kind: Uint8Array;
  /** Each place's district id, an index into `districts`; -1 for none. */
  readonly loc: Int32Array;
  readonly districts: readonly string[];
  /** Places `0..rated - 1` have a rating (the order puts them first). */
  readonly rated: number;
  readonly clamped: number;
};

const FETCH_ROWS = 50_000;

/**
 * How long one statement of the load may run. The first `fetch` sorts all of
 * `map_points` (tens of seconds for prod's 7.17M), far past the pool's 30 s;
 * bounded still, so a runaway build fails rather than hangs.
 */
export const LOAD_STATEMENT_TIMEOUT_MS = 15 * 60 * 1000;

/** `map_points` in tie-break order, through a cursor, into typed arrays. */
const loadPlaces = async (
  db: DbOrTx,
  fetchRows: number,
): Promise<LoadedPlaces> =>
  withStatementTimeout(db, LOAD_STATEMENT_TIMEOUT_MS, async (tx) => {
    await tx.execute(sql`declare map_index_places no scroll cursor for
      select mp.id::text as id,
             ST_X(mp.location::geometry) as lng,
             ST_Y(mp.location::geometry) as lat,
             mp.kind, mp.rating is not null as rated, p.locality
      from public.map_points mp
      join public.places p on p.id = mp.id
      order by ${clusterOrderFor("mp")}`);
    // Sized from a count, not by doubling: doubling holds the old and the new
    // arrays at once and leaves up to half the last one unused for the build.
    const counted = await tx.execute<{ n: number }>(
      sql`select count(*)::int as n from public.map_points`,
    );
    let capacity = Math.max(1 << 16, (counted.rows[0]?.n ?? 0) + 1024);
    let x = new Float64Array(capacity);
    let y = new Float64Array(capacity);
    let ids = new Uint8Array(capacity * 16);
    let kind = new Uint8Array(capacity);
    let loc = new Int32Array(capacity);
    const slots = new Map<string | null, number>();
    const districtIds = new Map<string, number>();
    const districts: string[] = [];
    let rated = 0;
    let count = 0;
    let clamped = 0;
    let fetches = 0;
    for (;;) {
      const { rows } = await tx.execute<{
        id: string;
        lng: number;
        lat: number;
        kind: string | null;
        rated: boolean;
        locality: string | null;
      }>(sql`fetch ${sql.raw(String(fetchRows))} from map_index_places`);
      if (rows.length === 0) break;
      if (count + rows.length > capacity) {
        while (count + rows.length > capacity) capacity *= 2;
        const nx = new Float64Array(capacity);
        nx.set(x);
        x = nx;
        const ny = new Float64Array(capacity);
        ny.set(y);
        y = ny;
        const ni = new Uint8Array(capacity * 16);
        ni.set(ids);
        ids = ni;
        const nk = new Uint8Array(capacity);
        nk.set(kind);
        kind = nk;
        const nl = new Int32Array(capacity);
        nl.set(loc);
        loc = nl;
      }
      for (const row of rows) {
        const p = project3857(Number(row.lng), Number(row.lat));
        if (p.clamped) clamped += 1;
        x[count] = p.x;
        y[count] = p.y;
        putUuid(ids, count * 16, row.id);
        let slot = slots.get(row.kind);
        if (slot === undefined) {
          slot = kindSlotOf(row.kind);
          slots.set(row.kind, slot);
        }
        kind[count] = slot;
        const district = row.locality?.trim() ?? "";
        if (district === "") loc[count] = -1;
        else {
          let at = districtIds.get(district);
          if (at === undefined) {
            at = districts.length;
            districts.push(district);
            districtIds.set(district, at);
          }
          loc[count] = at;
        }
        if (row.rated) rated = count + 1;
        count += 1;
      }
      fetches += 1;
      if (fetches % COLLECT_EVERY === 0) collect();
    }
    await tx.execute(sql`close map_index_places`);
    return {
      count,
      // Views, not copies: a copy would hold both at once at the peak.
      x: x.subarray(0, count),
      y: y.subarray(0, count),
      ids: ids.subarray(0, count * 16),
      kind: kind.subarray(0, count),
      loc: loc.subarray(0, count),
      districts,
      rated,
      clamped,
    };
  });

const arrayLiteral = (values: readonly (string | number | null)[]): string =>
  `{${values.map((v) => (v === null ? "NULL" : String(v))).join(",")}}`;

/** A text[] literal: every element quoted, `"` and `\\` escaped. */
const textArrayLiteral = (values: readonly (string | null)[]): string =>
  `{${values
    .map((v) =>
      v === null
        ? "NULL"
        : `"${v.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`,
    )
    .join(",")}}`;

/** One unnest column per kind slot, gathered back into `kinds`. */
const KIND_ALIASES = sql.raw(
  Array.from({ length: KIND_SLOTS }, (_, k) => `k${k}`).join(", "),
);
const KIND_COLUMNS = sql.raw(
  Array.from({ length: KIND_SLOTS }, (_, k) => `u.k${k}`).join(", "),
);

/** What one zoom's marks are written with besides their {@link Level}. */
type MarkExtras = {
  /** Each mark's best place, as a place index. */
  readonly best: Int32Array;
  /** Each mark's district id, -1 for none. */
  readonly area: Int32Array;
};

const WRITE_ROWS = 20_000;

/** Writes `level`'s marks at zoom `z` into `tables`, with their parents. */
const writeMarks = async (
  db: DbOrTx,
  tables: IndexTables,
  z: number,
  level: Level,
  extras: MarkExtras,
  parent: Int32Array | null,
  places: LoadedPlaces,
  writeRows: number,
): Promise<void> => {
  const kinds = level.kinds ?? new Int32Array(level.count * KIND_SLOTS);
  for (let start = 0; start < level.count; start += writeRows) {
    const end = Math.min(level.count, start + writeRows);
    const id: number[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    const ns: number[] = [];
    const best: string[] = [];
    const parents: (number | null)[] = [];
    const txs: number[] = [];
    const tys: number[] = [];
    const slot: number[][] = Array.from({ length: KIND_SLOTS }, () => []);
    const areas: (string | null)[] = [];
    for (let m = start; m < end; m += 1) {
      const n = level.n[m] ?? 1;
      const x = (level.sx[m] ?? 0) / n;
      const y = (level.sy[m] ?? 0) / n;
      const tile = tileOf3857(z, x, y);
      id.push(m);
      xs.push(x);
      ys.push(y);
      ns.push(n);
      best.push(getUuid(places.ids, (extras.best[m] ?? 0) * 16));
      parents.push(parent === null ? null : (parent[m] ?? 0));
      txs.push(tile.tx);
      tys.push(tile.ty);
      for (let k = 0; k < KIND_SLOTS; k += 1) {
        slot[k]?.push(kinds[m * KIND_SLOTS + k] ?? 0);
      }
      const a = extras.area[m] ?? -1;
      areas.push(a < 0 ? null : (places.districts[a] ?? null));
    }
    const kindArrays = sql.join(
      slot.map((values) => sql`${arrayLiteral(values)}::int[]`),
      sql`, `,
    );
    await db.execute(sql`
      insert into ${tables.clusters} (z, id, x, y, n, best_id, parent_id, tx, ty, kinds, area)
      select ${z}::smallint, u.id, u.x, u.y, u.n, u.best_id, u.parent_id, u.tx, u.ty,
             array[${KIND_COLUMNS}], u.area
      from unnest(${arrayLiteral(id)}::bigint[], ${arrayLiteral(xs)}::float8[],
                  ${arrayLiteral(ys)}::float8[], ${arrayLiteral(ns)}::int[],
                  ${arrayLiteral(best)}::uuid[], ${arrayLiteral(parents)}::bigint[],
                  ${arrayLiteral(txs)}::int[], ${arrayLiteral(tys)}::int[],
                  ${kindArrays}, ${textArrayLiteral(areas)}::text[])
        as u(id, x, y, n, best_id, parent_id, tx, ty, ${KIND_ALIASES}, area)`);
    if ((start / writeRows) % COLLECT_EVERY === COLLECT_EVERY - 1) collect();
  }
};

/** Writes each place's leaf (its {@link INDEX_MAX_ZOOM} mark) and position. */
const writeLeaves = async (
  db: DbOrTx,
  tables: IndexTables,
  places: LoadedPlaces,
  parent: Int32Array,
  writeRows: number,
): Promise<void> => {
  for (let start = 0; start < places.count; start += writeRows) {
    const end = Math.min(places.count, start + writeRows);
    const ids: string[] = [];
    const leaves: number[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    const kinds: number[] = [];
    for (let i = start; i < end; i += 1) {
      ids.push(getUuid(places.ids, i * 16));
      leaves.push(parent[i] ?? 0);
      xs.push(places.x[i] ?? 0);
      ys.push(places.y[i] ?? 0);
      kinds.push(places.kind[i] ?? KIND_SLOTS - 1);
    }
    await db.execute(sql`
      insert into ${tables.leaf} (place_id, leaf_id, x, y, kind)
      select * from unnest(${arrayLiteral(ids)}::uuid[], ${arrayLiteral(leaves)}::bigint[],
                           ${arrayLiteral(xs)}::float8[], ${arrayLiteral(ys)}::float8[],
                           ${arrayLiteral(kinds)}::smallint[])`);
    if ((start / writeRows) % COLLECT_EVERY === COLLECT_EVERY - 1) collect();
  }
};

/** Live and shadow swap names, constraints and their indexes included. */
const swapTables = async (db: DbOrTx): Promise<void> => {
  for (const base of ["map_clusters", "map_place_leaf"]) {
    const next = `${base}_next`;
    const hold = `${base}_swap`;
    const renameAll = async (table: string, from: string, to: string) => {
      const { rows } = await db.execute<{ conname: string }>(sql`
        select conname from pg_constraint
        where conrelid = ${`public.${table}`}::regclass order by conname`);
      for (const { conname } of rows) {
        if (!conname.startsWith(`${from}_`)) continue;
        const renamed = `${to}_${conname.slice(from.length + 1)}`;
        await db.execute(
          sql.raw(
            `alter table public.${table} rename constraint ${conname} to ${renamed}`,
          ),
        );
      }
      await db.execute(sql.raw(`alter table public.${table} rename to ${to}`));
    };
    await renameAll(base, base, hold);
    await renameAll(next, next, base);
    await renameAll(hold, hold, next);
  }
};

export type RebuildOptions = {
  /** A build already claimed (`claimMapIndexBuild`); claimed here when absent. */
  readonly buildId?: string;
  /** Rows a cursor fetch reads. */
  readonly fetchRows?: number;
  /** Rows one insert writes. */
  readonly writeRows?: number;
  /** How often the build stamps its heartbeat ({@link BUILD_HEARTBEAT_MS}). */
  readonly heartbeatMs?: number;
  /** Pending ids re-applied to the shadow per transaction before the swap. */
  readonly replayRows?: number;
  /** Runs after the shadow is complete and before the swap (tests). */
  readonly onBeforeSwap?: () => Promise<void>;
  /** How long the pre-swap replay may run ({@link REPLAY_DEADLINE_MS}). */
  readonly replayDeadlineMs?: number;
  /** Runs after each replay, before the swap takes the lock (tests). */
  readonly onBeforeSwapLock?: () => Promise<void>;
  /** Called in the swap's transaction with the ids it applies (measuring). */
  readonly onSwap?: (leftover: number) => void;
  /** Called after each phase ("load", "z12" … "z0", "written"), for measuring. */
  readonly onPhase?: (phase: string) => void;
};

export type RebuildResult = {
  /** Marks across all zooms. */
  readonly marks: number;
  readonly ms: number;
  readonly places: number;
  readonly clamped: number;
  /** Marks per zoom, 0..{@link INDEX_MAX_ZOOM}. */
  readonly perZoom: readonly number[];
};

/**
 * Ends a phase: hands back what the build no longer holds (each zoom's arrays,
 * and the strings of every row written) before the next one allocates, so the
 * host's peak is one phase's working set rather than the sum of the garbage.
 * Bun exposes a synchronous collection; under Node it is a no-op.
 */
const phase = (opts: RebuildOptions, name: string): void => {
  collect();
  opts.onPhase?.(name);
};

export class BuildSupersededError extends Error {}

/**
 * Builds the index from scratch into the shadow tables and swaps them in in
 * one transaction (module doc). Readers see the old index or the new one.
 */
export const rebuildMapIndex = async (
  db: DbOrTx,
  opts: RebuildOptions = {},
): Promise<RebuildResult> => {
  const started = Date.now();
  const buildId = opts.buildId ?? (await claimMapIndexBuild(db));
  if (buildId === null) {
    throw new BuildSupersededError("a map index build is already running");
  }
  // The heartbeat (F-4): a failed stamp is ignored, the next one retries.
  const beat = setInterval(() => {
    db.execute(
      sql`update public.map_index_state set heartbeat_at = clock_timestamp()
      where id = 1 and build_id = ${buildId}::uuid`,
    ).catch(() => undefined);
  }, opts.heartbeatMs ?? BUILD_HEARTBEAT_MS);
  (beat as { unref?: () => void }).unref?.();
  try {
    return await buildAndSwap(db, buildId, started, opts);
  } catch (error) {
    // Give the claim back so the next rebuild need not wait out a stale one,
    // and count the failure for the retry's backoff (F-2). A superseded
    // build's id is no longer the claim, so this touches nothing.
    await db.execute(sql`update public.map_index_state
      set build_id = null, started_at = null, heartbeat_at = null,
          failures = failures + 1
      where id = 1 and build_id = ${buildId}::uuid`);
    throw error;
  } finally {
    clearInterval(beat);
  }
};

/**
 * Pending ids one replay transaction applies to the shadow (F-3): the same
 * bound as a `placesChanged` turn's, so the lock a turn waits on is never held
 * for more than one turn's worth of work.
 */
export const REPLAY_ROWS = 250;

/**
 * How long the replay before the swap may run (C2-4). Each batch releases the
 * lock, so `placesChanged` turns interleave; past this, writes are arriving
 * faster than the replay drains them, and the build fails
 * ({@link MapIndexReplayBehindError}) to retry with backoff (F-2) rather than
 * swap with more than a batch left to apply under the lock.
 */
export const REPLAY_DEADLINE_MS = 5 * 60_000;

/** The replay before the swap did not get down to one batch in time (C2-4). */
export class MapIndexReplayBehindError extends Error {
  override readonly name = "MapIndexReplayBehindError";
}

/**
 * Re-applies the ids `placesChanged` recorded during the build to the shadow,
 * {@link REPLAY_ROWS} a transaction, each under {@link lockMapIndex}, until
 * no more than a batch is left for the swap's own transaction (F-3), or the
 * deadline passes ({@link MapIndexReplayBehindError}). A batch's ids leave
 * `map_index_pending` with it; one changed again later is recorded again and
 * replayed again, which is harmless (applying is idempotent).
 */
export const replayPending = async (
  db: DbOrTx,
  buildId: string,
  rows: number,
  deadline: number = Date.now() + REPLAY_DEADLINE_MS,
): Promise<void> => {
  for (;;) {
    if (Date.now() > deadline) {
      throw new MapIndexReplayBehindError(
        `map index build ${buildId}: more than ${rows} changed places still to replay at the deadline`,
      );
    }
    const more = await db.transaction(async (tx) => {
      await lockMapIndex(tx);
      const state = await readMapIndexState(tx);
      if (state.buildId !== buildId) return false;
      const { rows: batch } = await tx.execute<{ place_id: string }>(sql`
        select place_id::text as place_id from public.map_index_pending
        order by place_id limit ${rows + 1}`);
      if (batch.length <= rows) return false;
      const ids = batch.slice(0, rows).map((row) => row.place_id);
      await applyTo(tx, SHADOW, ids);
      await tx.execute(sql`delete from public.map_index_pending
        where place_id = any(${arrayLiteral(ids)}::uuid[])`);
      return true;
    });
    if (!more) return;
  }
};

const buildAndSwap = async (
  db: DbOrTx,
  buildId: string,
  started: number,
  opts: RebuildOptions,
): Promise<RebuildResult> => {
  const writeRows = opts.writeRows ?? WRITE_ROWS;

  await db.execute(
    sql`truncate public.map_clusters_next, public.map_place_leaf_next`,
  );
  const places = await loadPlaces(db, opts.fetchRows ?? FETCH_ROWS);
  phase(opts, "load");

  const perZoom = new Array<number>(INDEX_MAX_ZOOM + 1).fill(0);
  let marks = 0;
  let last: { level: Level; extras: MarkExtras } | null = null;
  // Each place's mark at the zoom in hand, for its marks' best place and area.
  const placeMark = new Int32Array(places.count);
  const levels = clusterZooms(placesLevel(places.x, places.y, places.kind));
  for (const step of levels) {
    if (step.z === INDEX_MAX_ZOOM) {
      placeMark.set(step.parent);
      await writeLeaves(db, SHADOW, places, step.parent, writeRows);
    } else {
      for (let i = 0; i < placeMark.length; i += 1) {
        placeMark[i] = step.parent[placeMark[i] ?? 0] ?? 0;
      }
      if (last !== null) {
        await writeMarks(
          db,
          SHADOW,
          step.z + 1,
          last.level,
          last.extras,
          step.parent,
          places,
          writeRows,
        );
      }
    }
    const extras = pickBestAndArea(
      step.marks,
      placeMark,
      places.x,
      places.y,
      places.rated,
      places.loc,
    );
    perZoom[step.z] = step.marks.count;
    phase(opts, `z${step.z}`);
    marks += step.marks.count;
    last = { level: step.marks, extras };
  }
  if (last !== null) {
    await writeMarks(
      db,
      SHADOW,
      0,
      last.level,
      last.extras,
      null,
      places,
      writeRows,
    );
  }
  phase(opts, "written");

  await opts.onBeforeSwap?.();
  const replayRows = opts.replayRows ?? REPLAY_ROWS;
  const deadline = Date.now() + (opts.replayDeadlineMs ?? REPLAY_DEADLINE_MS);

  const swap = async (tx: Tx, ms: number): Promise<void> => {
    await swapTables(tx);
    await tx.execute(
      sql`truncate public.map_clusters_next, public.map_place_leaf_next`,
    );
    await tx.execute(sql`delete from public.map_index_pending`);
    await tx.execute(sql`update public.map_index_state
      set status = 'ready', build_id = null, started_at = null, built_at = now(),
          heartbeat_at = null, failures = 0,
          marks = ${marks}, ms = ${ms}, places = ${places.count}, clamped = ${places.clamped}
      where id = 1`);
  };

  // C2-4: the swap applies at most one batch under the lock. Ids recorded
  // between the last replay batch and the swap's lock can push it past one;
  // then it commits nothing, lets the lock go, and replays again.
  let ms = 0;
  for (;;) {
    await replayPending(db, buildId, replayRows, deadline);
    await opts.onBeforeSwapLock?.();
    ms = Date.now() - started;
    const swapped = await db.transaction(async (tx) => {
      await lockMapIndex(tx);
      const state = await readMapIndexState(tx);
      if (state.buildId !== buildId) {
        throw new BuildSupersededError(
          `map index build ${buildId} was superseded by ${state.buildId ?? "none"}`,
        );
      }
      const { rows } = await tx.execute<{ place_id: string }>(
        sql`select place_id::text as place_id from public.map_index_pending
          order by place_id limit ${replayRows + 1}`,
      );
      if (rows.length > replayRows) return false;
      opts.onSwap?.(rows.length);
      if (rows.length > 0) {
        await applyTo(
          tx,
          SHADOW,
          rows.map((row) => row.place_id),
        );
      }
      await swap(tx, ms);
      return true;
    });
    if (swapped) break;
  }
  return { marks, ms, places: places.count, clamped: places.clamped, perZoom };
};

/* -------------------------------------------------------------------------- */
/* Incremental upkeep                                                          */
/* -------------------------------------------------------------------------- */

type Mark = { readonly z: number; readonly id: number };

/**
 * Applies committed writes to `placeIds` to the live index (module doc), in
 * the caller's transaction. Before the first build there is nothing to keep
 * current; while a build runs the ids are also recorded for the swap.
 */
export const applyPlacesChanged = async (
  db: DbOrTx,
  placeIds: readonly string[],
): Promise<void> => {
  const ids = [...new Set(placeIds)].sort();
  if (ids.length === 0) return;
  await lockMapIndex(db);
  const state = await readMapIndexState(db);
  if (state.buildId !== null) {
    await db.execute(sql`insert into public.map_index_pending (place_id)
      select unnest(${arrayLiteral(ids)}::uuid[]) on conflict do nothing`);
  }
  if (state.status === "ready") await applyTo(db, LIVE, ids);
};

const applyTo = async (
  db: DbOrTx,
  t: IndexTables,
  ids: readonly string[],
): Promise<void> => {
  const idArray = sql`${arrayLiteral(ids)}::uuid[]`;
  const { rows: current } = await db.execute<{
    id: string;
    lng: number;
    lat: number;
    kind: string | null;
  }>(sql`
    select mp.id::text as id, ST_X(mp.location::geometry) as lng,
           ST_Y(mp.location::geometry) as lat, mp.kind
    from public.map_points mp where mp.id = any(${idArray})`);
  const { rows: leaves } = await db.execute<{
    place_id: string;
    leaf_id: string;
    x: number;
    y: number;
    kind: number;
  }>(sql`select place_id::text as place_id, leaf_id, x, y, kind from ${t.leaf}
         where place_id = any(${idArray})`);
  const now = new Map(
    current.map((row) => [
      row.id,
      {
        ...project3857(Number(row.lng), Number(row.lat)),
        kind: kindSlotOf(row.kind),
      },
    ]),
  );
  const was = new Map(leaves.map((row) => [row.place_id, row]));

  const refresh = new Set<string>();
  const touch = (mark: Mark) => refresh.add(`${mark.z}:${mark.id}`);

  for (const id of ids) {
    const p = now.get(id);
    const leaf = was.get(id);
    // A change of kind is handled as a move: out of its old slot, into the new.
    const moved =
      leaf !== undefined &&
      p !== undefined &&
      (p.x !== leaf.x || p.y !== leaf.y || p.kind !== Number(leaf.kind));
    if (leaf !== undefined && (p === undefined || moved)) {
      for (const mark of await removePlace(
        db,
        t,
        id,
        Number(leaf.leaf_id),
        Number(leaf.kind),
      ))
        touch(mark);
    }
    if (p !== undefined && (leaf === undefined || moved)) {
      for (const mark of await addPlace(db, t, id, p.x, p.y, p.kind))
        touch(mark);
    }
    if (p !== undefined && leaf !== undefined && !moved) {
      // Renamed or re-rated: its chain's best place may change.
      for (const mark of await chainOf(db, t, Number(leaf.leaf_id)))
        touch(mark);
    }
  }
  await refreshBest(db, t, refresh);
};

/** The mark at ({@link INDEX_MAX_ZOOM}, leafId) and every ancestor, bottom up. */
const chainOf = async (
  db: DbOrTx,
  t: IndexTables,
  leafId: number,
): Promise<Mark[]> => {
  const { rows } = await db.execute<{ z: number; id: string }>(sql`
    with recursive chain(z, id, parent_id) as (
      select c.z, c.id, c.parent_id from ${t.clusters} c
      where c.z = ${INDEX_MAX_ZOOM} and c.id = ${leafId}
      union all
      select c.z, c.id, c.parent_id from ${t.clusters} c
      join chain on c.z = chain.z - 1 and c.id = chain.parent_id
    )
    select z, id from chain order by z desc`);
  return rows.map((row) => ({ z: Number(row.z), id: Number(row.id) }));
};

/** Takes a place out of its chain; returns the chain's surviving marks. */
const removePlace = async (
  db: DbOrTx,
  t: IndexTables,
  placeId: string,
  leafId: number,
  slot: number,
): Promise<Mark[]> => {
  const chain = await chainOf(db, t, leafId);
  const k = slot + 1;
  for (const mark of chain) {
    await db.execute(
      sql`delete from ${t.clusters} where z = ${mark.z} and id = ${mark.id} and n = 1`,
    );
    await db.execute(
      sql`update ${t.clusters} set n = n - 1, kinds[${k}] = kinds[${k}] - 1
          where z = ${mark.z} and id = ${mark.id}`,
    );
  }
  await db.execute(
    sql`delete from ${t.leaf} where place_id = ${placeId}::uuid`,
  );
  const { rows } = await db.execute<{ z: number; id: string }>(sql`
    select z, id from ${t.clusters}
    where (z, id) in (select * from unnest(${arrayLiteral(chain.map((m) => m.z))}::smallint[],
                                          ${arrayLiteral(chain.map((m) => m.id))}::bigint[]))`);
  return rows.map((row) => ({ z: Number(row.z), id: Number(row.id) }));
};

/**
 * Adds a place at (x, y): at each zoom from {@link INDEX_MAX_ZOOM} down it joins the nearest mark
 * within the radius (and that mark's chain counts it), or becomes its own
 * mark there and goes on up. Returns the marks whose best must be refreshed.
 */
const addPlace = async (
  db: DbOrTx,
  t: IndexTables,
  placeId: string,
  x: number,
  y: number,
  slot: number,
): Promise<Mark[]> => {
  let child: number | null = null;
  const k = slot + 1;
  const oneHot = arrayLiteral(
    Array.from({ length: KIND_SLOTS }, (_, i) => (i === slot ? 1 : 0)),
  );
  for (let z = INDEX_MAX_ZOOM; z >= 0; z -= 1) {
    const r = radius3857(z);
    const west = tileOf3857(z, x - r, y);
    const east = tileOf3857(z, x + r, y);
    const north = tileOf3857(z, x, y + r);
    const south = tileOf3857(z, x, y - r);
    const { rows: near } = await db.execute<{ id: string }>(sql`
      select id from ${t.clusters}
      where z = ${z} and tx between ${west.tx} and ${east.tx}
        and ty between ${north.ty} and ${south.ty}
        and (x - ${x}::float8) ^ 2 + (y - ${y}::float8) ^ 2 < ${r * r}::float8
      order by (x - ${x}::float8) ^ 2 + (y - ${y}::float8) ^ 2, id
      limit 1`);
    let mark: number;
    const joined = near[0] !== undefined;
    if (near[0] !== undefined) {
      mark = Number(near[0].id);
    } else {
      const { rows } = await db.execute<{ id: string }>(sql`
        select coalesce(max(id), -1) + 1 as id from ${t.clusters} where z = ${z}`);
      mark = Number(rows[0]?.id ?? 0);
      const tile = tileOf3857(z, x, y);
      await db.execute(sql`
        insert into ${t.clusters} (z, id, x, y, n, best_id, parent_id, tx, ty, kinds)
        values (${z}, ${mark}, ${x}::float8, ${y}::float8, 1, ${placeId}::uuid, null,
                ${tile.tx}, ${tile.ty}, ${oneHot}::int[])`);
    }
    if (z === INDEX_MAX_ZOOM) {
      await db.execute(sql`insert into ${t.leaf} (place_id, leaf_id, x, y, kind)
        values (${placeId}::uuid, ${mark}, ${x}::float8, ${y}::float8, ${slot})`);
    } else {
      await db.execute(sql`update ${t.clusters} set parent_id = ${mark}
        where z = ${z + 1} and id = ${child ?? 0}`);
    }
    if (joined) {
      // The place is counted by this mark and every ancestor; their positions
      // stay put (module doc).
      const chain = await chainFrom(db, t, z, mark);
      for (const m of chain) {
        await db.execute(
          sql`update ${t.clusters} set n = n + 1, kinds[${k}] = kinds[${k}] + 1
              where z = ${m.z} and id = ${m.id}`,
        );
      }
      return chain;
    }
    child = mark;
  }
  return [];
};

const chainFrom = async (
  db: DbOrTx,
  t: IndexTables,
  z: number,
  id: number,
): Promise<Mark[]> => {
  const { rows } = await db.execute<{ z: number; id: string }>(sql`
    with recursive chain(z, id, parent_id) as (
      select c.z, c.id, c.parent_id from ${t.clusters} c where c.z = ${z} and c.id = ${id}
      union all
      select c.z, c.id, c.parent_id from ${t.clusters} c
      join chain on c.z = chain.z - 1 and c.id = chain.parent_id
    )
    select z, id from chain order by z desc`);
  return rows.map((row) => ({ z: Number(row.z), id: Number(row.id) }));
};

/**
 * Recomputes each touched mark's best place from its children, deepest zoom
 * first so a parent reads its children's fresh bests: the top-rated, else the
 * nearest the mark's centre (module doc). Exact at the leaf zoom, whose
 * members are the places. Above it a mark chooses among its children's bests:
 * exact for a rated best (a child with any rated place names its top-rated),
 * an approximation for "nearest the centre", which the nightly rebuild makes
 * exact again. `area` is not kept incrementally; it drifts until then too.
 */
const refreshBest = async (
  db: DbOrTx,
  t: IndexTables,
  refresh: Set<string>,
): Promise<void> => {
  const byZoom = new Map<number, number[]>();
  for (const key of refresh) {
    const [z, id] = key.split(":").map(Number);
    if (z === undefined || id === undefined) continue;
    byZoom.set(z, [...(byZoom.get(z) ?? []), id]);
  }
  for (let z = INDEX_MAX_ZOOM; z >= 0; z -= 1) {
    const ids = byZoom.get(z);
    if (ids === undefined) continue;
    const marks = sql`${arrayLiteral(ids.sort((a, b) => a - b))}::bigint[]`;
    const members =
      z === INDEX_MAX_ZOOM
        ? sql`select l.leaf_id as mark, l.place_id as place from ${t.leaf} l
              where l.leaf_id = any(${marks})`
        : sql`select ch.parent_id as mark, ch.best_id as place from ${t.clusters} ch
              where ch.z = ${z + 1} and ch.parent_id = any(${marks})`;
    await db.execute(sql`
      update ${t.clusters} c set best_id = b.place
      from (
        select distinct on (m.mark) m.mark, mp.id as place
        from (${members}) m
        join public.map_points mp on mp.id = m.place
        join ${t.leaf} pl on pl.place_id = m.place
        join ${t.clusters} mc on mc.z = ${z} and mc.id = m.mark
        order by m.mark, mp.rating desc nulls last, mp.rating_count desc,
                 case when mp.rating is null
                      then (pl.x - mc.x) ^ 2 + (pl.y - mc.y) ^ 2 end,
                 mp.id
      ) b
      where c.z = ${z} and c.id = b.mark and c.best_id is distinct from b.place`);
  }
};
