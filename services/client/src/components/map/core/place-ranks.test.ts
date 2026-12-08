import { describe, expect, it } from "bun:test";
import {
  placeRanks,
  RANK_IDS_PER_CALL,
  rankFromListId,
  rankIdBatches,
} from "./place-ranks";

describe("placeRanks", () => {
  it("keys the server's rows by place, with the list named", () => {
    const ranks = placeRanks([
      {
        placeId: "c",
        rank: 205,
        band: 5,
        listId: "big",
        listName: "Big",
        of: 205,
      },
    ]);
    expect(ranks.get("c")).toEqual({
      rank: 205,
      band: 5,
      listId: "big",
      listName: "Big",
      of: 205,
    });
    expect(ranks.has("d")).toBe(false);
  });

  it("gives no band for an unbanded entry", () => {
    const ranks = placeRanks([
      { placeId: "z", rank: 1, band: 0, listId: "u", listName: "U", of: 1 },
    ]);
    expect(ranks.get("z")?.band).toBeNull();
  });
});

describe("rankIdBatches (H5-90 / F-148: no 40 × 200 cap)", () => {
  it("asks every id, unique and sorted, at most 200 a call", () => {
    const ids = Array.from({ length: 450 }, (_, i) =>
      String(i).padStart(4, "0"),
    );
    const batches = rankIdBatches([...ids].reverse().concat(ids));
    expect(batches.map((batch) => batch.length)).toEqual([200, 200, 50]);
    expect(batches.flat()).toEqual(ids);
    expect(RANK_IDS_PER_CALL).toBe(200);
  });

  it("asks nothing for no places", () => {
    expect(rankIdBatches([])).toEqual([]);
  });
});

describe("rankFromListId", () => {
  it("is the one list of a one-list filter, else none", () => {
    expect(rankFromListId(["a"])).toBe("a");
    expect(rankFromListId([])).toBeNull();
    expect(rankFromListId(["a", "b"])).toBeNull();
  });
});
