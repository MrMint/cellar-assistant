/**
 * F-118 (F-5, #985): the pane's "Added" date is `MapPlaceRank.addedAt`, read
 * with the ranks, and shown only on the map of the list it is a date on.
 */
import { describe, expect, it } from "bun:test";
import { print } from "graphql";
import {
  addedOnList,
  MapPlaceRanksAddedQuery,
  mapRanks,
} from "./usePlaceRanks";

const row = (placeId: string, listId: string, addedAt: unknown) => ({
  placeId,
  rank: 3,
  band: 4,
  listId,
  listName: "Coffee",
  of: 14,
  addedAt,
});

describe("the ranks' added date (F-118)", () => {
  it("asks myPlaceRanks for addedAt", () => {
    expect(print(MapPlaceRanksAddedQuery)).toMatch(/\baddedAt\b/);
  });

  it("keeps the server's date, and no made-up one", () => {
    const ranks = mapRanks([
      row("a", "l1", "2026-02-23T10:00:00.000Z"),
      row("b", "l1", null),
      row("c", "l1", "not a date"),
    ]);
    expect(ranks.get("a")?.addedAt).toBe("2026-02-23T10:00:00.000Z");
    expect(ranks.get("a")?.band).toBe(4);
    expect(ranks.get("b")?.addedAt).toBeNull();
    expect(ranks.get("c")?.addedAt).toBeNull();
  });

  it("dates the place only on the map of its own list", () => {
    const ranks = mapRanks([
      row("a", "l1", "2026-02-23T10:00:00.000Z"),
      row("b", "l2", "2026-01-01T10:00:00.000Z"),
    ]);
    expect(addedOnList(ranks, "a", "l1")).toBe("2026-02-23T10:00:00.000Z");
    // Ranked from another list: its date is not this list's.
    expect(addedOnList(ranks, "b", "l1")).toBeUndefined();
    // The plain map (no list): no "Added".
    expect(addedOnList(ranks, "a", null)).toBeUndefined();
    expect(addedOnList(ranks, "z", "l1")).toBeUndefined();
  });
});
