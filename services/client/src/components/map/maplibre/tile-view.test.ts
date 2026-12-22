/**
 * FR-6 (F-12, FI-5): on the map, "In view", the list and the pins agree.
 * The count is what the places tiles draw inside the view — each point once
 * (a tile's buffer repeats its neighbour's), each cluster by its count — on
 * a fixture viewport.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  placeFromTile,
  type TileFeature,
  tileFeatureOf,
  tileFiltersFor,
  tileViewIn,
} from "./tile-view";

const VIEW = { north: 43.1, south: 43.0, east: -89.3, west: -89.5 };

const point = (
  id: string,
  kind: string,
  lng = -89.4,
  lat = 43.05,
): TileFeature => ({
  layer: "places",
  id,
  kind,
  lng,
  lat,
});
const cluster = (
  id: string,
  count: number,
  lng = -89.42,
  lat = 43.06,
): TileFeature => ({
  layer: "clusters",
  id,
  count,
  lng,
  lat,
});

const FIXTURE: TileFeature[] = [
  point("a", "cocktail_bar"),
  point("a", "cocktail_bar"), // the same point in the next tile's buffer
  point("b", "cafe"),
  point("c", "italian_restaurant"),
  point("far", "pub", -88.0, 43.05), // outside the view
  cluster("k1", 26),
  cluster("k2", 37),
  cluster("k2", 37), // buffered twice
  cluster("k-far", 9, -88.0, 43.0),
];

describe("tileViewIn", () => {
  test("counts each point and cluster once, inside the view only", () => {
    const view = tileViewIn(FIXTURE, VIEW, []);
    assert.deepEqual([...view.pointIds].sort(), ["a", "b", "c"]);
    assert.equal(view.clustered, 63);
    assert.deepEqual(view.counts, { coffee: 1, food: 1, bar: 1, other: 0 });
  });

  test("the kind chips narrow the points; clusters count whatever they say", () => {
    const view = tileViewIn(FIXTURE, VIEW, ["coffee"]);
    assert.deepEqual([...view.pointIds], ["b"]);
    assert.equal(view.clustered, 63);
    // The chips' own counts stay before the chips.
    assert.equal(view.counts.bar, 1);
  });
});

describe("tileFeatureOf", () => {
  test("reads a point and a cluster, and refuses anything else", () => {
    assert.deepEqual(
      tileFeatureOf({
        sourceLayer: "places",
        geometry: { type: "Point", coordinates: [-89.4, 43.05] },
        properties: { id: "a", kind: "bar" },
      }),
      point("a", "bar"),
    );
    assert.deepEqual(
      tileFeatureOf({
        sourceLayer: "clusters",
        geometry: { type: "Point", coordinates: [-89.42, 43.06] },
        properties: { id: "k", count: 4 },
      }),
      cluster("k", 4),
    );
    assert.equal(
      tileFeatureOf({
        sourceLayer: "places",
        geometry: { type: "LineString", coordinates: [] },
        properties: { id: "a" },
      }),
      null,
    );
    assert.equal(
      tileFeatureOf({
        sourceLayer: "roads",
        geometry: { type: "Point", coordinates: [0, 0] },
        properties: { id: "a" },
      }),
      null,
    );
  });
});

describe("placeFromTile", () => {
  test("a tapped point the list never fetched still opens", () => {
    const result = placeFromTile(
      {
        id: "p1",
        name: "Copper Lantern",
        kind: "cocktail_bar",
        band: 4,
        rating: 4.5,
        ratingCount: 12,
        reviewStatus: "pending",
      },
      [-89.4, 43.05],
    );
    assert.deepEqual(result, {
      id: "p1",
      name: "Copper Lantern",
      primary_category: "cocktail_bar",
      categories: ["cocktail_bar"],
      location: { coordinates: [-89.4, 43.05] },
      rating: 4.5,
      rating_count: 12,
      my_band: 4,
      review_status: "PENDING",
    });
    assert.equal(placeFromTile({ name: "no id" }, [0, 0]), null);
  });
});

describe("tileFiltersFor", () => {
  test("the tiles get the list's filters", () => {
    assert.deepEqual(
      tileFiltersFor({
        itemTypes: [],
        minRating: undefined,
        visitStatuses: [],
        tierListIds: [],
      }),
      {
        categories: null,
        kinds: null,
        minRating: null,
        tierListIds: null,
        visitStatus: null,
      },
    );
    const filtered = tileFiltersFor({
      itemTypes: ["coffee"],
      minRating: 4,
      visitStatuses: ["visited"],
      tierListIds: ["l1"],
    });
    assert.ok((filtered.categories ?? []).includes("coffee_shop"));
    assert.equal(filtered.minRating, 4);
    assert.deepEqual(filtered.tierListIds, ["l1"]);
    assert.equal(filtered.visitStatus, "visited");
  });

  test("a list link sends its list as fromListId, Near on or off (FR-16)", () => {
    const nearOn = tileFiltersFor({
      itemTypes: [],
      minRating: undefined,
      visitStatuses: [],
      tierListIds: [],
      fromListId: "l1",
    });
    assert.equal(nearOn.tierListIds, null);
    assert.equal(nearOn.fromListId, "l1");
    const plain = tileFiltersFor({
      itemTypes: [],
      minRating: undefined,
      visitStatuses: [],
      tierListIds: [],
      fromListId: null,
    });
    assert.equal("fromListId" in plain, false);
  });

  test("two visit statuses, or favorites, filter nothing", () => {
    for (const visitStatuses of [
      ["visited", "unvisited"],
      ["favorites"],
    ] as const) {
      assert.equal(
        tileFiltersFor({
          itemTypes: [],
          minRating: undefined,
          visitStatuses: [...visitStatuses],
          tierListIds: [],
        }).visitStatus,
        null,
      );
    }
  });

  // F-30 (FR-8): a chip goes to the server as `kinds`, matched by primary
  // kind, never folded into `categories` (which matched any category).
  test("a kind chip sends kinds, not categories", () => {
    const coffee = tileFiltersFor({
      itemTypes: [],
      kinds: ["coffee"],
      minRating: undefined,
      visitStatuses: [],
      tierListIds: [],
    });
    assert.deepEqual(coffee.kinds, ["coffee"]);
    assert.equal(coffee.categories, null);
    const two = tileFiltersFor({
      itemTypes: [],
      kinds: ["wine", "bar", "wine"],
      minRating: undefined,
      visitStatuses: [],
      tierListIds: [],
    });
    assert.deepEqual(two.kinds, ["bar", "beer", "wine"]);
  });

  test("item types narrow by categories beside the chips; sharing nothing, the chips win", () => {
    const both = tileFiltersFor({
      itemTypes: ["beer"],
      kinds: ["beer"],
      minRating: undefined,
      visitStatuses: [],
      tierListIds: [],
    });
    assert.deepEqual(both.kinds, ["beer"]);
    assert.ok((both.categories ?? []).includes("brewery"));
    const apart = tileFiltersFor({
      itemTypes: ["coffee"],
      kinds: ["beer"],
      minRating: undefined,
      visitStatuses: [],
      tierListIds: [],
    });
    assert.deepEqual(apart.kinds, ["beer"]);
    assert.equal(apart.categories, null);
  });
});
