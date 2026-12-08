/**
 * F-135: Favorites' count and strip counts come from `Viewer.lovedCounts`
 * (F-87), never from counting a page of `favorites`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { print } from "graphql";
import { LovedCountsQuery, lovedTotal } from "./loved-counts";

const counts = {
  drinks: 25,
  recipes: 2,
  beer: 16,
  wine: 5,
  spirit: 4,
  coffee: 0,
  sake: null,
  tea: 0,
};

describe('lovedTotal (pin-favorites "n items")', () => {
  test("drinks and recipes together", () => {
    assert.equal(lovedTotal(counts), 27);
  });
  test("a count the server left null counts as none", () => {
    assert.equal(lovedTotal({ ...counts, recipes: null }), 25);
  });
  test("nothing loved is zero; no counts read is unknown", () => {
    assert.equal(lovedTotal({ ...counts, drinks: 0, recipes: 0 }), 0);
    assert.equal(lovedTotal(null), null);
  });
});

describe("LovedCountsQuery", () => {
  test("reads me.lovedCounts, every kind the chips show", () => {
    const source = print(LovedCountsQuery as never);
    for (const field of [
      "lovedCounts",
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
