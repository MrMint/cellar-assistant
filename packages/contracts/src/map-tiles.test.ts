/**
 * H5-197: the mark sizes the client draws come from here; mapperf P1 sets the
 * cluster rule the index and the tiles share.
 */
import { describe, expect, it } from "vitest";
import {
  areasTellApart,
  CLUSTER_MAX_ZOOM,
  CLUSTER_RADIUS_PX,
  clusterLeadOf,
  MAP_DISC_RADIUS_PX,
  MAP_KIND_CATEGORIES,
  MAP_KINDS,
  MAP_PHOTO_CHIP_FOOT_PX,
  MAP_PIN_REACH_PX,
  MAP_PIN_SIZE,
  mapKindOf,
  mapKindSlotOf,
  PLACES_TILE_MAX_ZOOM,
  parsePlacesTileRequest,
  pointPriorityOf,
} from "./map-tiles.ts";

describe("map pin sizes (H5-197)", () => {
  it("derives the disc radius and the largest pin's reach from the drawn sizes", () => {
    expect(MAP_DISC_RADIUS_PX).toBe(MAP_PIN_SIZE.cluster / 2);
    expect(MAP_PHOTO_CHIP_FOOT_PX).toBe(12);
    expect(MAP_PIN_REACH_PX).toBe(34);
  });
});

describe("the cluster rule (mapperf P1, spec-gap 20)", () => {
  it("clusters through z17 at a 40 px radius, and tiles stop at z18", () => {
    expect(CLUSTER_MAX_ZOOM).toBe(17);
    expect(CLUSTER_RADIUS_PX).toBe(40);
    expect(PLACES_TILE_MAX_ZOOM).toBe(18);
  });

  it("keeps two cluster discs apart when their centres are a radius apart", () => {
    expect(CLUSTER_RADIUS_PX).toBeGreaterThanOrEqual(MAP_PIN_SIZE.cluster);
  });
});

describe("the kind mapping (F-24, L18)", () => {
  it("puts every category under one kind, and any _restaurant under food", () => {
    const seen = new Map<string, string>();
    for (const kind of MAP_KINDS) {
      for (const category of MAP_KIND_CATEGORIES[kind]) {
        expect(seen.get(category), category).toBeUndefined();
        seen.set(category, kind);
        expect(mapKindOf(category)).toBe(kind);
      }
    }
    expect(mapKindOf("korean_restaurant")).toBe("food");
    expect(mapKindOf("cafe")).toBe("coffee");
    expect(mapKindOf("whiskey_bar")).toBe("bar");
    expect(mapKindOf("brewery")).toBe("beer");
    expect(mapKindOf("winery")).toBe("wine");
    expect(MAP_KINDS).toHaveLength(7); // FR-8: + the rest slot = 8
    expect(mapKindOf("supermarket")).toBe("shop");
    expect(mapKindOf("resort")).toBe("hotel");
    expect(mapKindOf("casino")).toBeNull();
    expect(mapKindOf(null)).toBeNull();
    expect(mapKindSlotOf("cafe")).toBe(MAP_KINDS.indexOf("coffee"));
    expect(mapKindSlotOf("casino")).toBe(MAP_KINDS.length);
  });

  it("leads a cluster with a kind that is a majority and unusual (L20, L21)", () => {
    // MAP_KINDS: food, bar, beer, wine, coffee, shop, hotel, then the rest.
    // A food-heavy world: food 60%, bar 10%, beer 5%, coffee 5%, rest 20%.
    const all = [60, 10, 5, 0, 5, 0, 0, 20];
    // 90% food: a majority, but not unusual (90% < 2 × 60%).
    expect(clusterLeadOf([9, 0, 0, 0, 0, 0, 0, 1], all)).toBeUndefined();
    // 60% coffee: a majority and 12× the world's 5%.
    expect(clusterLeadOf([2, 1, 0, 0, 6, 0, 0, 1], all)).toBe("coffee");
    // 40% beer: unusual (8×), but no majority.
    expect(clusterLeadOf([3, 2, 4, 0, 0, 0, 0, 1], all)).toBeUndefined();
    // Exactly half leads; at half each, MAP_KINDS order.
    expect(clusterLeadOf([0, 5, 0, 0, 5, 0, 0, 0], all)).toBe("bar");
    // A kind the world has none of cannot be measured against it.
    expect(clusterLeadOf([0, 0, 0, 6, 0, 0, 0, 4], all)).toBeUndefined();
    // The rest slot never leads, but counts toward the whole.
    expect(clusterLeadOf([0, 0, 0, 0, 1, 0, 0, 9], all)).toBeUndefined();
    const none = [0, 0, 0, 0, 0, 0, 0, 0];
    expect(clusterLeadOf(none, all)).toBeUndefined();
    expect(clusterLeadOf([0, 0, 0, 0, 6, 0, 0, 4], none)).toBeUndefined();
  });

  it("keeps a tile's cluster areas only where they differ (L20)", () => {
    expect(areasTellApart(["Chicago", "Chicago", null, "Chicago"])).toBe(false);
    expect(areasTellApart(["Chicago"])).toBe(false);
    expect(areasTellApart([null, null])).toBe(false);
    expect(areasTellApart(["Shibuya", "Minato", null])).toBe(true);
  });

  it("orders points: your places, then rated, then the rest (L17)", () => {
    expect(pointPriorityOf({ listed: true, mine: false, rating: null })).toBe(
      0,
    );
    expect(pointPriorityOf({ listed: false, mine: true, rating: null })).toBe(
      0,
    );
    expect(pointPriorityOf({ listed: false, mine: false, rating: 4.2 })).toBe(
      1,
    );
    expect(pointPriorityOf({ listed: false, mine: false, rating: null })).toBe(
      2,
    );
  });
});

describe("the tile request's kinds (FR-8)", () => {
  const parse = (q: string) =>
    parsePlacesTileRequest("12/1/2.mvt", new URLSearchParams(q));
  it("reads the chips as kinds, sorted and once each", () => {
    expect(parse("kinds=coffee,bar,coffee")).toMatchObject({
      kinds: ["bar", "coffee"],
    });
    expect(parse("")).not.toHaveProperty("kinds");
  });
  it("refuses a kind that is not one", () => {
    expect(parse("kinds=coffee,tea")).toEqual({
      error: "kinds must be among food, bar, beer, wine, coffee, shop, hotel",
    });
  });
});
