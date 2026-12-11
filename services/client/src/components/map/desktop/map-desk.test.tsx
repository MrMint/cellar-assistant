/** F-189: "Recently added" orders the panel by `MapPlaceRank.addedAt`. */
import { describe, expect, it } from "bun:test";
import type { PlaceResult } from "../types";
import { sortMapRows } from "./map-desk";

const place = (id: string, name: string, lng = 0): PlaceResult =>
  ({
    id,
    name,
    primary_category: "cafe",
    categories: ["cafe"],
    location: { coordinates: [lng, 0] },
  }) as unknown as PlaceResult;

const rank = (n: number, addedAt: string | null) => ({
  rank: n,
  band: 3 as const,
  addedAt,
});

describe("sortMapRows (F-189)", () => {
  const places = [
    place("old", "Old"),
    place("none-far", "Far, on no list", 0.02),
    place("new", "New"),
    place("none-near", "Near, on no list", 0.01),
  ];
  const ranks = new Map([
    ["old", rank(1, "2026-01-02T00:00:00Z")],
    ["new", rank(2, "2026-11-30T00:00:00Z")],
  ]);

  it("puts the newest added first and places on no list last, nearest first", () => {
    const origin = { latitude: 0, longitude: 0 };
    const ids = sortMapRows(places, "added", origin, ranks).map((p) => p.id);
    expect(ids).toEqual(["new", "old", "none-near", "none-far"]);
  });

  it("keeps the other orders the map's own", () => {
    const ids = sortMapRows(places, "rank", null, ranks).map((p) => p.id);
    expect(ids.slice(0, 2)).toEqual(["old", "new"]);
    const names = sortMapRows(places, "name", null, ranks).map((p) => p.name);
    expect(names[0]).toBe("Far, on no list");
  });
});
