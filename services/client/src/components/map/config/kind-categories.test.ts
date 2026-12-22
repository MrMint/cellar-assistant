/** F-18 (FR-5): the kind chips as the server's category filter. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MAP_KINDS } from "@cellar-assistant/contracts/map-tiles";
import { filterKindOfCategory } from "../core/map-places";
import {
  chipKinds,
  combineCategories,
  kindCategories,
} from "./kind-categories";

describe("kindCategories", () => {
  test("no chip is no filter", () => {
    assert.equal(kindCategories([]), undefined);
  });

  test("every chip's categories are that chip's, on the client too", () => {
    for (const kind of ["coffee", "food", "beer", "wine"] as const) {
      const cats = kindCategories([kind]) ?? [];
      assert.ok(cats.length > 0, kind);
      for (const c of cats) assert.equal(filterKindOfCategory(c), kind, c);
    }
  });

  test("Bar holds the beer and wine bars as well as its own (FRESH-16)", () => {
    const bar = kindCategories(["bar"]) ?? [];
    assert.ok(bar.includes("cocktail_bar"));
    assert.ok(bar.includes("beer_bar"));
    assert.ok(bar.includes("wine_bar"));
    assert.ok(!(kindCategories(["beer"]) ?? []).includes("wine_bar"));
  });

  test("Food holds every restaurant subtype in the data", () => {
    const food = kindCategories(["food"]) ?? [];
    for (const c of ["restaurant", "sushi_restaurant", "thai_restaurant"]) {
      assert.ok(food.includes(c as never), c);
    }
  });

  test("two chips are the union, sorted", () => {
    const two = kindCategories(["coffee", "wine"]) ?? [];
    assert.deepEqual(two, [...two].sort());
    assert.ok(two.includes("cafe") && two.includes("winery"));
  });
});

describe("combineCategories", () => {
  test("either alone passes through", () => {
    assert.equal(combineCategories(undefined, undefined), undefined);
    assert.deepEqual(combineCategories(["cafe"], undefined), ["cafe"]);
    assert.deepEqual(combineCategories(undefined, ["bar"]), ["bar"]);
  });

  test("both narrow; nothing shared keeps the chips", () => {
    assert.deepEqual(combineCategories(["cafe", "bar"], ["bar", "pub"]), [
      "bar",
    ]);
    assert.deepEqual(combineCategories(["cafe"], ["bar"]), ["bar"]);
  });
});

describe("chipKinds (FR-8)", () => {
  test("every chip is one of the index's kinds, sent once and sorted", () => {
    assert.equal(chipKinds([]), undefined);
    assert.deepEqual(chipKinds(["wine", "coffee", "wine"]), ["coffee", "wine"]);
    for (const chip of ["coffee", "food", "bar", "beer", "wine"] as const) {
      assert.ok((MAP_KINDS as readonly string[]).includes(chip), chip);
    }
  });
});
