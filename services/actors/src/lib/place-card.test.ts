/**
 * O-2 / L32's pick, without a database: which list names the rank, and which
 * band the card shows. The SQL that orders the lists is covered by
 * `place-actor.test.ts` ("card: …").
 */
import { describe, expect, it } from "vitest";
import { type PlaceCardListRow, pickPlaceCardRank } from "./place-card.ts";

const list = (
  id: string,
  overrides: Partial<PlaceCardListRow> = {},
): PlaceCardListRow => ({
  id,
  name: `List ${id}`,
  size: 5,
  rank: 2,
  band: 3,
  ...overrides,
});

describe("pickPlaceCardRank", () => {
  it("no lists: no rank, no band, on none", () => {
    expect(pickPlaceCardRank([], null)).toEqual({
      yourRank: null,
      myBand: null,
      onListsCount: 0,
    });
    expect(pickPlaceCardRank([], "a")).toEqual({
      yourRank: null,
      myBand: null,
      onListsCount: 0,
    });
  });

  it("without fromListId: the first (biggest) list's rank, the best band", () => {
    const lists = [
      list("big", { size: 9, rank: 4, band: 2 }),
      list("small", { size: 3, rank: 1, band: 5 }),
    ];
    expect(pickPlaceCardRank(lists, undefined)).toEqual({
      yourRank: { rank: 4, of: 9, listId: "big", listName: "List big" },
      myBand: 5,
      onListsCount: 2,
    });
  });

  it("fromListId naming one of the lists: that list's rank and band", () => {
    const lists = [
      list("big", { size: 9, rank: 4, band: 2 }),
      list("small", { size: 3, rank: 1, band: 5 }),
    ];
    expect(pickPlaceCardRank(lists, "big")).toEqual({
      yourRank: { rank: 4, of: 9, listId: "big", listName: "List big" },
      myBand: 2,
      onListsCount: 2,
    });
  });

  it("fromListId naming no list of the viewer's falls back as if absent", () => {
    const lists = [
      list("big", { size: 9, rank: 4, band: 2 }),
      list("small", { size: 3, rank: 1, band: 5 }),
    ];
    expect(pickPlaceCardRank(lists, "someone-elses")).toEqual(
      pickPlaceCardRank(lists, null),
    );
  });
});
