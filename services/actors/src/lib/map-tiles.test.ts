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
  ForbiddenError,
  pageArgs,
  tileBounds,
  ValidationError,
} from "@cellar-assistant/contracts";
import { type SQL, sql } from "@cellar-assistant/db/orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterAll, describe, expect, it } from "vitest";
import { MapActor } from "../actors/map-actor.ts";
import type { DbOrTx } from "./db.ts";
import { placeTownPoints } from "./map-tiles.ts";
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

const { skip } = await resolveTestDatabase();

/* -------------------------------------------------------------------------- */
/* A minimal MVT reader                                                        */
/* -------------------------------------------------------------------------- */

type Feature = {
  readonly props: Record<string, string | number | boolean>;
  /** Tile-local coordinates of the first point. */
  readonly point: readonly [number, number];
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
  const places = layers.get("places") ?? [];
  const clusters = layers.get("clusters") ?? [];
  const drawn =
    places.length + clusters.reduce((sum, c) => sum + Number(c.props.count), 0);
  return { dto, places, clusters, drawn };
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

  describe("marks never overlap at a clustered zoom (F-207, H5-188)", () => {
    // Tile units per CSS px (a 4096 extent drawn 512 px across), and the
    // client's sizes: a 34 px disc, a pin reaching 34 px from its place.
    const UNIT = 4096 / 512;
    const DISC_R = 17 * UNIT;
    const PIN_REACH = 34 * UNIT;
    const dist = (a: Feature, b: Feature) =>
      Math.hypot(a.point[0] - b.point[0], a.point[1] - b.point[1]);
    const expectNoOverlap = (tile: {
      clusters: Feature[];
      places: Feature[];
    }) => {
      for (const [i, disc] of tile.clusters.entries()) {
        for (const other of tile.clusters.slice(i + 1)) {
          expect(dist(disc, other)).toBeGreaterThanOrEqual(2 * DISC_R);
        }
        for (const pin of tile.places) {
          expect(dist(disc, pin)).toBeGreaterThanOrEqual(DISC_R + PIN_REACH);
        }
      }
    };
    const seedAt = async (db: DbOrTx, box: MapBounds, fx: number, fy = 0.3) =>
      seedPlace(db, { name: `P ${fx}`, ...at(box, fx, fy) });

    it("a lone place across a cell edge joins the disc beside it", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        // Two places at the east edge of cell 1, one just over it in cell 2.
        await seedAt(db, BOX, 0.245);
        await seedAt(db, BOX, 0.246);
        await seedAt(db, BOX, 0.255);
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count)).toEqual([3]);
        expect(tile.places).toHaveLength(0);
        expect(tile.drawn).toBe(3);
        expectNoOverlap(tile);
      });
    });

    it("two discs either side of a cell edge are held apart", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        for (const fx of [0.245, 0.246, 0.254, 0.255]) {
          await seedAt(db, BOX, fx);
        }
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count)).toEqual([2, 2]);
        expectNoOverlap(tile);
      });
    });

    it("a lone place in the next tile joins the disc, counted once", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        const next = tileBounds(Z, TX + 1, TY);
        await seedAt(db, BOX, 0.995);
        await seedAt(db, BOX, 0.996);
        await seedAt(db, next, 0.004);
        const here = await tileOf(db, viewer);
        const there = await tileOf(db, viewer, { x: TX + 1 });
        expect(here.clusters.map((c) => c.props.count)).toEqual([3]);
        expect(here.places).toHaveLength(0);
        expect(there.drawn).toBe(0);
        // In view still counts each place in the box it stands in.
        expect((await inViewOf(db, viewer, next)).total).toBe(1);
      });
    });

    it("a lone place past a disc's reach stays a pin", async () => {
      await withTestDb(async (db) => {
        const viewer = await seedUser(db);
        await seedAt(db, BOX, 0.2);
        await seedAt(db, BOX, 0.201);
        // ~0.13 of a 512 px tile, about 67 px from the disc.
        await seedAt(db, BOX, 0.33);
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count)).toEqual([2]);
        expect(tile.places).toHaveLength(1);
        expectNoOverlap(tile);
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
        // A disc of two shared places, and one of mine just over its edge.
        await seedAt(db, BOX, 0.245);
        await seedAt(db, BOX, 0.246);
        await mine(0.255, "pending");
        // Two of mine on one spot, alone in their cell: a disc, not two pins.
        await mine(0.6, "rejected");
        await mine(0.6, "pending");
        const tile = await tileOf(db, viewer);
        expect(tile.clusters.map((c) => c.props.count).sort()).toEqual([2, 3]);
        expect(tile.places).toHaveLength(0);
        expect(tile.drawn).toBe(5);
        expect((await inViewOf(db, viewer)).total).toBe(5);
        expectNoOverlap(tile);

        // Nobody else sees them, in a pin or in a count.
        const other = await seedUser(db);
        const theirs = await tileOf(db, other);
        expect(theirs.clusters.map((c) => c.props.count)).toEqual([2]);
        expect(theirs.drawn).toBe(2);
      });
    });

    it("the fixture tile keeps its counts and draws no overlap", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        const tile = await tileOf(db, viewer);
        expect(tile.drawn).toBe(ids.length);
        expectNoOverlap(tile);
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
        // No place of Group B is ranked: the best by rating, then name.
        const groupB = clusters.find((c) => c.props.count === 3)?.props;
        expect(groupB?.name).toBe("Group B 0");
        expect(groupB?.band).toBeUndefined();
        expect(groupB?.rank).toBeUndefined();
        // Someone else sees the same cluster named by rating, without a band.
        const stranger = await seedUser(db);
        const theirs = (await tileOf(db, stranger)).clusters.find(
          (c) => c.props.count === 5,
        )?.props;
        expect(theirs?.name).toBe("Group A 0");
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
      const spy = new Proxy(db, {
        get(target, key, receiver) {
          if (key === "execute") {
            return (query: SQL) => {
              seen.push(dialect.sqlToQuery(query).sql);
              return target.execute(query);
            };
          }
          return Reflect.get(target, key, receiver);
        },
      });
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
});
