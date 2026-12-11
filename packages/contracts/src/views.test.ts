/** mapperf L4: the sharded `MapActor` ids a viewer's tiles go to. */
import { describe, expect, it } from "vitest";
import {
  isMapActorIdOf,
  MAP_TILE_SHARDS,
  mapActorId,
  mapTileActorId,
} from "./views.ts";

const viewer = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";

describe("mapTileActorId (L4, spec-gap 12)", () => {
  it("gives any 4 × 2 block of neighbouring tiles eight different actors", () => {
    for (const [x0, y0] of [
      [0, 0],
      [5, 3],
      [1022, 7],
    ] as const) {
      const ids = new Set<string>();
      for (let dx = 0; dx < 4; dx += 1) {
        for (let dy = 0; dy < 2; dy += 1) {
          ids.add(mapTileActorId(viewer, 12, x0 + dx, y0 + dy));
        }
      }
      expect(ids.size).toBe(MAP_TILE_SHARDS);
    }
  });

  it("gives a 3 × 2 block six different actors, and a 2 × 3 one four", () => {
    const count = (w: number, h: number) => {
      const ids = new Set<string>();
      for (let dx = 0; dx < w; dx += 1) {
        for (let dy = 0; dy < h; dy += 1) {
          ids.add(mapTileActorId(viewer, 14, 9 + dx, 4 + dy));
        }
      }
      return ids.size;
    };
    expect(count(3, 2)).toBe(6);
    // The ruling's shape: a portrait block's third row shares the first's.
    expect(count(2, 3)).toBe(4);
  });

  it("is the same id for the same tile position at any zoom", () => {
    expect(mapTileActorId(viewer, 3, 5, 1)).toBe(
      mapTileActorId(viewer, 17, 5, 1),
    );
  });
});

describe("isMapActorIdOf", () => {
  it("accepts the viewer's own id and each of their eight shards", () => {
    expect(isMapActorIdOf(viewer, mapActorId(viewer))).toBe(true);
    for (let x = 0; x < 4; x += 1) {
      for (let y = 0; y < 2; y += 1) {
        expect(isMapActorIdOf(viewer, mapTileActorId(viewer, 10, x, y))).toBe(
          true,
        );
      }
    }
  });

  it("refuses another viewer's ids and anything not a shard", () => {
    expect(isMapActorIdOf(viewer, mapActorId(other))).toBe(false);
    expect(isMapActorIdOf(viewer, mapTileActorId(other, 10, 1, 1))).toBe(false);
    for (const key of [
      `${viewer}:t8`,
      `${viewer}:t`,
      `${viewer}:t01`,
      `${viewer}:x1`,
      `${viewer}x`,
      "",
    ]) {
      expect(isMapActorIdOf(viewer, key)).toBe(false);
    }
  });
});
