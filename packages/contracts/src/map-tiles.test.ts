/**
 * H5-197: the mark sizes the client draws come from here; mapperf P1 sets the
 * cluster rule the index and the tiles share.
 */
import { describe, expect, it } from "vitest";
import {
  CLUSTER_MAX_ZOOM,
  CLUSTER_RADIUS_PX,
  MAP_DISC_RADIUS_PX,
  MAP_PHOTO_CHIP_FOOT_PX,
  MAP_PIN_REACH_PX,
  MAP_PIN_SIZE,
  PLACES_TILE_MAX_ZOOM,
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
