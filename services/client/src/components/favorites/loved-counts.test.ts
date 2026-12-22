/**
 * F-135: Favorites' count and strip counts come from `Viewer.lovedCounts`
 * (F-87), never from counting a page of `favorites`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { print } from "graphql";
import { pinCountsFromResult } from "@/components/tier-list/lists/queries";
import { favoritePlaceRow } from "./adapter";
import { LovedCountsQuery, lovedTotal } from "./loved-counts";
import { lovedKindFromParam } from "./loved-recipes";

const counts = {
  drinks: 25,
  recipes: 2,
  beer: 16,
  wine: 5,
  spirit: 4,
  coffee: 0,
  sake: null,
  tea: 0,
  places: 3,
};

describe('lovedTotal (pin-favorites "n items")', () => {
  test("drinks, recipes and places together (LISTS-3)", () => {
    assert.equal(lovedTotal(counts), 30);
  });
  test("a count the server left null counts as none", () => {
    assert.equal(lovedTotal({ ...counts, recipes: null }), 28);
  });
  test("nothing loved is zero; no counts read is unknown", () => {
    assert.equal(lovedTotal({ drinks: 0, recipes: 0, places: 0 }), 0);
    assert.equal(lovedTotal(null), null);
  });
});

describe("the Lists pin counts what the page counts (LISTS-20)", () => {
  test("drinks, recipes and places, not the drinks alone", () => {
    const pins = pinCountsFromResult({
      me: {
        id: "me",
        lovedCounts: { drinks: 4, recipes: 1 },
        favoritePlaces: { totalCount: 2 },
        wantToTry: { totalCount: 0 },
      },
      rankings: { __typename: "RankingsConnection", totalCount: 9 },
    } as never);
    assert.equal(pins.favorites, 7);
  });
  test("a session that ended is unknown, not zero", () => {
    assert.equal(
      pinCountsFromResult({
        me: null,
        rankings: { __typename: "RankingsConnection", totalCount: 9 },
      } as never).favorites,
      null,
    );
  });
});

describe("favoritePlaceRow (LISTS-3)", () => {
  const place = {
    id: "p1",
    name: "The Wine Bar",
    displayName: null,
    primaryCategory: "wine_bar",
    locality: "Madison",
    photos: { edges: [] },
  };
  test("its kind and city, and a link to the place", () => {
    const row = favoritePlaceRow({ id: "i1", place } as never);
    assert.equal(row.name, "The Wine Bar");
    assert.equal(row.meta, "Wine bar · Madison");
    assert.equal(row.href, "/places/p1");
  });
  test("a place with neither says Place", () => {
    const bare = { ...place, primaryCategory: null, locality: null };
    assert.equal(
      favoritePlaceRow({ id: "i1", place: bare } as never).meta,
      "Place",
    );
  });
  test("the strip's Place cell is ?kind=places", () => {
    assert.equal(lovedKindFromParam("places"), "places");
  });
});

describe("LovedCountsQuery", () => {
  test("reads me.lovedCounts, every kind the chips show", () => {
    const source = print(LovedCountsQuery as never);
    for (const field of [
      "lovedCounts",
      "favoritePlaces",
      "drinks",
      "recipes",
      "beer",
      "wine",
      "spirit",
      "coffee",
      "sake",
      "tea",
    ]) {
      assert.match(source, new RegExp(`\\b${field}\\b`));
    }
  });
});
