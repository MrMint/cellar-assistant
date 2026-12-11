/**
 * The cluster index's rule and upkeep (mapperf P1's last bullet): counts sum to
 * `map_points` at every zoom; separation as ruling L15 states it (seeds never
 * nearer than the radius, hand-built groups' marks at least the radius apart, a
 * scatter's marks at least half of it, tile edges included); parents are
 * consistent; incremental
 * insert / move / delete / approve / deactivate / rename keep all of that, the
 * build is deterministic, and the swap shows readers one index or the other.
 */
import {
  clusterRadiusPxAt,
  MAP_TILE_PX,
  project3857,
  tileOf3857,
  WEB_MERCATOR_HALF_WORLD,
} from "@cellar-assistant/contracts";
import { createDb } from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "./db.ts";
import {
  AREA_SHARE,
  applyPlacesChanged,
  BUILD_STALE_MS,
  buildIsLive,
  claimMapIndexBuild,
  clusterOrderFor,
  clusterZooms,
  INDEX_MAX_ZOOM,
  KIND_SLOTS,
  kindSlotOf,
  type Level,
  MapIndexReplayBehindError,
  placesLevel,
  radius3857,
  readMapIndexState,
  rebuildMapIndex,
  replayPending,
} from "./map-index.ts";
import { seedPlace } from "./search-testing.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  testDatabaseName,
  testDatabaseUrl,
  testDb,
  withTestDb,
} from "./testing.ts";

const { skip } = await resolveTestDatabase();

/* -------------------------------------------------------------------------- */
/* Pure clustering                                                             */
/* -------------------------------------------------------------------------- */

/** mulberry32: a seeded generator, so a failing case can be replayed. */
const rng = (seed: number) => {
  let state = seed;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Dense blobs at several scales, some straddling tile edges (x = 0, y = 0). */
const syntheticPlaces = (count: number, seed: number) => {
  const random = rng(seed);
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const centres = [
    [0, 0, 60],
    [0, 0, 3_000],
    [-9_950_000, 5_320_000, 400],
    [-9_950_000, 5_320_000, 40_000],
    [15_550_000, 4_250_000, 2_000_000],
  ] as const;
  for (let i = 0; i < count; i += 1) {
    const [cx, cy, spread] = centres[i % centres.length] ?? [0, 0, 1];
    x[i] = cx + (random() - 0.5) * spread;
    y[i] = cy + (random() - 0.5) * spread;
  }
  return placesLevel(x, y);
};

const centre = (level: Level, m: number) => {
  const n = level.n[m] ?? 1;
  return { x: (level.sx[m] ?? 0) / n, y: (level.sy[m] ?? 0) / n };
};

const closest = (points: readonly { x: number; y: number }[]): number => {
  let best = Number.POSITIVE_INFINITY;
  for (const [a, p] of points.entries()) {
    for (const q of points.slice(a + 1)) {
      best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
    }
  }
  return best;
};

const centres = (level: Level) =>
  Array.from({ length: level.count }, (_, m) => centre(level, m));

/** Each mark's seed: the first (best) item that claimed it. */
const seeds = (items: Level, parent: Int32Array, marks: Level) => {
  const out: { x: number; y: number }[] = new Array(marks.count);
  for (let i = 0; i < items.count; i += 1) {
    const m = parent[i] ?? 0;
    if (out[m] === undefined) out[m] = centre(items, i);
  }
  return out;
};

describe("the cluster rule, in memory", () => {
  const places = syntheticPlaces(3_000, 7);
  const zooms = [...clusterZooms(places)];

  it("visits every zoom from 12 down to 0 (L17)", () => {
    expect(zooms.map((step) => step.z)).toEqual(
      Array.from({ length: INDEX_MAX_ZOOM + 1 }, (_, i) => INDEX_MAX_ZOOM - i),
    );
  });

  it("folds by the zoom's own radius: big zoomed out, thinner toward z12 (L17)", () => {
    // Two places 100 px apart at z10 (at z10's scale): within z8's 120 px, past
    // z10's 90 px, so they are one mark at z8 and below and two from z10 up.
    const px10 = (2 * WEB_MERCATOR_HALF_WORLD) / (MAP_TILE_PX * 2 ** 10);
    const pair = placesLevel(
      Float64Array.from([1_000, 1_000 + 100 * px10]),
      Float64Array.from([2_000, 2_000]),
    );
    const counts = new Map(
      [...clusterZooms(pair)].map((step) => [step.z, step.marks.count]),
    );
    expect(counts.get(12)).toBe(2);
    expect(counts.get(10)).toBe(2);
    // z9 is 120 px at half z10's scale: 50 px apart, folded.
    expect(counts.get(9)).toBe(1);
    expect(counts.get(0)).toBe(1);
    for (let z = 0; z <= INDEX_MAX_ZOOM; z += 1) {
      expect(radius3857(z)).toBeCloseTo(
        (clusterRadiusPxAt(z) * 2 * WEB_MERCATOR_HALF_WORLD) /
          (MAP_TILE_PX * 2 ** z),
      );
    }
  });

  it("counts every place once at every zoom, and each mark's n is its items' n", () => {
    for (const { items, parent, marks } of zooms) {
      let total = 0;
      for (let m = 0; m < marks.count; m += 1) total += marks.n[m] ?? 0;
      expect(total).toBe(places.count);
      const sums = new Int32Array(marks.count);
      for (let i = 0; i < items.count; i += 1) {
        const p = parent[i] ?? -1;
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThan(marks.count);
        sums[p] = (sums[p] ?? 0) + (items.n[i] ?? 0);
      }
      expect([...sums]).toEqual([...marks.n]);
    }
  });

  it("never seeds two marks of a zoom nearer than the radius, tile edges included", () => {
    for (const { z, items, parent, marks } of zooms) {
      expect(
        closest(seeds(items, parent, marks)),
        `zoom ${z}`,
      ).toBeGreaterThanOrEqual(radius3857(z));
    }
  });

  it("leaves a scatter's marks at least half the radius apart (L15)", () => {
    for (const { z, marks } of zooms) {
      expect(closest(centres(marks)), `zoom ${z}`).toBeGreaterThanOrEqual(
        radius3857(z) / 2,
      );
    }
  });

  it("leaves hand-built groups' marks at least the radius apart", () => {
    // Tight groups of four, 3 r(10) apart on a grid straddling x = 0 and y = 0.
    const step = 3 * radius3857(10);
    const tight = radius3857(INDEX_MAX_ZOOM) / 10;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let gx = -3; gx <= 3; gx += 1) {
      for (let gy = -3; gy <= 3; gy += 1) {
        for (const [dx, dy] of [
          [0, 0],
          [tight, 0],
          [0, tight],
          [tight, tight],
        ] as const) {
          xs.push(gx * step + step / 2 + dx);
          ys.push(gy * step + step / 2 + dy);
        }
      }
    }
    const groups = placesLevel(Float64Array.from(xs), Float64Array.from(ys));
    for (const { z, marks } of clusterZooms(groups)) {
      if (z < 10) continue;
      expect(marks.count, `zoom ${z}`).toBe(49);
      expect(closest(centres(marks)), `zoom ${z}`).toBeGreaterThanOrEqual(
        radius3857(z),
      );
    }
  });

  it("keeps each mark's best place, best first", () => {
    for (const { items, parent, marks } of zooms) {
      const best = new Int32Array(marks.count).fill(2 ** 30);
      for (let i = 0; i < items.count; i += 1) {
        const p = parent[i] ?? 0;
        best[p] = Math.min(best[p] ?? 0, items.best[i] ?? 0);
      }
      expect([...best]).toEqual([...marks.best]);
      for (let m = 1; m < marks.count; m += 1) {
        expect(marks.best[m] ?? 0).toBeGreaterThan(marks.best[m - 1] ?? 0);
      }
    }
  });

  it("folds marks across a tile edge rather than keeping each tile's own", () => {
    // Two places 10 m either side of x = 0 (a tile edge at every zoom >= 1).
    const pair = placesLevel(Float64Array.of(-10, 10), Float64Array.of(5, 5));
    for (const { z, marks } of clusterZooms(pair)) {
      expect(marks.count, `zoom ${z}`).toBe(1);
    }
  });

  it("is deterministic", () => {
    const again = [...clusterZooms(syntheticPlaces(3_000, 7))];
    expect(again.length).toBe(zooms.length);
    for (const [k, step] of again.entries()) {
      const first = zooms[k];
      expect([...step.parent]).toEqual([...(first?.parent ?? [])]);
      expect([...step.marks.sx]).toEqual([...(first?.marks.sx ?? [])]);
      expect([...step.marks.sy]).toEqual([...(first?.marks.sy ?? [])]);
      expect([...step.marks.n]).toEqual([...(first?.marks.n ?? [])]);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* The index in the database                                                   */
/* -------------------------------------------------------------------------- */

type MarkRow = {
  z: number;
  id: string;
  x: number;
  y: number;
  n: number;
  best_id: string;
  parent_id: string | null;
  tx: number;
  ty: number;
  kinds: number[];
  area: string | null;
};

const readIndex = async (db: DbOrTx) => {
  const { rows: marks } = await db.execute<MarkRow>(sql`
    select z, id, x, y, n, best_id::text as best_id, parent_id, tx, ty, kinds, area
    from public.map_clusters order by z, id`);
  const { rows: leaves } = await db.execute<{
    place_id: string;
    leaf_id: string;
    kind: number;
  }>(sql`
    select place_id::text as place_id, leaf_id, kind from public.map_place_leaf order by place_id`);
  return { marks, leaves };
};

/**
 * Every invariant P1 names, checked from the rows: counts per zoom equal
 * `map_points`, n equals the children's n, parents exist one zoom up, best is
 * the best of a mark's places by the tie-break, (tx, ty) is the tile holding
 * the centre, and no two marks of a zoom are nearer than half the radius
 * (L15: a scatter's bound; an incremental change only adds marks where none is
 * within the radius, so it never tightens that).
 */
const expectExact = async (
  db: DbOrTx,
  /**
   * Fresh from a build: best places and areas exactly by the rule. After
   * incremental changes, "nearest the centre" above the leaf zoom and `area`
   * may drift until the next build (`refreshBest`); kinds never do.
   */
  { built = false }: { built?: boolean } = {},
) => {
  const { rows: ranked } = await db.execute<{
    id: string;
    rated: boolean;
    kind: string | null;
    locality: string | null;
    lng: number;
    lat: number;
  }>(
    sql`select mp.id::text as id, mp.rating is not null as rated, mp.kind, p.locality,
               ST_X(mp.location::geometry) as lng, ST_Y(mp.location::geometry) as lat
        from public.map_points mp join public.places p on p.id = mp.id
        order by ${clusterOrderFor("mp")}`,
  );
  const rank = new Map(ranked.map((row, i) => [row.id, i]));
  const placeRow = new Map(ranked.map((row) => [row.id, row]));
  const { marks, leaves } = await readIndex(db);

  expect(leaves.length).toBe(ranked.length);
  for (const leaf of leaves) {
    expect(rank.has(leaf.place_id)).toBe(true);
    expect(leaf.kind, `kind of ${leaf.place_id}`).toBe(
      kindSlotOf(placeRow.get(leaf.place_id)?.kind),
    );
  }

  const key = (z: number, id: string | number) => `${z}:${id}`;
  const byKey = new Map(marks.map((m) => [key(m.z, m.id), m]));
  // Each mark's places, built up from the leaves.
  const placesOf = new Map<string, string[]>();
  for (const leaf of leaves) {
    let mark = byKey.get(key(INDEX_MAX_ZOOM, leaf.leaf_id));
    expect(mark, `leaf of ${leaf.place_id}`).toBeDefined();
    while (mark !== undefined) {
      const k = key(mark.z, mark.id);
      placesOf.set(k, [...(placesOf.get(k) ?? []), leaf.place_id]);
      mark =
        mark.parent_id === null
          ? undefined
          : byKey.get(key(mark.z - 1, mark.parent_id));
    }
  }

  const merc = new Map(
    ranked.map((row) => [row.id, project3857(row.lng, row.lat)]),
  );
  /** The rule: the top-rated, else the nearest the mark's centre, then rank. */
  const bestOf = (members: readonly string[], m: MarkRow) => {
    const rated = members.filter((p) => placeRow.get(p)?.rated);
    const byRank = (p: string, q: string) =>
      (rank.get(p) ?? 0) - (rank.get(q) ?? 0);
    if (rated.length > 0) return [...rated].sort(byRank)[0];
    const d = (p: string) => {
      const at = merc.get(p) ?? { x: 0, y: 0 };
      return (at.x - m.x) ** 2 + (at.y - m.y) ** 2;
    };
    return [...members].sort((p, q) => d(p) - d(q) || byRank(p, q))[0];
  };
  const areaOf = (members: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const p of members) {
      const l = placeRow.get(p)?.locality?.trim() ?? "";
      if (l !== "") counts.set(l, (counts.get(l) ?? 0) + 1);
    }
    for (const [l, n] of counts) {
      if (n >= AREA_SHARE * members.length) return l;
    }
    return null;
  };

  for (let z = 0; z <= INDEX_MAX_ZOOM; z += 1) {
    const at = marks.filter((m) => m.z === z);
    expect(
      at.reduce((sum, m) => sum + m.n, 0),
      `zoom ${z} counts`,
    ).toBe(ranked.length);
    const r = radius3857(z);
    for (const [i, a] of at.entries()) {
      expect(placesOf.get(key(z, a.id))?.length ?? 0, `n of ${z}:${a.id}`).toBe(
        a.n,
      );
      const members = placesOf.get(key(z, a.id)) ?? [];
      const kinds = new Array<number>(KIND_SLOTS).fill(0);
      for (const p of members) {
        const k = kindSlotOf(placeRow.get(p)?.kind);
        kinds[k] = (kinds[k] ?? 0) + 1;
      }
      expect(a.kinds, `kinds of ${z}:${a.id}`).toEqual(kinds);
      expect(members, `best of ${z}:${a.id} is its own`).toContain(a.best_id);
      if (built || z === INDEX_MAX_ZOOM) {
        expect(a.best_id, `best of ${z}:${a.id}`).toBe(bestOf(members, a));
      }
      if (built) {
        expect(a.area, `area of ${z}:${a.id}`).toBe(areaOf(members));
      }
      expect({ tx: a.tx, ty: a.ty }).toEqual(tileOf3857(z, a.x, a.y));
      if (z === 0) expect(a.parent_id).toBeNull();
      else
        expect(
          byKey.has(key(z - 1, a.parent_id ?? "x")),
          `parent of ${z}:${a.id}`,
        ).toBe(true);
      for (const b of at.slice(i + 1)) {
        expect(
          Math.hypot(a.x - b.x, a.y - b.y),
          `zoom ${z} marks ${a.id} and ${b.id}`,
        ).toBeGreaterThanOrEqual(r / 2);
      }
    }
  }
  return { marks, leaves, places: ranked.length };
};

const perZoomCounts = async (db: DbOrTx) => {
  const { rows } = await db.execute<{
    z: number;
    n: string;
    marks: string;
  }>(sql`
    select z, sum(n) as n, count(*) as marks from public.map_clusters group by z order by z`);
  return rows.map((row) => ({
    z: row.z,
    n: Number(row.n),
    marks: Number(row.marks),
  }));
};

/** Categories across every kind slot, the rest included. */
const SEED_CATEGORIES = [
  "coffee_shop",
  "bar",
  "italian_restaurant",
  "hotel",
  "wine_shop",
  "museum",
  "cafe",
  "brewery",
  "wine_bar",
];

/** Places around (lng, lat): a tight knot, a looser ring, a few strays. */
const seedArea = async (db: DbOrTx, lng: number, lat: number, tag: string) => {
  const ids: string[] = [];
  const random = rng(lng * 1000 + lat);
  for (let i = 0; i < 24; i += 1) {
    const spread = i < 8 ? 0.0002 : i < 16 ? 0.01 : 0.4;
    ids.push(
      await seedPlace(db, {
        name: `${tag} ${i}`,
        lng: lng + (random() - 0.5) * spread,
        lat: lat + (random() - 0.5) * spread,
        rating: i % 3 === 0 ? null : 1 + (i % 5),
        primaryCategory: SEED_CATEGORIES[i % SEED_CATEGORIES.length] ?? "bar",
        // The knot and the ring share a district, but for one ring place: the
        // knot's marks carry it (100%), the ring's at 15 of 16 (93.75%) too,
        // and a mark that takes in the strays does not.
        locality:
          i < 16 && i !== 12 ? `${tag} ward` : i === 12 ? "Elsewhere" : null,
      }),
    );
  }
  return ids;
};

const seedWorld = async (db: DbOrTx) => [
  // Straddling lng 0 / lat 0: a tile edge at every zoom from 1.
  ...(await seedArea(db, 0, 0, "Edge")),
  ...(await seedArea(db, -89.4, 43.07, "Madison")),
  ...(await seedArea(db, 139.7, 35.68, "Tokyo")),
  // Beyond the Mercator range: clamped to the edge (P1).
  await seedPlace(db, { name: "Pole", lng: 10, lat: 89.5 }),
];

const moveTo = (db: DbOrTx, id: string, lng: number, lat: number) =>
  db.execute(sql`update public.places
    set location = st_setsrid(st_makepoint(${lng}, ${lat}), 4326)::geography
    where id = ${id}::uuid`);

/**
 * A database of its own, cloned from this run's template (`test-db-setup.ts`
 * names the run database `<base><suffix>` and the template `<base>_template`),
 * for a test that must commit. Dropped by `drop`.
 */
const isolatedDatabase = async (tag: string) => {
  const suffix = process.env.ACTORS_TEST_RUN_SUFFIX ?? "";
  const runDb = testDatabaseName() ?? "cellar_test";
  const base =
    suffix !== "" && runDb.endsWith(suffix)
      ? runDb.slice(0, -suffix.length)
      : runDb;
  const name = `${runDb.slice(0, 50)}_${tag}`;
  const admin = testDb();
  for (let attempt = 0; ; attempt += 1) {
    try {
      await admin.execute(
        sql.raw(`create database "${name}" template "${base}_template"`),
      );
      break;
    } catch (error) {
      // Another run may be cloning the template this instant.
      if (attempt >= 20) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  const url = new URL(testDatabaseUrl());
  url.pathname = `/${name}`;
  const db = createDb(url.toString());
  return {
    db,
    url: url.toString(),
    drop: async () => {
      await db.$client.end();
      // DROP DATABASE cannot run in a transaction, so the pool's statement
      // timeout is lifted on one session rather than with SET LOCAL.
      const session = await admin.$client.connect();
      try {
        await session.query("set statement_timeout = 0");
        await session.query(`drop database if exists "${name}" with (force)`);
      } finally {
        await session.query("reset statement_timeout");
        session.release();
      }
    },
  };
};

/**
 * The harness's rollback transaction, at repeatable read: other files commit
 * places while this one runs (measured in the full suite: a place committed
 * between a rebuild and its check read as 75 points against 74 leaves), and
 * the invariants are about one snapshot of `map_points`.
 */
const inSnapshot = <T>(fn: (db: DbOrTx) => Promise<T>): Promise<T> =>
  withTestDb(async (db) => {
    await db.execute(sql`set transaction isolation level repeatable read`);
    return fn(db);
  });

/**
 * Each database test builds and rebuilds an index: under a loaded machine
 * (measured: load average 54 on 14 cores) that passes vitest's 5 s default.
 */
const DB_TEST_MS = 30_000;

describe.skipIf(skip)("the cluster index in the database", () => {
  afterAll(closeTestDb);

  it(
    "builds an exact index, clamping places beyond the Mercator range",
    async () => {
      await inSnapshot(async (db) => {
        await seedWorld(db);
        const result = await rebuildMapIndex(db, { writeRows: 7 });
        const { places, marks } = await expectExact(db, { built: true });
        // L18: the knots name their district; a mark with the strays does not.
        expect(marks.some((m) => m.area === "Tokyo ward")).toBe(true);
        expect(marks.some((m) => m.z === 0 && m.area === null)).toBe(true);
        expect(
          marks.some((m) => m.kinds.filter((k) => k > 0).length >= 3),
        ).toBe(true);
        expect(result.places).toBe(places);
        expect(result.marks).toBe(marks.length);
        expect(result.clamped).toBeGreaterThanOrEqual(1);
        expect(result.perZoom.reduce((a, b) => a + b, 0)).toBe(marks.length);
        const state = await readMapIndexState(db);
        expect(state.status).toBe("ready");
        expect(state.buildId).toBeNull();
        expect(state.marks).toBe(marks.length);
      });
    },
    DB_TEST_MS,
  );

  it(
    "names a cluster's best place by rating, else nearest its centre, never by name (F-1)",
    async () => {
      await inSnapshot(async (db) => {
        // Three unrated places in one z12 mark, the middle one at its centre;
        // by name, "Aardvark" would win.
        const d = 0.0004;
        const north = await seedPlace(db, {
          name: "Aardvark",
          lng: 20,
          lat: 10 + d,
        });
        const centre = await seedPlace(db, { name: "Zebra", lng: 20, lat: 10 });
        const south = await seedPlace(db, {
          name: "Mole",
          lng: 20,
          lat: 10 - d,
        });
        const bestAt12 = async () => {
          const { rows } = await db.execute<{ best: string; n: number }>(sql`
            select c.best_id::text as best, c.n from public.map_clusters c
            join public.map_place_leaf l on l.leaf_id = c.id and c.z = 12
            where l.place_id = ${north}::uuid`);
          return rows[0];
        };
        await rebuildMapIndex(db);
        expect(await bestAt12()).toEqual({ best: centre, n: 3 });
        await db.execute(
          sql`update public.places set rating = 3 where id = ${south}::uuid`,
        );
        await rebuildMapIndex(db);
        expect((await bestAt12())?.best).toBe(south);
        // Kept incrementally too: a better rating moves it.
        await db.execute(
          sql`update public.places set rating = 4 where id = ${north}::uuid`,
        );
        await applyPlacesChanged(db, [north]);
        expect((await bestAt12())?.best).toBe(north);
      });
    },
    DB_TEST_MS,
  );

  it(
    "replays the ids recorded during a build in bounded batches before the swap (F-3)",
    async () => {
      await inSnapshot(async (db) => {
        await seedWorld(db);
        await rebuildMapIndex(db);
        const buildId = await claimMapIndexBuild(db);
        expect(buildId).not.toBeNull();
        const ids: string[] = [];
        for (let i = 0; i < 7; i += 1) {
          ids.push(
            await seedPlace(db, { name: `Late ${i}`, lng: 5 + i, lat: 5 }),
          );
        }
        // placesChanged during the build: applied live and recorded.
        await applyPlacesChanged(db, ids);
        const pending = async () => {
          const { rows } = await db.execute<{ n: number }>(
            sql`select count(*)::int as n from public.map_index_pending`,
          );
          return rows[0]?.n ?? -1;
        };
        expect(await pending()).toBe(7);
        await replayPending(db, buildId ?? "", 2);
        // Batches of 2 while more than 2 are left: the swap's own
        // transaction gets at most one batch's worth.
        expect(await pending()).toBe(1);
        const { rows } = await db.execute<{ n: number }>(sql`
          select count(*)::int as n from public.map_place_leaf_next
          where place_id = any(${`{${ids.join(",")}}`}::uuid[])`);
        expect(rows[0]?.n).toBe(6);
        // And a build that replays in batches still swaps in an exact index.
        await db.execute(
          sql`update public.map_index_state set build_id = null`,
        );
        let late: string[] = [];
        await rebuildMapIndex(db, {
          replayRows: 2,
          onBeforeSwap: async () => {
            late = [];
            for (let i = 0; i < 5; i += 1) {
              late.push(
                await seedPlace(db, { name: `Later ${i}`, lng: 6 + i, lat: 6 }),
              );
            }
            await applyPlacesChanged(db, late);
          },
        });
        expect(await pending()).toBe(0);
        await expectExact(db);
      });
    },
    DB_TEST_MS,
  );

  it(
    "C2-4: the swap applies at most one batch under the lock, however large the build's backlog",
    async () => {
      await inSnapshot(async (db) => {
        await seedWorld(db);
        await rebuildMapIndex(db);
        const pending = async () => {
          const { rows } = await db.execute<{ n: number }>(
            sql`select count(*)::int as n from public.map_index_pending`,
          );
          return rows[0]?.n ?? -1;
        };
        const seedLate = async (prefix: string, count: number) => {
          const ids: string[] = [];
          for (let i = 0; i < count; i += 1) {
            ids.push(
              await seedPlace(db, {
                name: `${prefix} ${i}`,
                lng: -20 + (i % 40),
                lat: -10 + Math.floor(i / 40),
              }),
            );
          }
          await applyPlacesChanged(db, ids);
        };
        // 101 ids in batches of 2: past the old 40 rounds × 2, which left
        // the remaining 21 to the swap's transaction.
        const leftovers: number[] = [];
        await rebuildMapIndex(db, {
          replayRows: 2,
          onBeforeSwap: () => seedLate("Backlog", 101),
          onSwap: (n) => leftovers.push(n),
        });
        expect(leftovers).toHaveLength(1);
        expect(leftovers[0]).toBeLessThanOrEqual(2);
        expect(await pending()).toBe(0);
        await expectExact(db);
        // Ids that land between the last batch and the swap's lock: the swap
        // defers, replays again, and still applies one batch at most.
        let once = true;
        leftovers.length = 0;
        await rebuildMapIndex(db, {
          replayRows: 2,
          onBeforeSwapLock: async () => {
            if (!once) return;
            once = false;
            await seedLate("Between", 9);
          },
          onSwap: (n) => leftovers.push(n),
        });
        expect(leftovers).toHaveLength(1);
        expect(leftovers[0]).toBeLessThanOrEqual(2);
        await expectExact(db);
        // Writes that outrun the replay: the build fails, gives its claim
        // back and counts the failure, and the old index keeps serving.
        await expect(
          rebuildMapIndex(db, {
            replayRows: 2,
            replayDeadlineMs: 0,
            onBeforeSwapLock: () => seedLate("Outrun", 3),
          }),
        ).rejects.toBeInstanceOf(MapIndexReplayBehindError);
        const state = await readMapIndexState(db);
        expect(state.buildId).toBeNull();
        expect(state.status).toBe("ready");
        expect(state.failures).toBe(1);
      });
    },
    DB_TEST_MS,
  );

  it(
    "stamps a heartbeat while it builds, and a claim whose heartbeat stops goes stale (F-4)",
    async () => {
      await inSnapshot(async (db) => {
        await seedWorld(db);
        const beats: number[] = [];
        await rebuildMapIndex(db, {
          heartbeatMs: 20,
          onBeforeSwap: async () => {
            for (let i = 0; i < 3; i += 1) {
              await new Promise((done) => setTimeout(done, 60));
              const state = await readMapIndexState(db);
              beats.push(state.heartbeatAt?.getTime() ?? 0);
            }
          },
        });
        expect(beats.every((b) => b > 0)).toBe(true);
        expect(beats[2]).toBeGreaterThan(beats[0] ?? 0);
        const state = await readMapIndexState(db);
        expect(state.heartbeatAt).toBeNull();
        const now = Date.now();
        const claim = {
          ...state,
          buildId: "00000000-0000-0000-0000-000000000001",
          startedAt: new Date(now - 3 * 60 * 60 * 1000),
        };
        // Started hours ago but beating: live. Silent past the window: stale.
        expect(
          buildIsLive({ ...claim, heartbeatAt: new Date(now - 1000) }, now),
        ).toBe(true);
        expect(
          buildIsLive(
            { ...claim, heartbeatAt: new Date(now - BUILD_STALE_MS - 1) },
            now,
          ),
        ).toBe(false);
      });
    },
    DB_TEST_MS,
  );

  it(
    "holds z0..12 only (L17): every place's leaf is its z12 mark, and a z13 row is refused",
    async () => {
      await inSnapshot(async (db) => {
        await seedWorld(db);
        const result = await rebuildMapIndex(db);
        expect(result.perZoom).toHaveLength(13);
        const { rows } = await db.execute<{
          lo: number;
          hi: number;
          orphans: string;
        }>(sql`
          select (select min(z) from public.map_clusters) as lo,
                 (select max(z) from public.map_clusters) as hi,
                 (select count(*) from public.map_place_leaf l
                   where not exists (select 1 from public.map_clusters c
                                      where c.z = 12 and c.id = l.leaf_id)) as orphans`);
        expect(rows[0]).toEqual({ lo: 0, hi: 12, orphans: "0" });
        await expect(
          db.transaction(async (tx) => {
            await tx.execute(sql`
              insert into public.map_clusters (z, id, x, y, n, best_id, tx, ty)
              values (13, 999999, 0, 0, 1, gen_random_uuid(), 0, 0)`);
          }),
        ).rejects.toThrow();
      });
    },
    DB_TEST_MS,
  );

  it(
    "is deterministic: two builds of the same places write identical rows",
    async () => {
      await inSnapshot(async (db) => {
        await seedWorld(db);
        await rebuildMapIndex(db);
        const first = await readIndex(db);
        await rebuildMapIndex(db, { fetchRows: 5, writeRows: 3 });
        const second = await readIndex(db);
        expect(second).toEqual(first);
      });
    },
    DB_TEST_MS,
  );

  it(
    "stays exact through insert, move, delete, approve, deactivate and rename",
    async () => {
      await inSnapshot(async (db) => {
        const ids = await seedWorld(db);
        const pending = await seedPlace(db, {
          name: "Waiting",
          lng: -89.4001,
          lat: 43.0701,
          reviewStatus: "pending",
        });
        await rebuildMapIndex(db);
        await expectExact(db);

        // Insert: some next to a knot, some alone, one across the tile edge.
        const added = [
          await seedPlace(db, {
            name: "New knot",
            lng: -89.40001,
            lat: 43.07001,
            rating: 5,
          }),
          await seedPlace(db, { name: "New alone", lng: 20, lat: -30 }),
          await seedPlace(db, {
            name: "New edge",
            lng: 0.00001,
            lat: -0.00001,
          }),
        ];
        await applyPlacesChanged(db, added);
        await expectExact(db);

        // Move: across the world, and a short hop over the tile edge.
        await moveTo(db, ids[0] ?? "", 2.35, 48.85);
        await moveTo(db, ids[1] ?? "", -0.00002, 0.00003);
        await applyPlacesChanged(db, [ids[0] ?? "", ids[1] ?? ""]);
        await expectExact(db);

        // Delete a knot's best place and a stray.
        await db.execute(
          sql`delete from public.places where id in (${ids[30] ?? ""}::uuid, ${ids[47] ?? ""}::uuid)`,
        );
        await applyPlacesChanged(db, [ids[30] ?? "", ids[47] ?? ""]);
        await expectExact(db);

        // Approve a pending place; deactivate one.
        await db.execute(
          sql`update public.places set review_status = 'approved' where id = ${pending}::uuid`,
        );
        await db.execute(
          sql`update public.places set is_active = false where id = ${ids[2] ?? ""}::uuid`,
        );
        await applyPlacesChanged(db, [pending, ids[2] ?? ""]);
        await expectExact(db);

        // Rename and re-rate: chains re-pick their best place.
        await db.execute(
          sql`update public.places set name = 'AAA first', rating = 5 where id = ${ids[40] ?? ""}::uuid`,
        );
        await db.execute(
          sql`update public.places set rating = null where id = ${added[0] ?? ""}::uuid`,
        );
        await applyPlacesChanged(db, [ids[40] ?? "", added[0] ?? ""]);
        await expectExact(db);

        // At least once: a re-delivery changes nothing.
        const before = await readIndex(db);
        await applyPlacesChanged(db, [...ids, ...added, pending]);
        expect(await readIndex(db)).toEqual(before);

        // A rebuild may move marks, never counts.
        const counts = (await perZoomCounts(db)).map((c) => c.n);
        await rebuildMapIndex(db);
        await expectExact(db);
        expect((await perZoomCounts(db)).map((c) => c.n)).toEqual(counts);
      });
    },
    DB_TEST_MS,
  );

  it(
    "does nothing before the first build",
    async () => {
      await inSnapshot(async (db) => {
        const id = await seedPlace(db, { name: "Early", lng: 1, lat: 1 });
        await applyPlacesChanged(db, [id]);
        expect((await readIndex(db)).marks).toEqual([]);
      });
    },
    DB_TEST_MS,
  );

  it(
    "serves the old index until the swap, and carries changes made during the build",
    async () => {
      await inSnapshot(async (db) => {
        await seedWorld(db);
        await rebuildMapIndex(db);
        const old = await readIndex(db);
        const latecomer = await seedPlace(db, {
          name: "Latecomer",
          lng: 5,
          lat: 5,
        });
        const stale = await seedPlace(db, { name: "Stale", lng: 6, lat: 6 });
        let during: Awaited<ReturnType<typeof readIndex>> | null = null;
        await rebuildMapIndex(db, {
          onBeforeSwap: async () => {
            // Readers still see the old index, whole.
            during = await readIndex(db);
            // A change committed after the build's snapshot reaches the live index
            // now and the new one at the swap.
            await db.execute(
              sql`delete from public.places where id = ${stale}::uuid`,
            );
            const other = await seedPlace(db, {
              name: "During",
              lng: 7,
              lat: 7,
            });
            await applyPlacesChanged(db, [stale, other]);
          },
        });
        // Up to the swap, readers saw the old index exactly.
        expect(during).toEqual(old);
        const { leaves } = await expectExact(db);
        expect(leaves.some((leaf) => leaf.place_id === latecomer)).toBe(true);
        expect(leaves.length).toBe(old.leaves.length + 2);
        expect(leaves.some((leaf) => leaf.place_id === stale)).toBe(false);
        const { rows } = await db.execute<{ one: number }>(
          sql`select 1 as one from public.map_index_pending`,
        );
        expect(rows).toHaveLength(0);
      });
    },
    DB_TEST_MS,
  );

  it("never shows a concurrent reader a mix of two indexes", async () => {
    // Committed, because the point is a second connection — so in a database
    // of its own, cloned from this run's template, where no other test file's
    // transactions (or its lock) can see it or hold it up.
    const { db, url, drop } = await isolatedDatabase("swap");
    const reader = new pg.Client({ connectionString: url });
    await reader.connect();
    const seeded: string[] = [];
    try {
      for (let i = 0; i < 40; i += 1) {
        seeded.push(
          await seedPlace(db, {
            name: `Swap ${i}`,
            lng: -150 + (i % 8) * 0.3,
            lat: -50 + Math.floor(i / 8) * 0.3,
          }),
        );
      }
      await rebuildMapIndex(db);
      const total = async () =>
        (
          await db.execute<{ n: string }>(
            sql`select count(*) as n from public.map_points`,
          )
        ).rows[0]?.n;
      const first = Number(await total());
      for (let i = 0; i < 40; i += 1) {
        seeded.push(
          await seedPlace(db, {
            name: `Swap more ${i}`,
            lng: -140 + i * 0.01,
            lat: -45,
          }),
        );
      }
      const second = Number(await total());

      const seen = new Set<string>();
      let reading = true;
      const loop = (async () => {
        while (reading) {
          // One statement, one snapshot: every zoom's sum and the leaves.
          const { rows } = await reader.query<{
            sums: string;
            leaves: string;
          }>(`
            select (select string_agg(s::text, ',' order by z)
                    from (select z, sum(n) as s from public.map_clusters group by z) t) as sums,
                   (select count(*) from public.map_place_leaf)::text as leaves`);
          seen.add(`${rows[0]?.sums}|${rows[0]?.leaves}`);
        }
      })();
      await rebuildMapIndex(db);
      await new Promise((resolve) => setTimeout(resolve, 50));
      reading = false;
      await loop;

      const whole = (n: number) =>
        `${Array(INDEX_MAX_ZOOM + 1)
          .fill(n)
          .join(",")}|${n}`;
      for (const snapshot of seen) {
        expect([whole(first), whole(second)]).toContain(snapshot);
      }
      expect(seen.has(whole(second))).toBe(true);
    } finally {
      await reader.end();
      await drop();
    }
    // Cloning and dropping a database dominate: 35 s alone at load average 37.
  }, 180_000);
});
