import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  cellarSearchSummaryText,
  elsewhereGroups,
  elsewhereMeta,
} from "./CellarSearchSummary";

describe("the line above a cellar search (X04)", () => {
  test("counts bottles, not cards", () => {
    assert.deepEqual(
      cellarSearchSummaryText({
        search: "lagavulin",
        bottleCount: 3,
        meaning: "USED",
      }),
      { count: "3 bottles match “lagavulin”", note: null },
    );
    assert.equal(
      cellarSearchSummaryText({
        search: "x",
        bottleCount: 1,
        meaning: "USED",
      }).count,
      "1 bottle matches “x”",
    );
  });

  test("says when the list is names only, even when it is empty", () => {
    assert.deepEqual(
      cellarSearchSummaryText({
        search: "smoky",
        bottleCount: 0,
        meaning: "UNAVAILABLE",
      }),
      {
        count: null,
        note: "Matching names only: searching by taste isn't available right now.",
      },
    );
  });
});

describe("search elsewhere (CEL-40)", () => {
  const hit = (cellarId: string, name: string, count = 1) => ({
    cellar: { id: cellarId, name },
    count,
  });

  test("one group per cellar, named, in the order the hits came", () => {
    const groups = elsewhereGroups([
      hit("c2", "Bar Cart"),
      hit("c3", "Fridge", 3),
      hit("c2", "Bar Cart", 2),
    ]);
    assert.deepEqual(
      groups.map((g) => [g.title, g.count, g.hits.length]),
      [
        ["In Bar Cart", 3, 2],
        ["In Fridge", 3, 1],
      ],
    );
    assert.deepEqual(elsewhereGroups([]), []);
  });

  test("a row's meta: what the card says, then ×N for a group", () => {
    assert.equal(
      elsewhereMeta({ subtitle: "Maker · IPA", count: 1 }),
      "Maker · IPA",
    );
    assert.equal(elsewhereMeta({ subtitle: "Maker", count: 2 }), "Maker · ×2");
    assert.equal(elsewhereMeta({ subtitle: undefined, count: 1 }), "");
  });
});
