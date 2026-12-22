/**
 * MC-tiles: `MapActor.tile` and `MapActor.inView` over `map_points`.
 *
 * The acceptance (DSB-14, L30): on a fixture box, the sum of the tile's
 * cluster counts and its points equals the "In view" total, and both equal the
 * places actually seeded there. Then the filters, the viewer's own places
 * under review, and the owner / friend / stranger × privacy matrix for the
 * tier-list filter on both reads (L31).
 *
 * The tiles are decoded here with a small MVT reader rather than a dependency:
 * the test needs layer names, feature properties and one point per feature.
 */
import { randomUUID } from "node:crypto";
import type {
  Ctx,
  MapBounds,
  PlacesTileArgs,
} from "@cellar-assistant/contracts";
import {
  CLUSTER_MAX_ZOOM,
  CLUSTER_NAMED_MAX,
  clusterRadiusPxAt,
  DOTS_KIND_PROP,
  ForbiddenError,
  MAP_KIND_CATEGORIES,
  MAP_KINDS,
  MARKS_CLUSTER_MAX_ZOOM,
  mapKindSlotOf,
  mapTileActorId,
  pageArgs,
  TILE_NAMED_POINTS_MAX,
  tileBounds,
  ValidationError,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, describe, expect, it } from "vitest";
import { MapActor } from "../actors/map-actor.ts";
import type { DbOrTx } from "./db.ts";
import { compareOrder, kindSlotSql, placeTownPoints } from "./map-tiles.ts";
import {
  seedCheckIn,
  seedFriendship,
  seedPlace,
  seedTierList,
  seedTierListPlace,
  seedVisit,
  seedWine,
} from "./search-testing.ts";
import {
  activate,
  closeTestDb,
  createActor,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "./testing.ts";

const { skip } = await resolveTestDatabase({ own: "map_tiles" });

/* -------------------------------------------------------------------------- */
/* A minimal MVT reader                                                        */
/* -------------------------------------------------------------------------- */

type Feature = {
  readonly props: Record<string, string | number | boolean>;
  /** Tile-local coordinates of the first point. */
  readonly point: readonly [number, number];
  /** Every point of the feature (a MultiPoint has several). */
  readonly points: readonly (readonly [number, number])[];
};

/** A point geometry's points: one MoveTo of `count`, then cumulative deltas. */
const pointsOf = (geometry: readonly number[]): [number, number][] => {
  const count = (geometry[0] ?? 0) >> 3;
  const out: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < count; i += 1) {
    x += zigzag(geometry[1 + 2 * i] ?? 0);
    y += zigzag(geometry[2 + 2 * i] ?? 0);
    out.push([x, y]);
  }
  return out;
};

class Reader {
  pos = 0;
  readonly buf: Uint8Array;
  constructor(buf: Uint8Array) {
    this.buf = buf;
  }
  get done() {
    return this.pos >= this.buf.length;
  }
  varint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const byte = this.buf[this.pos++] ?? 0;
      result += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return result;
      shift += 7;
    }
  }
  bytes(): Uint8Array {
    const length = this.varint();
    const out = this.buf.subarray(this.pos, this.pos + length);
    this.pos += length;
    return out;
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.bytes();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`wire type ${wire}`);
  }
}

const zigzag = (n: number) => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const readValue = (bytes: Uint8Array): string | number | boolean => {
  const r = new Reader(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (!r.done) {
    const tag = r.varint();
    const field = tag >> 3;
    if (field === 1) return text(r.bytes());
    if (field === 2) return view.getFloat32(r.pos, true);
    if (field === 3) return view.getFloat64(r.pos, true);
    if (field === 4 || field === 5) return r.varint();
    if (field === 6) return zigzag(r.varint());
    if (field === 7) return r.varint() === 1;
    r.skip(tag & 7);
  }
  throw new Error("empty value");
};

const packed = (bytes: Uint8Array): number[] => {
  const r = new Reader(bytes);
  const out: number[] = [];
  while (!r.done) out.push(r.varint());
  return out;
};

const decodeTile = (base64: string): Map<string, Feature[]> => {
  const layers = new Map<string, Feature[]>();
  const tile = new Reader(Buffer.from(base64, "base64"));
  while (!tile.done) {
    const tag = tile.varint();
    if (tag >> 3 !== 3) {
      tile.skip(tag & 7);
      continue;
    }
    const layer = new Reader(tile.bytes());
    let name = "";
    const keys: string[] = [];
    const values: (string | number | boolean)[] = [];
    const raw: { tags: number[]; geometry: number[] }[] = [];
    while (!layer.done) {
      const ltag = layer.varint();
      const field = ltag >> 3;
      if (field === 1) name = text(layer.bytes());
      else if (field === 3) keys.push(text(layer.bytes()));
      else if (field === 4) values.push(readValue(layer.bytes()));
      else if (field === 2) {
        const feature = new Reader(layer.bytes());
        let tags: number[] = [];
        let geometry: number[] = [];
        while (!feature.done) {
          const ftag = feature.varint();
          if (ftag >> 3 === 2) tags = packed(feature.bytes());
          else if (ftag >> 3 === 4) geometry = packed(feature.bytes());
          else feature.skip(ftag & 7);
        }
        raw.push({ tags, geometry });
      } else layer.skip(ltag & 7);
    }
    const features = raw.map(({ tags, geometry }): Feature => {
      const props: Feature["props"] = {};
      for (let i = 0; i < tags.length; i += 2) {
        const key = keys[tags[i] ?? -1];
        const value = values[tags[i + 1] ?? -1];
        if (key !== undefined && value !== undefined) props[key] = value;
      }
      return {
        props,
        point: [zigzag(geometry[1] ?? 0), zigzag(geometry[2] ?? 0)],
        points: pointsOf(geometry),
      };
    });
    layers.set(name, [...(layers.get(name) ?? []), ...features]);
  }
  return layers;
};

/* -------------------------------------------------------------------------- */
/* Fixture                                                                     */
/* -------------------------------------------------------------------------- */

const userCtx = (viewerId: string | null): Ctx => ({
  viewerId,
  kind: "user",
  requestId: "r",
});

/** A z10 tile over open ocean, so nothing but this file's rows is in it. */
const Z = 10;
const TX = 113;
const TY = 600;
const BOX = tileBounds(Z, TX, TY);

/** A point at fractions (fx east, fy south) of a box. */
const at = (box: MapBounds, fx: number, fy: number) => ({
  lng: box.west + (box.east - box.west) * fx,
  lat: box.north - (box.north - box.south) * fy,
});

const actorFor = (viewerId: string, db: DbOrTx) =>
  activate(createActor(MapActor, viewerId, db));

type Rows = { readonly rows: readonly unknown[] };

/**
 * `handle` with each `execute`, through any transaction it opens, run by
 * `around` (to count the rows a read returns, or to fail one).
 */
const spying = <T extends object>(
  handle: T,
  around: (query: SQL, run: () => Promise<Rows>) => Promise<Rows>,
): T =>
  new Proxy(handle, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      if (key === "execute") {
        return (query: SQL) => around(query, () => value.call(target, query));
      }
      if (key === "transaction") {
        return (run: (tx: object) => unknown, ...rest: unknown[]) =>
          value.call(target, (tx: object) => run(spying(tx, around)), ...rest);
      }
      return value.bind(target);
    },
  });

/** Whether a feature's centre is in its tile, not its buffer. */
const inside = (feature: Feature): boolean =>
  feature.point[0] >= 0 &&
  feature.point[0] < 4096 &&
  feature.point[1] >= 0 &&
  feature.point[1] < 4096;

const tileOf = async (
  db: DbOrTx,
  viewerId: string,
  args: Partial<PlacesTileArgs> = {},
) => {
  const actor = await actorFor(viewerId, db);
  const dto = await actor.tile(userCtx(viewerId), {
    z: Z,
    x: TX,
    y: TY,
    ...args,
  });
  const layers = decodeTile(dto.bytes);
  // A mark belongs to the tile holding its centre; the rest is MVT buffer, a
  // neighbour's mark drawn here so its disc is whole (mapperf P2).
  const all = {
    places: layers.get("places") ?? [],
    clusters: layers.get("clusters") ?? [],
    dots: layers.get("dots") ?? [],
  };
  const places = all.places.filter(inside);
  const clusters = all.clusters.filter(inside);
  // L17 / FR-6: from z13, the places a tile does not name are dots.
  const dots = all.dots.flatMap((f) =>
    f.points.filter((p) => inside({ ...f, point: p })),
  );
  const drawn =
    places.length +
    dots.length +
    clusters.reduce((sum, c) => sum + Number(c.props.count), 0);
  return { dto, places, clusters, dots, drawn, all };
};

const inViewOf = async (
  db: DbOrTx,
  viewerId: string,
  bounds: MapBounds = BOX,
  filters: PlacesTileArgs extends infer T
    ? Omit<Partial<T>, "z" | "x" | "y">
    : never = {},
  first = 100,
) => {
  const actor = await actorFor(viewerId, db);
  return actor.inView(
    userCtx(viewerId),
    { bounds, filters },
    pageArgs({ first }),
  );
};

/**
 * Twelve shared places in the tile: a tight group of five (one cluster at
 * z10), a group of three, and four scattered singles in their own cells. Plus
 * rows that must never count: one outside the tile, an inactive one, and a
 * stranger's pending place.
 */
const seedTile = async (db: DbOrTx) => {
  const viewer = await seedUser(db);
  const stranger = await seedUser(db);
  const ids: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    ids.push(
      await seedPlace(db, {
        name: `Group A ${i}`,
        ...at(BOX, 0.2 + i * 0.002, 0.2 + i * 0.002),
        rating: 4.5,
        primaryCategory: "wine_bar",
      }),
    );
  }
  for (let i = 0; i < 3; i += 1) {
    ids.push(
      await seedPlace(db, {
        name: `Group B ${i}`,
        ...at(BOX, 0.7 + i * 0.002, 0.3),
        rating: 3.0,
        primaryCategory: "brewery",
      }),
    );
  }
  const singles: readonly [number, number][] = [
    [0.05, 0.9],
    [0.4, 0.6],
    [0.9, 0.9],
    [0.6, 0.95],
  ];
  for (const [fx, fy] of singles) {
    ids.push(
      await seedPlace(db, {
        name: `Single ${fx}`,
        ...at(BOX, fx, fy),
        rating: null,
        primaryCategory: "coffee_shop",
      }),
    );
  }
  const outside = tileBounds(Z, TX + 1, TY);
  await seedPlace(db, { name: "Next tile", ...at(outside, 0.5, 0.5) });
  await seedPlace(db, {
    name: "Closed",
    ...at(BOX, 0.5, 0.5),
    isActive: false,
  });
  await seedPlace(db, {
    name: "Stranger pending",
    ...at(BOX, 0.55, 0.5),
    reviewStatus: "pending",
    createdBy: stranger,
  });
  return { viewer, stranger, ids };
};

describe.skipIf(skip)("map tiles (MC-tiles)", () => {
  afterAll(closeTestDb);

  describe("cluster counts equal the places they stand for (DSB-14, L30)", () => {
    it("tile clusters + points = In view total = the places seeded", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        const tile = await tileOf(db, viewer);
        const view = await inViewOf(db, viewer);
        expect(tile.drawn).toBe(ids.length);
        expect(view.total).toBe(ids.length);
        expect(view.totalCount).toBe(ids.length);
        expect(tile.clusters.map((c) => c.props.count).sort()).toEqual([3, 5]);
        expect(tile.places).toHaveLength(4);
      });
    });

    it("DSB-3: at a regional camera, In view counts every place the pins stand for", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        // Two dense groups (the "28" and "37" the old count missed) and a
        // spread, half of them at a low confidence the old browse dropped.
        const groups = [
          { n: 28, fx: 0.3, fy: 0.3 },
          { n: 37, fx: 0.7, fy: 0.6 },
          { n: 9, fx: 0.5, fy: 0.5 },
        ];
        let seeded = 0;
        for (const { n, fx, fy } of groups) {
          for (let i = 0; i < n; i += 1) {
            const spread = n === 9 ? 0.08 : 0.004;
            await seedPlace(db, {
              name: `Regional ${seeded}`,
              ...at(
                BOX,
                fx + ((i % 5) - 2) * spread,
                fy + (Math.floor(i / 5) - 2) * spread,
              ),
              confidence: seeded % 2 === 0 ? 0.1 : 0.9,
            });
            seeded += 1;
          }
        }
        // A regional zoom: the tile four levels up that holds BOX.
        const tile = await tileOf(db, viewer, {
          z: Z - 4,
          x: TX >> 4,
          y: TY >> 4,
        });
        const view = await inViewOf(db, viewer, BOX, {}, 10);
        expect(tile.drawn).toBe(seeded);
        expect(view.total).toBe(seeded);
        expect(view.entries).toHaveLength(10);
        expect(view.hasNextPage).toBe(true);
      });
    });

    it("the four child tiles add up to their parent", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        let sum = 0;
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ] as const) {
          const child = await tileOf(db, viewer, {
            z: Z + 1,
            x: TX * 2 + dx,
            y: TY * 2 + dy,
          });
          sum += child.drawn;
        }
        expect(sum).toBe(ids.length);
      });
    });

    it(`draws every place as a point above z${CLUSTER_MAX_ZOOM}`, async () => {
      await withTestDb(async (db) => {
        await seedTile(db);
        const viewer = await seedUser(db);
        // The z14 tile holding Group A's corner of the z10 tile.
        const scale = 2 ** (CLUSTER_MAX_ZOOM + 1 - Z);
        const x = TX * scale + Math.floor(0.2 * scale);
        const y = TY * scale + Math.floor(0.2 * scale);
        const tile = await tileOf(db, viewer, {
          z: CLUSTER_MAX_ZOOM + 1,
          x,
          y,
        });
        expect(tile.clusters).toHaveLength(0);
        expect(tile.places.length).toBe(tile.drawn);
        const view = await inViewOf(
          db,
          viewer,
          tileBounds(CLUSTER_MAX_ZOOM + 1, x, y),
        );
        expect(view.total).toBe(tile.drawn);
        expect(tile.drawn).toBeGreaterThan(0);
      });
    });

    it("an empty tile is empty, not an error", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const tile = await tileOf(db, viewer);
        expect(tile.dto).toEqual({ bytes: "", empty: true });
        expect((await inViewOf(db, viewer)).total).toBe(0);
      });
    });
  });

  describe("marks keep a radius apart (mapperf P2, L11)", () => {
    // L17: the zoom's radius in CSS px of a 512 px tile, in tile units (4096 across).
    const RADIUS = clusterRadiusPxAt(Z) * (4096 / 512);
    type Placed = { id: string; count: number; x: number; y: number };
    /** A tile's marks, buffer included, at world positions in z-tile units. */
    const placed = (
      tile: Awaited<ReturnType<typeof tileOf>>,
      x: number,
      y: number,
    ): Placed[] =>
      [...tile.all.clusters, ...tile.all.places].map((f) => ({
        id: String(f.props.id),
        count: Number(f.props.count ?? 1),
        x: x * 4096 + f.point[0],
        y: y * 4096 + f.point[1],
      }));
    /** Marks from several tiles: one per id, and every copy at one spot. */
    const union = (lists: Placed[][]): Placed[] => {
      const byId = new Map<string, Placed>();
      for (const mark of lists.flat()) {
        const seen = byId.get(mark.id);
        if (seen === undefined) byId.set(mark.id, mark);
        else {
          // MVT rounds to whole units; the copies agree to within one.
          expect(Math.abs(seen.x - mark.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(seen.y - mark.y)).toBeLessThanOrEqual(1);
          expect(seen.count).toBe(mark.count);
        }
      }
      return [...byId.values()];
    };
    const expectApart = (marks: Placed[], least = RADIUS) => {
      for (const [i, a] of marks.entries()) {
        for (const b of marks.slice(i + 1)) {
          // One unit of MVT rounding either side.
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
            least - 2,
          );
        }
      }
    };
    const seedAt = async (db: DbOrTx, box: MapBounds, fx: number, fy = 0.3) =>
      seedPlace(db, { name: `P ${fx} ${fy}`, ...at(box, fx, fy) });

    it("places within the radius are one mark, a place past it a pin", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        for (const fx of [0.245, 0.246, 0.254, 0.255]) {
          await seedAt(db, BOX, fx);
        }
        // ~0.22 of a 512 px tile, about 113 px from the group (radius 90 at z10).
        await seedAt(db, BOX, 0.47);
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count)).toEqual([4]);
        expect(tile.places).toHaveLength(1);
        expect(tile.drawn).toBe(5);
        expectApart(placed(tile, TX, TY));
      });
    });

    it("across a tile edge: one mark, drawn whole by both tiles, counted once", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const next = tileBounds(Z, TX + 1, TY);
        await seedAt(db, BOX, 0.995);
        await seedAt(db, BOX, 0.996);
        await seedAt(db, next, 0.004);
        const here = await tileOf(db, viewer);
        const there = await tileOf(db, viewer, { x: TX + 1 });
        // Each place in exactly one count, in the tile holding the mark.
        expect(here.drawn + there.drawn).toBe(3);
        expect([...here.clusters, ...there.clusters]).toHaveLength(1);
        // The mark's disc is in both tiles' features (the buffer).
        expect(here.all.clusters).toHaveLength(1);
        expect(there.all.clusters).toHaveLength(1);
        expectApart(union([placed(here, TX, TY), placed(there, TX + 1, TY)]));
        // In view still counts each place in the box it stands in.
        expect((await inViewOf(db, viewer, next)).total).toBe(1);
      });
    });

    it("a scatter over two tiles: every place drawn once, no two marks nearer than the radius", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        // A fixed scatter, denser near the shared edge.
        let seed = 7;
        const rand = () => {
          seed = (seed * 48271) % 2147483647;
          return seed / 2147483647;
        };
        let seeded = 0;
        for (let i = 0; i < 60; i += 1) {
          const box = i % 2 === 0 ? BOX : tileBounds(Z, TX + 1, TY);
          const edge = i % 2 === 0 ? 0.8 + 0.2 * rand() : 0.2 * rand();
          await seedPlace(db, {
            name: `Scatter ${i}`,
            ...at(box, i % 3 === 0 ? rand() : edge, rand()),
            rating: i % 4 === 0 ? null : 3 + rand(),
          });
          seeded += 1;
        }
        const here = await tileOf(db, viewer);
        const there = await tileOf(db, viewer, { x: TX + 1 });
        expect(here.drawn + there.drawn).toBe(seeded);
        const marks = union([placed(here, TX, TY), placed(there, TX + 1, TY)]);
        // supercluster keeps its seeds a radius apart, but a mark sits at its
        // places' mean and two can drift nearer (here 35 px): the index has
        // the same rule, so the bound on a scatter is half a radius.
        expectApart(
          marks.filter((m) => m.x < (TX + 2) * 4096),
          RADIUS / 2,
        );
      });
    });

    it("the viewer's own places under review obey the same rule (F-210, H5-196)", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const mine = (fx: number, reviewStatus: "pending" | "rejected") =>
          seedPlace(db, {
            name: `Mine ${fx}`,
            ...at(BOX, fx, 0.3),
            reviewStatus,
            createdBy: viewer,
          });
        // Two shared places, and one of mine a few px off.
        await seedAt(db, BOX, 0.245);
        await seedAt(db, BOX, 0.246);
        await mine(0.255, "pending");
        // Two of mine on one spot, away from anything: a cluster.
        await mine(0.6, "rejected");
        await mine(0.6, "pending");
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count).sort()).toEqual([2, 3]);
        expect(tile.places).toHaveLength(0);
        expect(tile.drawn).toBe(5);
        expect((await inViewOf(db, viewer)).total).toBe(5);
        expectApart(placed(tile, TX, TY));

        // Nobody else sees them, in a pin or in a count.
        const other = await seedUser(db);
        const theirs = await tileOf(db, other);
        expect(theirs.clusters.map((c) => c.props.count)).toEqual([2]);
        expect(theirs.drawn).toBe(2);
      });
    });

    it("the fixture tile keeps its counts and keeps its marks apart", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        const tile = await tileOf(db, viewer);
        expect(tile.drawn).toBe(ids.length);
        expectApart(placed(tile, TX, TY));
      });
    });
  });

  describe("the point features", () => {
    it("carry id, name, kind, band, rating, ratingCount, photoId, mine", async () => {
      await withTestDb(async (db) => {
        const { viewer } = await seedTile(db);
        const ranked = await seedPlace(db, {
          name: "My Ranked",
          ...at(BOX, 0.3, 0.8),
          rating: 4.0,
          primaryCategory: "wine_bar",
          createdBy: viewer,
        });
        const list = await seedTierList(db, { createdById: viewer });
        await seedTierListPlace(db, list, ranked, 4);
        const tile = await tileOf(db, viewer);
        const mine = tile.places.find((p) => p.props.id === ranked);
        expect(mine?.props).toMatchObject({
          id: ranked,
          name: "My Ranked",
          kind: "wine_bar",
          band: 4,
          rating: 4,
          ratingCount: 0,
          mine: true,
          reviewStatus: "approved",
        });
        const other = tile.places.find((p) => p.props.id !== ranked);
        expect(other?.props.mine).toBe(false);
        expect(other?.props.band).toBeUndefined();
        // The In view row carries the same band and the same count.
        const view = await inViewOf(db, viewer);
        const row = view.entries.find((e) => e.node.placeId === ranked)?.node;
        expect(row?.myBand).toBe(4);
        expect(view.total).toBe(tile.drawn);
      });
    });
  });

  describe("ranked and photo pins (H5-13, O-2, L32)", () => {
    /**
     * Singles ids[8..10] on two of the viewer's lists: "Big" (three places,
     * ranks 1–3 by band then position) and "Small" (ids[10] alone at band 5).
     */
    const seedRanked = async (db: DbOrTx) => {
      const seeded = await seedTile(db);
      const { viewer, ids } = seeded;
      const big = await seedTierList(db, { createdById: viewer, name: "Big" });
      await seedTierListPlace(db, big, ids[8] ?? "", 5, 0);
      await seedTierListPlace(db, big, ids[10] ?? "", 4, 1);
      await seedTierListPlace(db, big, ids[9] ?? "", 4, 0);
      const small = await seedTierList(db, {
        createdById: viewer,
        name: "Small",
      });
      await seedTierListPlace(db, small, ids[10] ?? "", 5, 0);
      return { ...seeded, big, small };
    };
    const propsOf = (
      places: readonly Feature[],
      id: string | undefined,
    ): Feature["props"] | undefined =>
      places.find((p) => p.props.id === id)?.props;

    it("a point carries its rank on the viewer's biggest list, and the best band", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedRanked(db);
        const { places } = await tileOf(db, viewer);
        expect(propsOf(places, ids[8])).toMatchObject({ rank: 1, band: 5 });
        expect(propsOf(places, ids[9])).toMatchObject({ rank: 2, band: 4 });
        // Rank 3 on Big (the biggest list), band 5 from Small (the best).
        expect(propsOf(places, ids[10])).toMatchObject({ rank: 3, band: 5 });
        // On none of the viewer's lists: neither property.
        expect(propsOf(places, ids[11])?.rank).toBeUndefined();
        expect(propsOf(places, ids[11])?.band).toBeUndefined();
      });
    });

    it("a one-list filter on the viewer's own list ranks on that list (the list you came from)", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids, big, small } = await seedRanked(db);
        const fromSmall = await tileOf(db, viewer, { tierListIds: [small] });
        expect(propsOf(fromSmall.places, ids[10])).toMatchObject({
          rank: 1,
          band: 5,
        });
        const fromBig = await tileOf(db, viewer, { tierListIds: [big] });
        expect(propsOf(fromBig.places, ids[10])).toMatchObject({
          rank: 3,
          band: 4,
        });
      });
    });

    it("fromListId ranks on the list the map was opened from, with no list filter (FR-16, C-3)", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids, small } = await seedRanked(db);
        // Near on: no tierListIds, so only fromListId names the list.
        const fromSmall = await tileOf(db, viewer, { fromListId: small });
        expect(propsOf(fromSmall.places, ids[10])).toMatchObject({
          rank: 1,
          band: 5,
        });
        // fromListId is not a filter: Big's places are still drawn.
        expect(propsOf(fromSmall.places, ids[8])).toMatchObject({ rank: 1 });
      });
    });

    it("fromListId on another person's list ranks nothing for the viewer", async () => {
      await withTestDb(async (db) => {
        const { viewer: owner, ids, small } = await seedRanked(db);
        await db.execute(
          sql`update public.tier_lists set privacy = 'PUBLIC' where id = ${small}::uuid`,
        );
        const other = await seedUser(db);
        const tile = await tileOf(db, other, { fromListId: small });
        for (const place of tile.places) {
          expect(place.props.rank).toBeUndefined();
          expect(place.props.band).toBeUndefined();
        }
        const mine = await tileOf(db, owner, { fromListId: small });
        expect(propsOf(mine.places, ids[10])).toMatchObject({ rank: 1 });
      });
    });

    it("never carries another person's rank or band, even through their public list", async () => {
      await withTestDb(async (db) => {
        const { viewer: owner, ids, big } = await seedRanked(db);
        await db.execute(
          sql`update public.tier_lists set privacy = 'PUBLIC' where id = ${big}::uuid`,
        );
        const other = await seedUser(db);
        const filtered = await tileOf(db, other, { tierListIds: [big] });
        expect(filtered.places.map((p) => p.props.id).sort()).toEqual(
          [ids[8], ids[9], ids[10]].sort(),
        );
        for (const tile of [filtered, await tileOf(db, other)]) {
          for (const place of tile.places) {
            expect(place.props.rank).toBeUndefined();
            expect(place.props.band).toBeUndefined();
          }
          for (const cluster of tile.clusters) {
            expect(cluster.props.rank).toBeUndefined();
            expect(cluster.props.band).toBeUndefined();
          }
        }
        // The owner still sees their own.
        const mine = await tileOf(db, owner, { tierListIds: [big] });
        expect(propsOf(mine.places, ids[8])).toMatchObject({ rank: 1 });
      });
    });

    it("a cluster carries its best band and its best place's name and rank", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        const list = await seedTierList(db, { createdById: viewer });
        await seedTierListPlace(db, list, ids[2] ?? "", 3, 0);
        await seedTierListPlace(db, list, ids[3] ?? "", 5, 0);
        const { clusters } = await tileOf(db, viewer);
        const groupA = clusters.find((c) => c.props.count === 5)?.props;
        expect(groupA).toMatchObject({ band: 5, name: "Group A 3", rank: 1 });
        // No place of Group B is ranked: the best by rating, then rating
        // count, then id, never the name (F-9, C-6).
        const byId = (from: number, to: number, label: string) => {
          const group = ids.slice(from, to);
          const first = [...group].sort()[0] ?? "";
          return `${label} ${group.indexOf(first)}`;
        };
        const groupB = clusters.find((c) => c.props.count === 3)?.props;
        expect(groupB?.name).toBe(byId(5, 8, "Group B"));
        expect(groupB?.band).toBeUndefined();
        expect(groupB?.rank).toBeUndefined();
        // Someone else sees the same cluster named by rating, without a band.
        const stranger = await seedUser(db);
        const theirs = (await tileOf(db, stranger)).clusters.find(
          (c) => c.props.count === 5,
        )?.props;
        expect(theirs?.name).toBe(byId(0, 5, "Group A"));
        expect(theirs?.band).toBeUndefined();
      });
    });

    it("a ranked place with a photo carries photoId beside its rank", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedRanked(db);
        const fileId = randomUUID();
        await db.execute(sql`
          insert into public.files (id, key, verified_at)
          values (${fileId}::uuid, ${`place-photo/${fileId}`}, now())
        `);
        await db.execute(sql`
          insert into public.place_google_photos
            (place_id, google_photo_name, storage_file_id, display_order)
          values (${ids[8] ?? ""}::uuid, 'places/p/photos/1', ${fileId}::uuid, 0)
        `);
        const { places } = await tileOf(db, viewer);
        expect(propsOf(places, ids[8])).toMatchObject({
          rank: 1,
          band: 5,
          photoId: fileId,
        });
      });
    });
  });

  describe("the viewer's own places under review (X27)", () => {
    it("are drawn for their creator, clustered like any place, and invisible to others", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        // Inside Group A's cell: counted in its disc (F-210), not a pin on it.
        const pending = await seedPlace(db, {
          name: "Mine pending",
          ...at(BOX, 0.201, 0.201),
          reviewStatus: "pending",
          createdBy: viewer,
        });
        const own = await tileOf(db, viewer);
        expect(own.places.find((p) => p.props.id === pending)).toBeUndefined();
        expect(own.clusters.map((c) => c.props.count).sort()).toEqual([3, 6]);
        // Above the cluster zoom it is a pin that says whose it is.
        const scale = 2 ** (CLUSTER_MAX_ZOOM + 1 - Z);
        const street = await tileOf(db, viewer, {
          z: CLUSTER_MAX_ZOOM + 1,
          x: TX * scale + Math.floor(0.201 * scale),
          y: TY * scale + Math.floor(0.201 * scale),
        });
        expect(
          street.places.find((p) => p.props.id === pending)?.props,
        ).toMatchObject({ mine: true, reviewStatus: "pending" });
        expect(own.drawn).toBe(ids.length + 1);
        expect((await inViewOf(db, viewer)).total).toBe(ids.length + 1);

        const other = await seedUser(db);
        expect((await tileOf(db, other)).drawn).toBe(ids.length);
        expect((await inViewOf(db, other)).total).toBe(ids.length);
      });
    });
  });

  describe("the filters, on both reads", () => {
    it("minRating, categories and visitStatus narrow tile and In view alike", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        const cases = [
          [{ minRating: 4 }, 5],
          [{ categories: ["brewery"] }, 3],
          [{ categories: ["brewery", "coffee_shop"] }, 7],
        ] as const;
        for (const [filters, expected] of cases) {
          const tile = await tileOf(db, viewer, filters);
          const view = await inViewOf(db, viewer, BOX, filters);
          expect([tile.drawn, view.total]).toEqual([expected, expected]);
        }

        await seedVisit(db, viewer, ids[0] ?? "", true);
        await seedVisit(db, viewer, ids[5] ?? "", true);
        // Somebody else's visit is not the viewer's.
        const stranger = await seedUser(db);
        await seedVisit(db, stranger, ids[6] ?? "", true);
        const visited = await tileOf(db, viewer, { visitStatus: "visited" });
        const unvisited = await inViewOf(db, viewer, BOX, {
          visitStatus: "unvisited",
        });
        expect(visited.drawn).toBe(2);
        expect(unvisited.total).toBe(ids.length - 2);
      });
    });

    it("F-77 (FR-11): visited includes the places you checked in at, on both reads", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        await seedVisit(db, viewer, ids[0] ?? "", true);
        // ids[1] is only on a check-in, as test2's five places were.
        const wine = await seedWine(db, viewer);
        const checkIn = await seedCheckIn(db, { userId: viewer, item: wine });
        await db.execute(
          sql`update public.check_ins set place_id = ${ids[1] ?? ""}::uuid where id = ${checkIn}::uuid`,
        );
        // A stranger's check-in is not the viewer's.
        const stranger = await seedUser(db);
        const theirs = await seedCheckIn(db, {
          userId: stranger,
          item: await seedWine(db, stranger, "Their wine"),
        });
        await db.execute(
          sql`update public.check_ins set place_id = ${ids[2] ?? ""}::uuid where id = ${theirs}::uuid`,
        );

        const tile = await tileOf(db, viewer, { visitStatus: "visited" });
        const view = await inViewOf(db, viewer, BOX, {
          visitStatus: "visited",
        });
        const unvisited = await inViewOf(db, viewer, BOX, {
          visitStatus: "unvisited",
        });
        expect([tile.drawn, view.total]).toEqual([2, 2]);
        expect(unvisited.total).toBe(ids.length - 2);
      });
    });

    it("pages In view best first, with offset cursors", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        const actor = await actorFor(viewer, db);
        const first = await actor.inView(
          userCtx(viewer),
          { bounds: BOX },
          pageArgs({ first: 5 }),
        );
        expect(first.entries.map((e) => e.node.rating)).toEqual([
          4.5, 4.5, 4.5, 4.5, 4.5,
        ]);
        expect(first.hasNextPage).toBe(true);
        const rest = await actor.inView(
          userCtx(viewer),
          { bounds: BOX },
          pageArgs({ first: 50, after: first.entries.at(-1)?.cursor }),
        );
        expect(rest.entries).toHaveLength(ids.length - 5);
        expect(rest.hasNextPage).toBe(false);
        expect(rest.total).toBe(ids.length);
      });
    });
  });

  describe("towns and list-map read the list, never the world (L8, DSB-20)", () => {
    /** The text of every statement `run` sends through `db`. */
    const recording = async (
      db: DbOrTx,
      run: (db: DbOrTx) => Promise<unknown>,
    ): Promise<string[]> => {
      const seen: string[] = [];
      const dialect = new PgDialect();
      // Reads run in a statement-timeout transaction (L5): follow it in.
      const watch = <T extends DbOrTx>(db: T): T =>
        new Proxy(db, {
          get(target, key, receiver) {
            if (key === "execute") {
              return (query: SQL) => {
                seen.push(dialect.sqlToQuery(query).sql);
                return target.execute(query);
              };
            }
            if (key === "transaction") {
              return (fn: (tx: DbOrTx) => Promise<unknown>) =>
                target.transaction((tx) => fn(watch(tx)));
            }
            return Reflect.get(target, key, receiver);
          },
        });
      const spy = watch(db);
      await run(spy);
      return seen;
    };

    const seedList = async (db: DbOrTx) => {
      const { viewer, stranger, ids } = await seedTile(db);
      const list = await seedTierList(db, { createdById: viewer });
      const closed = await seedPlace(db, {
        name: "Closed listed",
        ...at(BOX, 0.3, 0.3),
        isActive: false,
      });
      const strangers = await seedPlace(db, {
        name: "Stranger pending listed",
        ...at(BOX, 0.3, 0.35),
        reviewStatus: "pending",
        createdBy: stranger,
      });
      const mine = await seedPlace(db, {
        name: "Mine pending listed",
        ...at(BOX, 0.35, 0.3),
        reviewStatus: "pending",
        createdBy: viewer,
      });
      const listed = [...ids, closed, strangers, mine];
      for (const [i, id] of listed.entries()) {
        await seedTierListPlace(db, list, id, 3, i);
      }
      return { viewer, list, drawn: [...ids, mine] };
    };

    it("towns keep exactly what the map draws for that list", async () => {
      await withTestDb(async (db) => {
        const { viewer, list, drawn } = await seedList(db);
        const actor = await actorFor(viewer, db);
        const towns = await actor.towns(userCtx(viewer), {
          tierListIds: [list],
        });
        expect(towns.map((t) => t.placeId).sort()).toEqual([...drawn].sort());

        // DSB-20: list-map's In view and its pins come from the same read, so
        // a list whose places are in the box is never "In view 0".
        const tile = await tileOf(db, viewer, {
          tierListIds: [list],
          fromListId: list,
        });
        const view = await inViewOf(db, viewer, BOX, { tierListIds: [list] });
        expect([tile.drawn, view.total]).toEqual([drawn.length, drawn.length]);
      });
    });

    it("towns follow the map's filters", async () => {
      await withTestDb(async (db) => {
        const { viewer, list } = await seedList(db);
        const filters = {
          categories: ["brewery"],
          kinds: [],
          minRating: null,
          tierListFilter: { kind: "filter", ids: [list] },
          visitStatus: null,
        } as const;
        const towns = await placeTownPoints(db, userCtx(viewer), filters, 100);
        expect(towns).toHaveLength(3);
        const capped = await placeTownPoints(
          db,
          userCtx(viewer),
          { ...filters, categories: [] },
          2,
        );
        expect(capped).toHaveLength(2);
      });
    });

    it("the towns query starts from tier_list_items and never reads map_points", async () => {
      await withTestDb(async (db) => {
        const { viewer, list } = await seedList(db);
        const statements = await recording(db, (spy) =>
          actorFor(viewer, spy).then((actor) =>
            actor.towns(userCtx(viewer), { tierListIds: [list] }),
          ),
        );
        const towns = statements.filter((s) => s.includes("locality"));
        expect(towns).toHaveLength(1);
        const [query = ""] = towns;
        expect(query).not.toMatch(/map_points/);
        expect(query).toMatch(
          /with listed as materialized \(\s*select distinct tli\.place_id\s+from public\.tier_list_items tli/,
        );
        expect(query).toMatch(
          /join public\.places p on p\.id = listed\.place_id/,
        );
        expect(query).toMatch(/limit \$\d+\s*$/);
      });
    });
  });

  describe("tier-list privacy on tile and In view (L31)", () => {
    const scenario = async (
      db: DbOrTx,
      privacy: "PUBLIC" | "FRIENDS" | "PRIVATE",
    ) => {
      const { viewer: owner, ids } = await seedTile(db);
      const friend = await seedUser(db);
      const stranger = await seedUser(db);
      await seedFriendship(db, owner, friend);
      const list = await seedTierList(db, { createdById: owner, privacy });
      await seedTierListPlace(db, list, ids[0] ?? "", 5);
      await seedTierListPlace(db, list, ids[8] ?? "", 3);
      return { owner, friend, stranger, list };
    };

    const matrix = {
      PUBLIC: { owner: true, friend: true, stranger: true },
      FRIENDS: { owner: true, friend: true, stranger: false },
      PRIVATE: { owner: true, friend: false, stranger: false },
    } as const;

    for (const [privacy, sees] of Object.entries(matrix)) {
      for (const [who, visible] of Object.entries(sees)) {
        it(`${privacy}: the ${who} ${visible ? "sees the list's 2 places" : "gets nothing, not the whole box"}`, async () => {
          await withTestDb(async (db) => {
            const s = await scenario(db, privacy as keyof typeof matrix);
            const viewer = s[who as "owner" | "friend" | "stranger"];
            const tile = await tileOf(db, viewer, { tierListIds: [s.list] });
            const view = await inViewOf(db, viewer, BOX, {
              tierListIds: [s.list],
            });
            const expected = visible ? 2 : 0;
            expect([tile.drawn, view.total]).toEqual([expected, expected]);
            if (!visible) expect(tile.dto.empty).toBe(true);
          });
        });
      }
    }
  });

  describe("who may call", () => {
    it("refuses a viewer addressing another viewer's actor, on both reads", async () => {
      await withTestDb(async (db) => {
        const { viewer, stranger } = await seedTile(db);
        const actor = await actorFor(viewer, db);
        await expect(
          actor.tile(userCtx(stranger), { z: Z, x: TX, y: TY }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          actor.inView(userCtx(stranger), { bounds: BOX }, pageArgs()),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          actor.tile(userCtx(null), { z: Z, x: TX, y: TY }),
        ).rejects.toBeInstanceOf(ForbiddenError);
      });
    });

    it("refuses a tile that does not exist and a box that is not a box", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const actor = await actorFor(viewer, db);
        await expect(
          actor.tile(userCtx(viewer), { z: 2, x: 4, y: 0 }),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
          actor.inView(
            userCtx(viewer),
            { bounds: { west: 1, south: 0, east: 0, north: 1 } },
            pageArgs(),
          ),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });
  });
  // Each test seeds a chain of index rows per place before it reads: tens of
  // inserts, past vitest's 5 s default under a loaded suite.
  describe("the cluster index (mapperf P2, L14)", { timeout: 30_000 }, () => {
    const R = 20037508.342789244;
    const W = (2 * R) / 2 ** Z;
    const merc = (lng: number, lat: number) => ({
      x: (lng / 180) * R,
      y:
        (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R) / Math.PI,
    });
    let nextId = 1000;
    const insertMark = async (
      db: DbOrTx,
      m: {
        z: number;
        id: number;
        x: number;
        y: number;
        n: number;
        best: string;
        parent: number | null;
        /** Places per MAP_KINDS slot, the rest last (L18). */
        kinds?: readonly number[];
        area?: string;
      },
    ) => {
      const w = (2 * R) / 2 ** m.z;
      const kinds = sql.raw(
        `'{${(m.kinds ?? [0, 0, 0, 0, 0, 0, 0, m.n]).join(",")}}'::integer[]`,
      );
      await db.execute(sql`
        insert into public.map_clusters (z, id, x, y, n, best_id, parent_id, tx, ty, kinds, area)
        values (${m.z}, ${m.id}, ${m.x}, ${m.y}, ${m.n}, ${m.best}::uuid,
                ${m.parent}, ${Math.floor((m.x + R) / w)}, ${Math.floor((R - m.y) / w)},
                ${kinds}, ${m.area ?? null})
      `);
    };
    /** A place's chain of lone marks from the index's deepest zoom up to `parent` at Z. */
    const chain = async (
      db: DbOrTx,
      place: string,
      lng: number,
      lat: number,
      parent: number,
    ) => {
      const { x, y } = merc(lng, lat);
      let above = parent;
      for (let z = Z + 1; z <= MARKS_CLUSTER_MAX_ZOOM; z += 1) {
        const id = nextId++;
        await insertMark(db, { z, id, x, y, n: 1, best: place, parent: above });
        above = id;
      }
      await db.execute(sql`
        insert into public.map_place_leaf (place_id, leaf_id, x, y)
        values (${place}::uuid, ${above}, ${x}, ${y})
      `);
    };
    /**
     * Three places in a group and one apart, indexed at Z as a cluster (n set
     * to 7 on purpose: the tile reads the index, not the places) and a pin,
     * plus the world mark at z0 that says the index is built.
     */
    const seedIndexed = async (db: DbOrTx, built = true) => {
      const viewer = await seedUser(db);
      const group = [0.3, 0.301, 0.302].map((f) => at(BOX, f, 0.4));
      const ids: string[] = [];
      for (const [i, p] of group.entries()) {
        ids.push(
          await seedPlace(db, {
            name: `Indexed ${i}`,
            ...p,
            rating: 4 - i * 0.1,
            primaryCategory: "wine_bar",
          }),
        );
      }
      const lone = at(BOX, 0.7, 0.7);
      const loneId = await seedPlace(db, {
        name: "Indexed lone",
        ...lone,
        rating: 3.5,
        primaryCategory: "brewery",
      });
      if (!built) return { viewer, ids, loneId };
      const c = merc(group[1]?.lng ?? 0, group[1]?.lat ?? 0);
      await insertMark(db, {
        z: Z,
        id: 1,
        x: c.x,
        y: c.y,
        n: 7,
        best: ids[0] ?? "",
        parent: null,
      });
      const l = merc(lone.lng, lone.lat);
      await insertMark(db, {
        z: Z,
        id: 2,
        x: l.x,
        y: l.y,
        n: 1,
        best: loneId,
        parent: null,
      });
      await insertMark(db, {
        z: 0,
        id: 1,
        x: 0,
        y: 0,
        n: 8,
        best: ids[0] ?? "",
        parent: null,
      });
      for (const [i, id] of ids.entries()) {
        await chain(db, id, group[i]?.lng ?? 0, group[i]?.lat ?? 0, 1);
      }
      await chain(db, loneId, lone.lng, lone.lat, 2);
      return { viewer, ids, loneId };
    };

    it("an unfiltered tile draws the index's marks: its counts, its best place, a pin's props", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids, loneId } = await seedIndexed(db);
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props)).toEqual([
          { id: `${Z}/1`, count: 7, name: "Indexed 0" },
        ]);
        expect(tile.places.map((p) => p.props)).toEqual([
          {
            id: loneId,
            name: "Indexed lone",
            kind: "brewery",
            rating: 3.5,
            ratingCount: 0,
            mine: false,
            reviewStatus: "approved",
            prio: 1,
          },
        ]);
        expect(ids).toHaveLength(3);
      });
    });

    it("a cluster holding a ranked place takes its band and name, through the chain", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids, loneId } = await seedIndexed(db);
        const list = await seedTierList(db, { createdById: viewer });
        await seedTierListPlace(db, list, ids[2] ?? "", 5, 0);
        await seedTierListPlace(db, list, ids[1] ?? "", 2, 0);
        await seedTierListPlace(db, list, loneId, 3, 0);
        const tile = await tileOf(db, viewer);
        expect(tile.clusters[0]?.props).toMatchObject({
          count: 7,
          name: "Indexed 2",
          band: 5,
          rank: 1,
        });
        expect(tile.places[0]?.props).toMatchObject({
          id: loneId,
          band: 3,
          rank: 2,
        });
        // Nobody else's ranks: a stranger sees the best place, no band.
        const stranger = await seedUser(db);
        const theirs = await tileOf(db, stranger);
        expect(theirs.clusters[0]?.props).toEqual({
          id: `${Z}/1`,
          count: 7,
          name: "Indexed 0",
        });
        expect(theirs.places[0]?.props.band).toBeUndefined();
      });
    });

    it("the viewer's own unshared places fold into a mark within the radius, else are pins", async () => {
      await withTestDb(async (db) => {
        const { viewer } = await seedIndexed(db);
        const near = await seedPlace(db, {
          name: "Mine near",
          ...at(BOX, 0.305, 0.4),
          reviewStatus: "pending",
          createdBy: viewer,
        });
        const far = await seedPlace(db, {
          name: "Mine far",
          ...at(BOX, 0.1, 0.9),
          reviewStatus: "rejected",
          createdBy: viewer,
        });
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count)).toEqual([8]);
        expect(tile.places.find((p) => p.props.id === near)).toBeUndefined();
        expect(
          tile.places.find((p) => p.props.id === far)?.props,
        ).toMatchObject({ mine: true, reviewStatus: "rejected" });
        // Nobody else's unshared places reach anyone's tile.
        const other = await seedUser(db);
        const theirs = await tileOf(db, other);
        expect(theirs.clusters.map((c) => c.props.count)).toEqual([7]);
        expect(theirs.places.map((p) => p.props.id)).not.toContain(far);
      });
    });

    it("a filtered tile and a tile past z17 are drawn live, not from the index", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedIndexed(db);
        const list = await seedTierList(db, { createdById: viewer });
        for (const id of ids) await seedTierListPlace(db, list, id, 3, 0);
        const filtered = await tileOf(db, viewer, { tierListIds: [list] });
        expect(filtered.clusters.map((c) => c.props.count)).toEqual([3]);
        expect(filtered.drawn).toBe(3);
        const rated = await tileOf(db, viewer, { minRating: 3.95 });
        expect(rated.drawn).toBe(1);
      });
    });

    describe("kind chips and the mark's kinds (FR-8, L18)", () => {
      // MAP_KINDS: food, bar, beer, wine, coffee, shop, hotel, then the rest.
      // The cluster is 5 wine and 2 food (n 7); the lone pin is a brewery.
      const seedKinds = async (db: DbOrTx) => {
        const seeded = await seedIndexed(db);
        await db.execute(sql`
          update public.map_clusters set kinds = '{2,0,0,5,0,0,0,0}', area = 'Old Town'
          where z = ${Z} and id = 1`);
        await db.execute(sql`
          update public.map_clusters set kinds = '{0,0,1,0,0,0,0,0}'
          where z = ${Z} and id = 2`);
        // The world is mostly food (100 of 110). 5 of 7 wine is "mostly
        // wine": a majority (L20) and far above wine's 5% of all (L21).
        await db.execute(sql`
          update public.map_clusters set kinds = '{100,0,1,5,4,0,0,0}', n = 110
          where z = 0 and id = 1`);
        return seeded;
      };

      it("a chip-filtered mark is the index's mark, its count summed over the chosen kinds", async () => {
        await withTestDb(async (db) => {
          const { viewer, loneId } = await seedKinds(db);
          const wine = await tileOf(db, viewer, { kinds: ["wine"] });
          // From the index (live would count the 3 places), named by its best
          // place, which is a wine bar.
          expect(wine.clusters.map((c) => c.props)).toEqual([
            // L20: the tile's only area tells nothing apart, so it is dropped.
            { id: `${Z}/1`, count: 5, name: "Indexed 0" },
          ]);
          expect(wine.places).toEqual([]);
          const both = await tileOf(db, viewer, { kinds: ["food", "wine"] });
          expect(both.clusters.map((c) => c.props.count)).toEqual([7]);
          // The best place is not food: the food count stands, unnamed.
          const food = await tileOf(db, viewer, { kinds: ["food"] });
          expect(food.clusters.map((c) => c.props)).toEqual([
            { id: `${Z}/1`, count: 2 },
          ]);
          expect(food.places).toEqual([]);
          // A mark with none of the chosen kinds is not drawn.
          const beer = await tileOf(db, viewer, { kinds: ["beer"] });
          expect(beer.clusters).toEqual([]);
          expect(beer.places.map((p) => p.props.id)).toEqual([loneId]);
          const coffee = await tileOf(db, viewer, { kinds: ["coffee"] });
          expect(coffee.drawn).toBe(0);
        });
      });

      it("an unfiltered cluster says what it mostly is (L20, L21)", async () => {
        await withTestDb(async (db) => {
          const { viewer } = await seedKinds(db);
          const tile = await tileOf(db, viewer);
          expect(tile.clusters.map((c) => c.props)).toEqual([
            { id: `${Z}/1`, count: 7, name: "Indexed 0", lead: "wine" },
          ]);
          // A chip already says the kind: no lead on a filtered mark.
          const wine = await tileOf(db, viewer, { kinds: ["wine", "food"] });
          expect(wine.clusters[0]?.props.lead).toBeUndefined();
        });
      });

      it("L20/L21: a kind leads only as a majority, and an unusual one", async () => {
        await withTestDb(async (db) => {
          const { viewer } = await seedKinds(db);
          const leadAt = async (kinds: string) => {
            await db.execute(sql`
              update public.map_clusters set kinds = ${sql.raw(`'${kinds}'`)}
              where z = ${Z} and id = 1`);
            return (await tileOf(db, viewer)).clusters[0]?.props.lead;
          };
          // 90% food in a world that is 91% food: a majority, not unusual.
          expect(await leadAt("{9,0,0,0,0,0,0,1}")).toBeUndefined();
          // 60% coffee against the world's 4%:
          expect(await leadAt("{2,1,0,0,6,0,0,1}")).toBe("coffee");
          // 40% beer, unusual but no majority:
          expect(await leadAt("{1,2,4,1,1,0,0,1}")).toBeUndefined();
          // The rest slot never leads.
          expect(await leadAt("{0,0,0,0,0,0,0,10}")).toBeUndefined();
        });
      });

      it("L20: a tile's areas show only where they tell its clusters apart", async () => {
        await withTestDb(async (db) => {
          const { viewer } = await seedKinds(db);
          // The lone pin's mark becomes a big cluster beside the first.
          await db.execute(sql`
            update public.map_clusters set n = 30 where z = ${Z} and id = 2`);
          const areasWith = async (a: string, b: string) => {
            await db.execute(sql`
              update public.map_clusters set area = case id when 1 then ${a}::text else ${b}::text end
              where z = ${Z} and id in (1, 2)`);
            const tile = await tileOf(db, viewer);
            return tile.clusters
              .map((c) => [c.props.id, c.props.area])
              .sort(([x], [y]) => String(x).localeCompare(String(y)));
          };
          // Two Tokyo wards: both keep theirs.
          expect(await areasWith("Shibuya", "Minato")).toEqual([
            [`${Z}/1`, "Shibuya"],
            [`${Z}/2`, "Minato"],
          ]);
          // Only "Chicago": none shows it.
          expect(await areasWith("Chicago", "Chicago")).toEqual([
            [`${Z}/1`, undefined],
            [`${Z}/2`, undefined],
          ]);
        });
      });

      it("C2-7: a chip-filtered mark of one place draws as that place's pin, at the place", async () => {
        await withTestDb(async (db) => {
          const { viewer, ids } = await seedIndexed(db);
          // The cluster's third place is a restaurant: 2 wine and 1 food.
          const food = ids[2] ?? "";
          await db.execute(sql`
            update public.places set categories = '{thai_restaurant}'
            where id = ${food}::uuid`);
          await db.execute(sql`
            update public.map_clusters set kinds = '{1,0,0,2,0,0,0,0}'
            where z = ${Z} and id = 1`);
          await db.execute(sql`
            update public.map_clusters set kinds = '{0,0,0,1,0,0,0,0}'
            where z > ${Z} and best_id = any(${`{${ids[0]},${ids[1]}}`}::uuid[])`);
          await db.execute(sql`
            update public.map_clusters set kinds = '{1,0,0,0,0,0,0,0}'
            where z > ${Z} and best_id = ${food}::uuid`);
          await db.execute(sql`
            update public.map_place_leaf set kind = 0 where place_id = ${food}::uuid`);
          await db.execute(sql`
            update public.map_place_leaf set kind = 3
            where place_id = any(${`{${ids[0]},${ids[1]}}`}::uuid[])`);
          const tile = await tileOf(db, viewer, { kinds: ["food"] });
          // Not a cluster of "1" (unnamed: the cluster's best is a wine bar).
          expect(tile.clusters).toEqual([]);
          expect(tile.places.map((p) => [p.props.id, p.props.name])).toEqual([
            [food, "Indexed 2"],
          ]);
          // At the place's own position, not the cluster's.
          const leaf = await db.execute<{ x: number; y: number }>(sql`
            select x, y from public.map_place_leaf where place_id = ${food}::uuid`);
          const mark = await db.execute<{ x: number; y: number }>(sql`
            select x, y from public.map_clusters where z = ${Z} and id = 1`);
          expect(leaf.rows[0]).not.toEqual(mark.rows[0]);
          // Still a cluster when two places pass.
          const wine = await tileOf(db, viewer, { kinds: ["wine"] });
          expect(wine.clusters.map((c) => c.props.count)).toEqual([2]);
          expect(wine.places).toEqual([]);
        });
      });

      it("ranked and own places pass the chips by their primary kind", async () => {
        await withTestDb(async (db) => {
          const { viewer, ids, loneId } = await seedKinds(db);
          const list = await seedTierList(db, { createdById: viewer });
          await seedTierListPlace(db, list, ids[1] ?? "", 5, 0);
          await seedTierListPlace(db, list, loneId, 3, 0);
          const mine = await seedPlace(db, {
            name: "Mine coffee",
            ...at(BOX, 0.1, 0.9),
            reviewStatus: "pending",
            createdBy: viewer,
            primaryCategory: "cafe",
          });
          const food = await tileOf(db, viewer, { kinds: ["food"] });
          // The wine bar's band does not reach a food-only mark.
          expect(food.clusters[0]?.props.band).toBeUndefined();
          expect(food.places.map((p) => p.props.id)).toEqual([]);
          const coffee = await tileOf(db, viewer, { kinds: ["coffee"] });
          expect(coffee.places.map((p) => p.props.id)).toEqual([mine]);
          const wine = await tileOf(db, viewer, { kinds: ["wine"] });
          expect(wine.clusters[0]?.props).toMatchObject({
            count: 5,
            name: "Indexed 1",
            band: 5,
          });
        });
      });
    });

    it("C2-8: on the live path an all-unrated cluster is named for the place nearest its centre", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        // No z0 mark: the index is not built, so this tile is drawn live.
        // West to east, 2% of the tile apart (cells are an eighth of the
        // radius, so each is its own cell): the most-reviewed is on the edge.
        const names = ["Edge west", "Middle", "Edge east"];
        const ids: string[] = [];
        for (const [i, name] of names.entries()) {
          ids.push(
            await seedPlace(db, {
              name,
              ...at(BOX, 0.41 + i * 0.02, 0.5),
              primaryCategory: "bar",
            }),
          );
        }
        await db.execute(sql`
          update public.places set review_count = 500 where id = ${ids[0] ?? ""}::uuid`);
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => [c.props.count, c.props.name])).toEqual(
          [[3, "Middle"]],
        );
        // A rated place still wins over the nearest one.
        await db.execute(sql`
          update public.places set rating = 4.2 where id = ${ids[2] ?? ""}::uuid`);
        const rated = await tileOf(db, viewer);
        expect(rated.clusters.map((c) => c.props.name)).toEqual(["Edge east"]);
      });
    });

    it("an index not built yet (no z0 mark) falls back to the live path (L14)", async () => {
      await withTestDb(async (db) => {
        const { viewer } = await seedIndexed(db, false);
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count)).toEqual([3]);
        expect(tile.places).toHaveLength(1);
        expect(tile.drawn).toBe(4);
      });
    });

    it("reads its own tile and the eight around it, nothing farther", async () => {
      await withTestDb(async (db) => {
        const { viewer } = await seedIndexed(db);
        const { x, y } = merc(at(BOX, 0.5, 0.5).lng, at(BOX, 0.5, 0.5).lat);
        // Two tiles east: never read, never drawn.
        await insertMark(db, {
          z: Z,
          id: 3,
          x: x + 2 * W,
          y,
          n: 4,
          best: (await seedUser(db)) && randomUUID(),
          parent: null,
        });
        const tile = await tileOf(db, viewer);
        expect(tile.all.clusters).toHaveLength(1);
      });
    });
  });

  describe("boxes wider than 180° lose nothing (spec-gap 1)", () => {
    const spots = [
      { lng: -100, lat: 41 },
      { lng: 139.7, lat: 35.7 },
      { lng: -58.4, lat: -34.6 },
      { lng: 151.2, lat: -33.9 },
    ];
    const drawnAt = async (db: DbOrTx, viewer: string, z: number) => {
      let sum = 0;
      for (let x = 0; x < 2 ** z; x += 1) {
        for (let y = 0; y < 2 ** z; y += 1) {
          sum += (await tileOf(db, viewer, { z, x, y })).drawn;
        }
      }
      return sum;
    };
    const world = { west: -180, south: -90, east: 180, north: 90 };

    it("the z0 and z1 tiles and a world-wide In view count places in the Americas and Asia", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const before = {
          z0: await drawnAt(db, viewer, 0),
          z1: await drawnAt(db, viewer, 1),
          view: (await inViewOf(db, viewer, world)).total,
          wide: (
            await inViewOf(db, viewer, {
              west: -120,
              south: -60,
              east: 160,
              north: 60,
            })
          ).total,
        };
        for (const [i, spot] of spots.entries()) {
          await seedPlace(db, { name: `Wide ${i}`, ...spot });
        }
        expect(await drawnAt(db, viewer, 0)).toBe(before.z0 + spots.length);
        expect(await drawnAt(db, viewer, 1)).toBe(before.z1 + spots.length);
        expect((await inViewOf(db, viewer, world)).total).toBe(
          before.view + spots.length,
        );
        expect(
          (
            await inViewOf(db, viewer, {
              west: -120,
              south: -60,
              east: 160,
              north: 60,
            })
          ).total,
        ).toBe(before.wide + spots.length);
      });
    });
  });

  describe("L17 marks by zoom (mapperf fix-tiles)", () => {
    const Z13 = MARKS_CLUSTER_MAX_ZOOM + 1;
    /** The z-tile under fractions (fx, fy) of the fixture's z10 tile. */
    const tileUnder = (z: number, fx: number, fy: number) => {
      const scale = 2 ** (z - Z);
      return {
        z,
        x: TX * scale + Math.floor(fx * scale),
        y: TY * scale + Math.floor(fy * scale),
      };
    };
    /** `n` unrated bars on a grid inside `box`, in one statement. */
    const seedMany = async (
      db: DbOrTx,
      box: MapBounds,
      n: number,
      category = "bar",
    ): Promise<void> => {
      const side = Math.ceil(Math.sqrt(n));
      await db.execute(sql`
        insert into public.places
          (id, name, location, categories, confidence, is_active, source, review_status)
        select gen_random_uuid(), 'Dense ' || i,
               st_setsrid(st_makepoint(
                 ${box.west}::float8 + (${box.east}::float8 - ${box.west}::float8) * (0.05 + 0.9 * ((i % ${side}) + 0.5) / ${side}),
                 ${box.north}::float8 - (${box.north}::float8 - ${box.south}::float8) * (0.05 + 0.9 * ((i / ${side}) + 0.5) / ${side})
               ), 4326)::geography,
               array[${category}]::text[], 0.9, true, 'user', 'approved'
        from generate_series(0, ${n - 1}) as i
      `);
    };

    it("F-5: from z13 every place in the tile is a point, named or a dot, never a cluster", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const t = tileUnder(Z13, 0.5, 0.5);
        const box = tileBounds(t.z, t.x, t.y);
        await seedMany(db, box, TILE_NAMED_POINTS_MAX + 40);
        const rated = await seedPlace(db, {
          name: "Rated",
          ...at(box, 0.31, 0.37),
          rating: 4.1,
        });
        const listed = await seedPlace(db, {
          name: "Listed",
          ...at(box, 0.33, 0.41),
        });
        const list = await seedTierList(db, { createdById: viewer });
        await seedTierListPlace(db, list, listed, 0, 0);
        const total = TILE_NAMED_POINTS_MAX + 42;

        const tile = await tileOf(db, viewer, t);
        expect(tile.clusters).toHaveLength(0);
        expect(tile.drawn).toBe(total);
        expect(tile.places).toHaveLength(TILE_NAMED_POINTS_MAX);
        expect(tile.dots).toHaveLength(total - TILE_NAMED_POINTS_MAX);
        expect((await inViewOf(db, viewer, box)).total).toBe(total);
        // Priority first: your places, then rated, then the rest.
        const prios = tile.places.map((p) => Number(p.props.prio));
        expect(prios.slice(0, 2)).toEqual([0, 1]);
        expect([...prios].sort()).toEqual(prios);
        const mine = tile.places.find((p) => p.props.id === listed)?.props;
        expect(mine).toMatchObject({
          name: "Listed",
          prio: 0,
          band: 0,
          rank: 1,
        });
        expect(tile.places.find((p) => p.props.id === rated)?.props.prio).toBe(
          1,
        );
        // L19: one MultiPoint per kind slot, carrying only its slot; these
        // are all bars.
        expect(tile.all.dots).toHaveLength(1);
        expect(tile.all.dots[0]?.props).toEqual({
          [DOTS_KIND_PROP]: MAP_KINDS.indexOf("bar"),
        });
      });
    });

    it("F-28: the dots are one MultiPoint per kind slot, by primary category", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const t = tileUnder(Z13, 0.5, 0.5);
        const box = tileBounds(t.z, t.x, t.y);
        // Rated places fill the names, so every seeded place below is a dot.
        await seedMany(db, box, TILE_NAMED_POINTS_MAX);
        await db.execute(
          sql`update public.places set rating = 4 where name like 'Dense %'`,
        );
        const seeds: [string, number][] = [
          ["coffee_shop", 12],
          ["sushi_restaurant", 7],
          ["peruvian_restaurant", 3], // food by its `_restaurant` suffix
          ["brewery", 5],
          ["hotel", 4],
          ["casino", 6], // the rest
        ];
        for (const [primary, n] of seeds) {
          await seedMany(db, box, n, primary);
        }
        const tile = await tileOf(db, viewer, t);
        expect(tile.places).toHaveLength(TILE_NAMED_POINTS_MAX);
        const bySlot = new Map(
          tile.all.dots.map((f) => [
            Number(f.props[DOTS_KIND_PROP]),
            f.points.length,
          ]),
        );
        const slot = (k: (typeof MAP_KINDS)[number]) => MAP_KINDS.indexOf(k);
        expect(Object.fromEntries(bySlot)).toEqual({
          [slot("food")]: 10,
          [slot("beer")]: 5,
          [slot("coffee")]: 12,
          [slot("hotel")]: 4,
          [MAP_KINDS.length]: 6,
        });
        // Each slot once, and each feature carries only its slot.
        expect(tile.all.dots).toHaveLength(bySlot.size);
        for (const f of tile.all.dots) {
          expect(Object.keys(f.props)).toEqual([DOTS_KIND_PROP]);
        }
      });
    });

    it("F-28: places that share a spot are each a dot, never merged", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const t = tileUnder(Z13, 0.5, 0.5);
        const box = tileBounds(t.z, t.x, t.y);
        await seedMany(db, box, TILE_NAMED_POINTS_MAX);
        await db.execute(
          sql`update public.places set rating = 4 where name like 'Dense %'`,
        );
        for (let i = 0; i < 9; i += 1) {
          await seedPlace(db, {
            name: `Same spot ${i}`,
            ...at(box, 0.42, 0.58),
            primaryCategory: "cafe",
          });
        }
        const tile = await tileOf(db, viewer, t);
        expect(tile.places).toHaveLength(TILE_NAMED_POINTS_MAX);
        expect(tile.dots).toHaveLength(9);
        expect(tile.drawn).toBe(TILE_NAMED_POINTS_MAX + 9);
        expect(new Set(tile.dots.map((p) => p.join(","))).size).toBe(1);
      });
    });

    it("F-28: the dots' SQL slot is mapKindSlotOf, for every category", async () => {
      await withTestDb(async (db) => {
        const cats = [
          ...Object.values(MAP_KIND_CATEGORIES).flat(),
          "peruvian_restaurant",
          "restaurantish",
          "xrestaurant",
          "casino",
          "music_venue",
        ];
        const { rows } = await db.execute<{ c: string; slot: number }>(sql`
          select c, ${kindSlotSql(sql`c`)} as slot
          from unnest(${`{${cats.join(",")}}`}::text[]) as c
        `);
        expect(
          Object.fromEntries(rows.map((r) => [r.c, Number(r.slot)])),
        ).toEqual(Object.fromEntries(cats.map((c) => [c, mapKindSlotOf(c)])));
      });
    });

    it("F-5: the viewer's places are always named, past the cap", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const t = tileUnder(Z13, 0.5, 0.5);
        const box = tileBounds(t.z, t.x, t.y);
        await seedMany(db, box, TILE_NAMED_POINTS_MAX + 5);
        const list = await seedTierList(db, { createdById: viewer });
        const yours: string[] = [];
        for (let i = 0; i < 3; i += 1) {
          const id = await seedPlace(db, {
            name: `Yours ${i}`,
            ...at(box, 0.2 + 0.1 * i, 0.8),
            createdBy: viewer,
          });
          yours.push(id);
        }
        await seedTierListPlace(db, list, yours[0] ?? "", 2, 0);
        const own = await seedPlace(db, {
          name: "Yours pending",
          ...at(box, 0.7, 0.8),
          createdBy: viewer,
          reviewStatus: "pending",
        });
        const tile = await tileOf(db, viewer, t);
        const named = new Set(tile.places.map((p) => String(p.props.id)));
        for (const id of [...yours, own]) expect(named.has(id)).toBe(true);
        expect(tile.places.length).toBeGreaterThanOrEqual(
          TILE_NAMED_POINTS_MAX,
        );
        expect(tile.drawn).toBe(TILE_NAMED_POINTS_MAX + 9);
        // Nobody else sees the pending one, and the rest is the same count.
        const stranger = await seedUser(db);
        expect((await tileOf(db, stranger, t)).drawn).toBe(
          TILE_NAMED_POINTS_MAX + 8,
        );
      });
    });

    it("F-5: a z18 tile where places stand is never empty", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const t = tileUnder(18, 0.4, 0.6);
        const box = tileBounds(t.z, t.x, t.y);
        for (const [fx, fy] of [
          [0.1, 0.1],
          [0.5, 0.5],
          [0.9, 0.95],
        ] as const) {
          await seedPlace(db, { name: `Street ${fx}`, ...at(box, fx, fy) });
        }
        const tile = await tileOf(db, viewer, t);
        expect(tile.places).toHaveLength(3);
        expect(tile.drawn).toBe(3);
        expect((await inViewOf(db, viewer, box)).total).toBe(3);
      });
    });

    it("F-7 / FR-2: a ranked place in band 0 carries its rank, as a point and in a cluster", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        const list = await seedTierList(db, { createdById: viewer });
        await seedTierListPlace(db, list, ids[1] ?? "", 0, 0);
        await seedTierListPlace(db, list, ids[8] ?? "", 0, 1);
        const z10 = await tileOf(db, viewer);
        const groupA = z10.clusters.find((c) => c.props.count === 5)?.props;
        expect(groupA).toMatchObject({ band: 0, rank: 1, name: "Group A 1" });
        const single = z10.places.find((p) => p.props.id === ids[8])?.props;
        expect(single).toMatchObject({ band: 0, rank: 2, prio: 0 });
        const z13 = await tileOf(db, viewer, tileUnder(Z13, 0.2, 0.2));
        const pin = z13.places.find((p) => p.props.id === ids[1])?.props;
        expect(pin).toMatchObject({ band: 0, rank: 1, prio: 0 });
      });
    });

    it(`F-24: a cluster names its best place only up to ${CLUSTER_NAMED_MAX} places`, async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const tight = (fx: number, fy: number) => {
          const b = tileBounds(Z, TX, TY);
          const c = at(b, fx, fy);
          const d = 0.001 * (b.east - b.west);
          return {
            west: c.lng - d,
            east: c.lng + d,
            north: c.lat + d,
            south: c.lat - d,
          };
        };
        await seedMany(db, tight(0.25, 0.25), CLUSTER_NAMED_MAX);
        await seedMany(db, tight(0.75, 0.75), CLUSTER_NAMED_MAX + 1);
        const tile = await tileOf(db, viewer);
        const byCount = new Map(
          tile.clusters.map((c) => [Number(c.props.count), c.props]),
        );
        expect(byCount.get(CLUSTER_NAMED_MAX)?.name).toMatch(/^Dense /);
        expect(byCount.get(CLUSTER_NAMED_MAX + 1)).toBeDefined();
        expect(byCount.get(CLUSTER_NAMED_MAX + 1)?.name).toBeUndefined();
        expect(tile.drawn).toBe(2 * CLUSTER_NAMED_MAX + 1);
      });
    });

    it("F-8 / C-2: a place above 85.05° draws on the edge tile, filtered or not", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        await seedPlace(db, {
          name: "Far north",
          lng: 10.5,
          lat: 86.2,
          primaryCategory: "cafe",
        });
        const top = (z: number) => ({
          z,
          x: Math.floor(((10.5 + 180) / 360) * 2 ** z),
          y: 0,
        });
        for (const z of [3, 9, Z13, 16]) {
          for (const filters of [{}, { categories: ["cafe"] }]) {
            const tile = await tileOf(db, viewer, { ...top(z), ...filters });
            expect(tile.drawn, `z${z} ${JSON.stringify(filters)}`).toBe(1);
          }
        }
      });
    });

    it("FR-8: the kind chips match a place by its primary category's kind, on tiles and In view", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const t = tileUnder(Z13, 0.5, 0.5);
        const box = tileBounds(t.z, t.x, t.y);
        const cafe = await seedPlace(db, {
          name: "Cafe",
          ...at(box, 0.2, 0.2),
          primaryCategory: "cafe",
        });
        // A bar that also lists cafe: Bar by its primary category, not Coffee.
        await seedPlace(db, {
          name: "Bar with coffee",
          ...at(box, 0.4, 0.4),
          primaryCategory: "pub",
          extraCategories: ["cafe"],
        });
        const ramen = await seedPlace(db, {
          name: "Ramen",
          ...at(box, 0.6, 0.6),
          primaryCategory: "ramen_restaurant",
        });
        const brewery = await seedPlace(db, {
          name: "Brewery",
          ...at(box, 0.8, 0.8),
          primaryCategory: "brewery",
        });
        const ids = async (kinds: string[]) =>
          (await tileOf(db, viewer, { ...t, kinds: kinds as never })).places
            .map((p) => String(p.props.id))
            .sort();
        expect(await ids(["coffee"])).toEqual([cafe]);
        expect(await ids(["food"])).toEqual([ramen]);
        // Beer is its own slot: Bar no longer holds the brewery.
        expect(await ids(["beer"])).toEqual([brewery]);
        expect((await ids(["bar"])).length).toBe(1);
        expect(await ids(["coffee", "food"])).toEqual([cafe, ramen].sort());
        const view = await inViewOf(db, viewer, box, {
          kinds: ["coffee"] as never,
        });
        expect(view.total).toBe(1);
        // The categories filter keeps its any-category rule.
        expect(
          (await tileOf(db, viewer, { ...t, categories: ["cafe"] })).drawn,
        ).toBe(2);
      });
    });

    it("FR-8: a filtered tile that times out is empty and says so; an unfiltered one is still an error", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        await seedTile(db);
        const dialect = new PgDialect();
        const timingOut = spying(db, async (query, run) => {
          if (dialect.sqlToQuery(query).sql.includes("map_points")) {
            throw Object.assign(new Error("canceling statement"), {
              code: "57014",
            });
          }
          return run();
        });
        const actor = await actorFor(viewer, timingOut);
        const at10 = { z: Z, x: TX, y: TY };
        await expect(
          actor.tile(userCtx(viewer), { ...at10, kinds: ["bar"] }),
        ).resolves.toEqual({ bytes: "", empty: true, filterTimeout: true });
        await expect(
          actor.tile(userCtx(viewer), { ...at10, categories: ["bar"] }),
        ).resolves.toMatchObject({ filterTimeout: true });
        await expect(actor.tile(userCtx(viewer), at10)).rejects.toMatchObject({
          reason: "STATEMENT_TIMEOUT",
        });
      });
    });

    it("C2-11: a filtered tile's statements share one budget; each under it, together past it, it answers filterTimeout", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        await seedTile(db);
        const dialect = new PgDialect();
        // Each statement but the budget's own set_config first sleeps 400 ms
        // in Postgres: well under a 5 s statement timeout, and the tile's
        // statements together well past a 1 s budget.
        const slow = <T extends object>(handle: T): T =>
          new Proxy(handle, {
            get(target, key) {
              const value = Reflect.get(target, key, target);
              if (typeof value !== "function") return value;
              if (key === "execute") {
                return async (query: SQL) => {
                  if (!dialect.sqlToQuery(query).sql.includes("set_config")) {
                    await value.call(target, sql`select pg_sleep(0.4)`);
                  }
                  return value.call(target, query);
                };
              }
              if (key === "transaction") {
                return (run: (tx: object) => unknown, ...rest: unknown[]) =>
                  value.call(target, (tx: object) => run(slow(tx)), ...rest);
              }
              return value.bind(target);
            },
          });
        const actor = await actorFor(viewer, slow(db));
        const at10 = { z: Z, x: TX, y: TY };
        const budget = MapActor.filteredTileBudgetMs;
        MapActor.filteredTileBudgetMs = 1_000;
        try {
          const started = performance.now();
          await expect(
            actor.tile(userCtx(viewer), { ...at10, kinds: ["wine"] }),
          ).resolves.toEqual({ bytes: "", empty: true, filterTimeout: true });
          // The budget plus at most the statement it cut short, with room for
          // a loaded machine: never the sum of the statements' own timeouts.
          expect(performance.now() - started).toBeLessThan(3_000);
          // An unfiltered tile keeps the per-statement timeout only.
          const plain = await actor.tile(userCtx(viewer), at10);
          expect(plain.filterTimeout).toBeUndefined();
          expect(plain.empty).toBe(false);
        } finally {
          MapActor.filteredTileBudgetMs = budget;
        }
      });
    }, 30_000);

    it("FR-8: a kind that is not one is refused", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const actor = await actorFor(viewer, db);
        await expect(
          actor.tile(userCtx(viewer), {
            z: Z,
            x: TX,
            y: TY,
            kinds: ["tea"] as never,
          }),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });

    it("F-6 / FR-4: a filtered tile reads cells from the database, not every place", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const b = tileBounds(Z, TX, TY);
        const c = at(b, 0.5, 0.5);
        const d = 0.02 * (b.east - b.west);
        await seedMany(
          db,
          {
            west: c.lng - d,
            east: c.lng + d,
            north: c.lat + d,
            south: c.lat - d,
          },
          400,
          "cafe",
        );
        const rowsRead: number[] = [];
        const counting = spying(db, async (_query, run) => {
          const result = await run();
          rowsRead.push(result.rows.length);
          return result;
        });
        const actor = await actorFor(viewer, counting);
        const dto = await actor.tile(userCtx(viewer), {
          z: Z,
          x: TX,
          y: TY,
          categories: ["cafe"],
        });
        const clusters = decodeTile(dto.bytes).get("clusters") ?? [];
        expect(
          clusters.reduce((sum, f) => sum + Number(f.props.count), 0),
        ).toBe(400);
        // 400 places in a box a twenty-fifth of the tile wide: a few cells.
        expect(rowsRead.length).toBeGreaterThan(1);
        expect(Math.max(...rowsRead)).toBeLessThan(40);
      });
    });
  });

  describe("tile shards (L4)", () => {
    it("a tile is drawn on any of the viewer's shards; other reads stay on their own id", async () => {
      await withTestDb(async (db) => {
        const { viewer, stranger, ids } = await seedTile(db);
        const shard = await actorFor(mapTileActorId(viewer, Z, TX, TY), db);
        const dto = await shard.tile(userCtx(viewer), { z: Z, x: TX, y: TY });
        expect(dto.empty).toBe(false);
        await expect(
          shard.inView(userCtx(viewer), { bounds: BOX }, pageArgs()),
        ).rejects.toBeInstanceOf(ForbiddenError);
        await expect(
          shard.tile(userCtx(stranger), { z: Z, x: TX, y: TY }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        expect(ids.length).toBeGreaterThan(0);
      });
    });
  });
});

describe("the tie-break (F-9, C-6)", () => {
  it("breaks ties by id, never by the name's JS order", () => {
    const banana = {
      id: "00000000-0000-4000-8000-000000000001",
      name: "banana",
      rating: null,
      ratingCount: 0,
    };
    const apple = {
      id: "ffffffff-0000-4000-8000-000000000001",
      name: "Apple",
      rating: null,
      ratingCount: 0,
    };
    expect(compareOrder(banana, apple)).toBeLessThan(0);
    expect(compareOrder(apple, banana)).toBeGreaterThan(0);
    // Rating, then rating count, still come first.
    expect(compareOrder({ ...apple, rating: 3 }, banana)).toBeLessThan(0);
    expect(compareOrder({ ...apple, ratingCount: 2 }, banana)).toBeLessThan(0);
  });
});
