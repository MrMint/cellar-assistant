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
import { afterAll, describe, expect, it } from "vitest";
import { MapActor } from "../actors/map-actor.ts";
import type { DbOrTx } from "./db.ts";
import {
  seedFriendship,
  seedPlace,
  seedTierList,
  seedTierListPlace,
  seedVisit,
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

  describe("the viewer's own places under review (X27)", () => {
    it("are points for their creator, never clustered, and invisible to others", async () => {
      await withTestDb(async (db) => {
        const { viewer, ids } = await seedTile(db);
        // Inside Group A's cell: still a point, and the cluster stays at 5.
        const pending = await seedPlace(db, {
          name: "Mine pending",
          ...at(BOX, 0.201, 0.201),
          reviewStatus: "pending",
          createdBy: viewer,
        });
        const own = await tileOf(db, viewer);
        const point = own.places.find((p) => p.props.id === pending);
        expect(point?.props).toMatchObject({
          mine: true,
          reviewStatus: "pending",
        });
        expect(own.clusters.map((c) => c.props.count).sort()).toEqual([3, 5]);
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
