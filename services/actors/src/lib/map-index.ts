/**
 * The map's cluster index (mapperf P1, rulings L2, L3, L13, L14): build it,
 * keep it current, and the one tie-break the build and the tiles share.
 *
 * ## The rule
 *
 * At zoom z (0..{@link CLUSTER_MAX_ZOOM}), two marks fold when their centres
 * are less than {@link CLUSTER_RADIUS_PX} apart on a {@link MAP_TILE_PX}-px
 * tile. Zoom 17's items are the places of `map_points`; zoom z's items are
 * zoom z+1's marks. Items are visited best first ({@link clusterOrderSql}; a
 * mark ranks by its best place) and an unvisited item claims every unvisited
 * item within the radius. The mark sits at the weighted mean of its places
 * (EPSG:3857), counts `n`, and keeps its best place.
 *
 * Supercluster stops there, and its marks can then sit nearer than the radius:
 * the mean drifts toward whatever the claim took in. The index promises they
 * never do (P1's test, within a tile and across tile edges), so each zoom ends
 * with repair passes: any two marks still nearer than the radius merge, the
 * better absorbing the worse, until a pass over a fresh grid merges none.
 * Every place is drawn once, as a pin or in one count (L3).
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
 * becomes its own mark there and goes on up. Since nothing moves and a new mark
 * is only made where no mark is within the radius, the separation holds after
 * any sequence of changes; the marks' positions drift from their means until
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
  MAP_TILE_PX,
  project3857,
  tileOf3857,
  WEB_MERCATOR_HALF_WORLD,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import type { DbOrTx } from "./db.ts";
import { withStatementTimeout } from "./statement-timeout.ts";

/** Deepest clustered zoom; above it every place is its own mark. */
export const CLUSTER_MAX_ZOOM = 17; // mapperf: from contracts once tile merges
/** Two marks fold when their centres are nearer than this on a 512-px tile. */
export const CLUSTER_RADIUS_PX = 40; // mapperf: from contracts once tile merges

const R = WEB_MERCATOR_HALF_WORLD;

/** The radius at zoom `z`, in EPSG:3857 metres. */
export const radius3857 = (z: number): number =>
  (CLUSTER_RADIUS_PX * 2 * R) / (MAP_TILE_PX * 2 ** z);

/**
 * The tie-break over a row with `rating`, `rating_count`, `name` and `id`
 * (`map_points`' columns): rating desc nulls last, rating count desc, name,
 * id. A mark ranks by its best place. The build orders its input by it and
 * the tiles must name a mark's place by it, so it is defined once.
 */
export const clusterOrderFor = (alias: string): SQL => {
  const a = sql.raw(alias === "" ? "" : `${alias}.`);
  return sql`${a}rating desc nulls last, ${a}rating_count desc, ${a}name asc, ${a}id asc`;
};

/** {@link clusterOrderFor} over unqualified columns. */
export const clusterOrderSql: SQL = clusterOrderFor("");

/* -------------------------------------------------------------------------- */
/* The clustering, in memory                                                   */
/* -------------------------------------------------------------------------- */

/**
 * One zoom's items or marks, best first: position sums (`sx`, `sy`; a mark's
 * centre is `sx / n`), place count, and the rank of its best place.
 */
export type Level = {
  readonly count: number;
  readonly sx: Float64Array;
  readonly sy: Float64Array;
  readonly n: Int32Array;
  readonly best: Int32Array;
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
  // The claim's grid is garbage now; collect it before the repair's own grid
  // is built, or at zoom 17 both are live at the peak.
  if (count > COLLECT_ABOVE) collect();

  // Repair: merge marks the means left nearer than the radius. A mark's index
  // is its rank (it was made by its best item), so the lower index wins.
  const alias = new Int32Array(marks).fill(-1);
  const mx = (m: number) => (sx[m] ?? 0) / (mn[m] ?? 1);
  const my = (m: number) => (sy[m] ?? 0) / (mn[m] ?? 1);
  const alive = (m: number) => alias[m] === -1;
  let merged = true;
  while (merged) {
    merged = false;
    const grid = new Grid(marks, mx, my, alive, r);
    // One visitor for the whole pass (not a closure per mark): at zoom 17
    // that is millions of short-lived functions the collector lags behind.
    let a = 0;
    let ax = 0;
    let ay = 0;
    let again = false;
    const absorb = (b: number) => {
      if (b === a || !alive(b) || !alive(a)) return;
      const dx = mx(b) - ax;
      const dy = my(b) - ay;
      if (dx * dx + dy * dy >= r2) return;
      const w = Math.min(a, b);
      const l = Math.max(a, b);
      sx[w] = (sx[w] ?? 0) + (sx[l] ?? 0);
      sy[w] = (sy[w] ?? 0) + (sy[l] ?? 0);
      mn[w] = (mn[w] ?? 0) + (mn[l] ?? 0);
      alias[l] = w;
      merged = true;
      if (w === a) again = true;
    };
    for (a = 0; a < marks; a += 1) {
      again = alive(a);
      while (again) {
        again = false;
        ax = mx(a);
        ay = my(a);
        grid.near(ax, ay, absorb);
      }
    }
  }

  // Compact the survivors, best first, and point every item at its root.
  const index = new Int32Array(marks);
  let kept = 0;
  for (let m = 0; m < marks; m += 1) {
    if (alive(m)) {
      index[m] = kept;
      kept += 1;
    }
  }
  const root = (m: number): number => {
    let r0 = m;
    while ((alias[r0] ?? -1) !== -1) r0 = alias[r0] ?? -1;
    let c = m;
    while ((alias[c] ?? -1) !== -1) {
      const next = alias[c] ?? -1;
      alias[c] = r0;
      c = next;
    }
    return r0;
  };
  for (let i = 0; i < count; i += 1) {
    parent[i] = index[root(parent[i] ?? 0)] ?? 0;
  }
  // Compact in place (a survivor's new index is never above its old one),
  // and hand out views: a copy would hold both sets at the peak.
  for (let m = 0; m < marks; m += 1) {
    if (!alive(m)) continue;
    const k = index[m] ?? 0;
    sx[k] = sx[m] ?? 0;
    sy[k] = sy[m] ?? 0;
    mn[k] = mn[m] ?? 0;
    mb[k] = mb[m] ?? 0;
  }
  const out: Level = {
    count: kept,
    sx: sx.subarray(0, kept),
    sy: sy.subarray(0, kept),
    n: mn.subarray(0, kept),
    best: mb.subarray(0, kept),
  };
  return { marks: out, parent };
};

/** The places as zoom 17's items: positions in tie-break order, n = 1. */
export const placesLevel = (x: Float64Array, y: Float64Array): Level => {
  const best = new Int32Array(x.length);
  for (let i = 0; i < x.length; i += 1) best[i] = i;
  return {
    count: x.length,
    sx: x,
    sy: y,
    n: new Int32Array(x.length).fill(1),
    best,
  };
};

/**
 * Every zoom from {@link CLUSTER_MAX_ZOOM} down to 0: `items` (the places at
 * 17, else zoom z+1's marks), each item's mark at z (`parent`), and the marks.
 */
export function* clusterZooms(places: Level): Generator<{
  readonly z: number;
  readonly items: Level;
  readonly parent: Int32Array;
  readonly marks: Level;
}> {
  let items = places;
  for (let z = CLUSTER_MAX_ZOOM; z >= 0; z -= 1) {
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
  }>(sql`select status, build_id, started_at, built_at, marks, ms, places, clamped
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
  };
};

/** A build that has not swapped for this long is taken to have died. */
export const BUILD_STALE_MS = 2 * 60 * 60 * 1000;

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
    if (
      state.buildId !== null &&
      state.startedAt !== null &&
      Date.now() - state.startedAt.getTime() < BUILD_STALE_MS
    ) {
      return null;
    }
    await tx.execute(sql`delete from public.map_index_pending`);
    await tx.execute(sql`update public.map_index_state
      set build_id = ${buildId}::uuid, started_at = now() where id = 1`);
    return buildId;
  });

/* -------------------------------------------------------------------------- */
/* The build                                                                   */
/* -------------------------------------------------------------------------- */

/** A forced collection where the runtime offers one (Bun); a no-op elsewhere. */
/** Below this many items a forced collection costs more than it frees. */
const COLLECT_ABOVE = 1_000_000;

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
             ST_Y(mp.location::geometry) as lat
      from public.map_points mp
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
    let count = 0;
    let clamped = 0;
    let fetches = 0;
    for (;;) {
      const { rows } = await tx.execute<{
        id: string;
        lng: number;
        lat: number;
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
      }
      for (const row of rows) {
        const p = project3857(Number(row.lng), Number(row.lat));
        if (p.clamped) clamped += 1;
        x[count] = p.x;
        y[count] = p.y;
        putUuid(ids, count * 16, row.id);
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
      clamped,
    };
  });

const arrayLiteral = (values: readonly (string | number | null)[]): string =>
  `{${values.map((v) => (v === null ? "NULL" : String(v))).join(",")}}`;

const WRITE_ROWS = 20_000;

/** Writes `level`'s marks at zoom `z` into `tables`, with their parents. */
const writeMarks = async (
  db: DbOrTx,
  tables: IndexTables,
  z: number,
  level: Level,
  parent: Int32Array | null,
  ids: Uint8Array,
  writeRows: number,
): Promise<void> => {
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
    for (let m = start; m < end; m += 1) {
      const n = level.n[m] ?? 1;
      const x = (level.sx[m] ?? 0) / n;
      const y = (level.sy[m] ?? 0) / n;
      const tile = tileOf3857(z, x, y);
      id.push(m);
      xs.push(x);
      ys.push(y);
      ns.push(n);
      best.push(getUuid(ids, (level.best[m] ?? 0) * 16));
      parents.push(parent === null ? null : (parent[m] ?? 0));
      txs.push(tile.tx);
      tys.push(tile.ty);
    }
    await db.execute(sql`
      insert into ${tables.clusters} (z, id, x, y, n, best_id, parent_id, tx, ty)
      select ${z}::smallint, u.id, u.x, u.y, u.n, u.best_id, u.parent_id, u.tx, u.ty
      from unnest(${arrayLiteral(id)}::bigint[], ${arrayLiteral(xs)}::float8[],
                  ${arrayLiteral(ys)}::float8[], ${arrayLiteral(ns)}::int[],
                  ${arrayLiteral(best)}::uuid[], ${arrayLiteral(parents)}::bigint[],
                  ${arrayLiteral(txs)}::int[], ${arrayLiteral(tys)}::int[])
        as u(id, x, y, n, best_id, parent_id, tx, ty)`);
    if ((start / writeRows) % COLLECT_EVERY === COLLECT_EVERY - 1) collect();
  }
};

/** Writes each place's leaf (its zoom-17 mark) and position. */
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
    for (let i = start; i < end; i += 1) {
      ids.push(getUuid(places.ids, i * 16));
      leaves.push(parent[i] ?? 0);
      xs.push(places.x[i] ?? 0);
      ys.push(places.y[i] ?? 0);
    }
    await db.execute(sql`
      insert into ${tables.leaf} (place_id, leaf_id, x, y)
      select * from unnest(${arrayLiteral(ids)}::uuid[], ${arrayLiteral(leaves)}::bigint[],
                           ${arrayLiteral(xs)}::float8[], ${arrayLiteral(ys)}::float8[])`);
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
  /** Runs after the shadow is complete and before the swap (tests). */
  readonly onBeforeSwap?: () => Promise<void>;
  /** Called after each phase ("load", "z17" … "z0", "written"), for measuring. */
  readonly onPhase?: (phase: string) => void;
};

export type RebuildResult = {
  /** Marks across all zooms. */
  readonly marks: number;
  readonly ms: number;
  readonly places: number;
  readonly clamped: number;
  /** Marks per zoom, 0..17. */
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
  try {
    return await buildAndSwap(db, buildId, started, opts);
  } catch (error) {
    // Give the claim back so the next rebuild need not wait out a stale one.
    // A superseded build's id is no longer the claim, so this touches nothing.
    await db.execute(sql`update public.map_index_state
      set build_id = null, started_at = null
      where id = 1 and build_id = ${buildId}::uuid`);
    throw error;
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

  const perZoom = new Array<number>(CLUSTER_MAX_ZOOM + 1).fill(0);
  let marks = 0;
  let last: Level | null = null;
  for (const step of clusterZooms(placesLevel(places.x, places.y))) {
    if (step.z === CLUSTER_MAX_ZOOM) {
      await writeLeaves(db, SHADOW, places, step.parent, writeRows);
    } else {
      await writeMarks(
        db,
        SHADOW,
        step.z + 1,
        step.items,
        step.parent,
        places.ids,
        writeRows,
      );
    }
    perZoom[step.z] = step.marks.count;
    phase(opts, `z${step.z}`);
    marks += step.marks.count;
    last = step.marks;
  }
  if (last !== null) {
    await writeMarks(db, SHADOW, 0, last, null, places.ids, writeRows);
  }
  phase(opts, "written");

  await opts.onBeforeSwap?.();

  const ms = Date.now() - started;
  await db.transaction(async (tx) => {
    await lockMapIndex(tx);
    const state = await readMapIndexState(tx);
    if (state.buildId !== buildId) {
      throw new BuildSupersededError(
        `map index build ${buildId} was superseded by ${state.buildId ?? "none"}`,
      );
    }
    const { rows } = await tx.execute<{ place_id: string }>(
      sql`select place_id::text as place_id from public.map_index_pending order by place_id`,
    );
    if (rows.length > 0) {
      await applyTo(
        tx,
        SHADOW,
        rows.map((row) => row.place_id),
      );
    }
    await swapTables(tx);
    await tx.execute(
      sql`truncate public.map_clusters_next, public.map_place_leaf_next`,
    );
    await tx.execute(sql`delete from public.map_index_pending`);
    await tx.execute(sql`update public.map_index_state
      set status = 'ready', build_id = null, started_at = null, built_at = now(),
          marks = ${marks}, ms = ${ms}, places = ${places.count}, clamped = ${places.clamped}
      where id = 1`);
  });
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
  }>(sql`
    select mp.id::text as id, ST_X(mp.location::geometry) as lng,
           ST_Y(mp.location::geometry) as lat
    from public.map_points mp where mp.id = any(${idArray})`);
  const { rows: leaves } = await db.execute<{
    place_id: string;
    leaf_id: string;
    x: number;
    y: number;
  }>(sql`select place_id::text as place_id, leaf_id, x, y from ${t.leaf}
         where place_id = any(${idArray})`);
  const now = new Map(
    current.map((row) => [
      row.id,
      project3857(Number(row.lng), Number(row.lat)),
    ]),
  );
  const was = new Map(leaves.map((row) => [row.place_id, row]));

  const refresh = new Set<string>();
  const touch = (mark: Mark) => refresh.add(`${mark.z}:${mark.id}`);

  for (const id of ids) {
    const p = now.get(id);
    const leaf = was.get(id);
    const moved =
      leaf !== undefined &&
      p !== undefined &&
      (p.x !== leaf.x || p.y !== leaf.y);
    if (leaf !== undefined && (p === undefined || moved)) {
      for (const mark of await removePlace(db, t, id, Number(leaf.leaf_id)))
        touch(mark);
    }
    if (p !== undefined && (leaf === undefined || moved)) {
      for (const mark of await addPlace(db, t, id, p.x, p.y)) touch(mark);
    }
    if (p !== undefined && leaf !== undefined && !moved) {
      // Renamed or re-rated: its chain's best place may change.
      for (const mark of await chainOf(db, t, Number(leaf.leaf_id)))
        touch(mark);
    }
  }
  await refreshBest(db, t, refresh);
};

/** The mark at (17, leafId) and every ancestor, bottom up. */
const chainOf = async (
  db: DbOrTx,
  t: IndexTables,
  leafId: number,
): Promise<Mark[]> => {
  const { rows } = await db.execute<{ z: number; id: string }>(sql`
    with recursive chain(z, id, parent_id) as (
      select c.z, c.id, c.parent_id from ${t.clusters} c
      where c.z = ${CLUSTER_MAX_ZOOM} and c.id = ${leafId}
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
): Promise<Mark[]> => {
  const chain = await chainOf(db, t, leafId);
  for (const mark of chain) {
    await db.execute(
      sql`delete from ${t.clusters} where z = ${mark.z} and id = ${mark.id} and n = 1`,
    );
    await db.execute(
      sql`update ${t.clusters} set n = n - 1 where z = ${mark.z} and id = ${mark.id}`,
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
 * Adds a place at (x, y): at each zoom from 17 down it joins the nearest mark
 * within the radius (and that mark's chain counts it), or becomes its own
 * mark there and goes on up. Returns the marks whose best must be refreshed.
 */
const addPlace = async (
  db: DbOrTx,
  t: IndexTables,
  placeId: string,
  x: number,
  y: number,
): Promise<Mark[]> => {
  let child: number | null = null;
  for (let z = CLUSTER_MAX_ZOOM; z >= 0; z -= 1) {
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
        insert into ${t.clusters} (z, id, x, y, n, best_id, parent_id, tx, ty)
        values (${z}, ${mark}, ${x}::float8, ${y}::float8, 1, ${placeId}::uuid, null,
                ${tile.tx}, ${tile.ty})`);
    }
    if (z === CLUSTER_MAX_ZOOM) {
      await db.execute(sql`insert into ${t.leaf} (place_id, leaf_id, x, y)
        values (${placeId}::uuid, ${mark}, ${x}::float8, ${y}::float8)`);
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
          sql`update ${t.clusters} set n = n + 1 where z = ${m.z} and id = ${m.id}`,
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
 * first so a parent reads its children's fresh bests.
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
  for (let z = CLUSTER_MAX_ZOOM; z >= 0; z -= 1) {
    const ids = byZoom.get(z);
    if (ids === undefined) continue;
    const marks = sql`${arrayLiteral(ids.sort((a, b) => a - b))}::bigint[]`;
    const members =
      z === CLUSTER_MAX_ZOOM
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
        order by m.mark, ${clusterOrderFor("mp")}
      ) b
      where c.z = ${z} and c.id = b.mark and c.best_id is distinct from b.place`);
  }
};
