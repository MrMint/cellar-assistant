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
  tileOf3857,
  WEB_MERCATOR_HALF_WORLD,
} from "@cellar-assistant/contracts";
import { createDb } from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "./db.ts";
import {
  applyPlacesChanged,
  clusterOrderSql,
  clusterZooms,
  INDEX_MAX_ZOOM,
  type Level,
  placesLevel,
  radius3857,
  readMapIndexState,
  rebuildMapIndex,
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
};

const readIndex = async (db: DbOrTx) => {
  const { rows: marks } = await db.execute<MarkRow>(sql`
    select z, id, x, y, n, best_id::text as best_id, parent_id, tx, ty
    from public.map_clusters order by z, id`);
  const { rows: leaves } = await db.execute<{
    place_id: string;
    leaf_id: string;
  }>(sql`
    select place_id::text as place_id, leaf_id from public.map_place_leaf order by place_id`);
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
const expectExact = async (db: DbOrTx) => {
  const { rows: ranked } = await db.execute<{ id: string }>(
    sql`select id::text as id from public.map_points order by ${clusterOrderSql}`,
  );
  const rank = new Map(ranked.map((row, i) => [row.id, i]));
  const { marks, leaves } = await readIndex(db);

  expect(leaves.length).toBe(ranked.length);
  for (const leaf of leaves) expect(rank.has(leaf.place_id)).toBe(true);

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
      const best = [...(placesOf.get(key(z, a.id)) ?? [])].sort(
        (p, q) => (rank.get(p) ?? 0) - (rank.get(q) ?? 0),
      )[0];
      expect(a.best_id, `best of ${z}:${a.id}`).toBe(best);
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
        const { places, marks } = await expectExact(db);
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
