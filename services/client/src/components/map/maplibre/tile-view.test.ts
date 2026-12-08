/**
 * FR-6 (F-12, FI-5): on the map, "In view", the list and the pins agree.
 * The count is what the places tiles draw inside the view — each point once
 * (a tile's buffer repeats its neighbour's), each cluster by its count — on
 * a fixture viewport.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MapList } from "../hooks/useMapList";
import type { PlaceResult } from "../types";
import {
  placeFromTile,
  reconcileList,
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

const place = (id: string): PlaceResult => ({
  id,
  name: id,
  primary_category: "bar",
  categories: ["bar"],
  location: { coordinates: [-89.4, 43.05] },
});

const list = (ids: string[], overrides: Partial<MapList> = {}): MapList =>
  ({
    places: ids.map(place),
    counts: { coffee: 0, food: 0, bar: ids.length, other: 0 },
    clustered: 0,
    inView: ids.length,
    total: ids.length,
    title: "In view",
    query: "",
    kinds: [],
    ...overrides,
  }) as unknown as MapList;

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

describe("reconcileList (FR-6)", () => {
  test("In view equals the points plus the clusters the map draws", () => {
    // The list query returned "d", which the tiles fold into a cluster, and
    // "e", which is not on the map at all.
    const result = reconcileList(
      list(["a", "b", "d", "e"]),
      tileViewIn(FIXTURE, VIEW, []),
    );
    assert.equal(result.inView, 3 + 63);
    assert.equal(result.clustered, 63);
    assert.equal(result.total, 3 + 63);
    // Rows are places drawn as points: never one the map does not show.
    assert.deepEqual(
      result.places.map((p) => p.id),
      ["a", "b"],
    );
  });

  test("before the tiles answer, the list stands as fetched", () => {
    const fetched = list(["a"]);
    assert.equal(reconcileList(fetched, null), fetched);
  });

  test("a search's results are the search's own", () => {
    const fetched = list(["x"], { query: "ramen", title: "Results" });
    assert.equal(
      reconcileList(fetched, tileViewIn(FIXTURE, VIEW, [])),
      fetched,
    );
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
});
