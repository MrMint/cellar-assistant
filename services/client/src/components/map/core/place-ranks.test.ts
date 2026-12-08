import { describe, expect, it } from "bun:test";
import { placeRanks, type RankList, rankFromListId } from "./place-ranks";

const list = (
  id: string,
  entries: [string, number][],
  updatedAt = "2026-12-01T00:00:00Z",
): RankList => ({
  id,
  name: `List ${id}`,
  itemCount: entries.length,
  updatedAt,
  entries: entries.map(([placeId, band]) => ({ placeId, band })),
});

describe("placeRanks", () => {
  const big = list("big", [
    ["a", 5],
    ["b", 4],
    ["c", 2],
  ]);
  const small = list("small", [
    ["c", 5],
    ["d", 3],
  ]);

  it("ranks on the biggest list holding the place, with the best band", () => {
    const ranks = placeRanks([small, big], null);
    expect(ranks.get("c")).toEqual({
      rank: 3,
      band: 5,
      listId: "big",
      listName: "List big",
      of: 3,
    });
    expect(ranks.get("d")?.listId).toBe("small");
    expect(ranks.get("d")?.rank).toBe(2);
  });

  it("ranks and bands on the list the viewer came from (H5-24)", () => {
    const ranks = placeRanks([small, big], "small");
    expect(ranks.get("c")).toMatchObject({ rank: 1, band: 5, listId: "small" });
    // A place the list does not hold falls back to the biggest list.
    expect(ranks.get("a")).toMatchObject({ rank: 1, listId: "big" });
  });

  it("the came-from list's band wins over a better band elsewhere", () => {
    const ranks = placeRanks([small, big], "big");
    expect(ranks.get("c")).toMatchObject({ rank: 3, band: 2, listId: "big" });
  });

  it("breaks a size tie by the most recently updated list", () => {
    const older = list("older", [["x", 3]], "2026-01-01T00:00:00Z");
    const newer = list("newer", [["x", 4]], "2026-06-01T00:00:00Z");
    expect(placeRanks([older, newer], null).get("x")?.listId).toBe("newer");
  });

  it("gives no band for an unbanded entry", () => {
    expect(placeRanks([list("u", [["z", 0]])], null).get("z")?.band).toBeNull();
  });
});

describe("rankFromListId", () => {
  it("is the one list of a one-list filter, else none", () => {
    expect(rankFromListId(["a"])).toBe("a");
    expect(rankFromListId([])).toBeNull();
    expect(rankFromListId(["a", "b"])).toBeNull();
  });
});
