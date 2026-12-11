/** F-127 (FR-10, W-b-15): the Keys sheet says "Favorite", as the buttons do. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ITEM_PAGE_KEYS } from "./ItemPageKeys";

describe("the item page's keys copy (FR-10)", () => {
  test("H is Favorite, in US spelling", () => {
    const h = ITEM_PAGE_KEYS.rows.find((row) => row.keys === "H");
    assert.equal(h?.does, "Favorite");
  });

  test("no row says Favourite", () => {
    for (const row of ITEM_PAGE_KEYS.rows)
      assert.doesNotMatch(row.does, /Favourite/, row.keys);
  });
});
