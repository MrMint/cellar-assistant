/**
 * H5-197: the mark sizes the tile query spaces clusters by are the sizes the
 * client draws. Both import them from here; this pins the derived reach.
 */
import { describe, expect, it } from "vitest";
import {
  CLUSTER_CELL,
  MAP_DISC_RADIUS_PX,
  MAP_PHOTO_CHIP_FOOT_PX,
  MAP_PIN_REACH_PX,
  MAP_PIN_SIZE,
  MAP_TILE_PX,
  TILE_EXTENT,
} from "./map-tiles.ts";

describe("map pin sizes (H5-197)", () => {
  it("derives the disc radius and the largest pin's reach from the drawn sizes", () => {
    expect(MAP_DISC_RADIUS_PX).toBe(MAP_PIN_SIZE.cluster / 2);
    expect(MAP_PHOTO_CHIP_FOOT_PX).toBe(12);
    expect(MAP_PIN_REACH_PX).toBe(34);
  });

  it("keeps a disc and the pin it absorbs inside the neighbouring cell (F-207)", () => {
    const cellPx = (MAP_TILE_PX * CLUSTER_CELL) / TILE_EXTENT;
    const marginPx = MAP_DISC_RADIUS_PX + 1;
    expect(MAP_DISC_RADIUS_PX + MAP_PIN_REACH_PX).toBeLessThan(
      cellPx + marginPx,
    );
  });
});
