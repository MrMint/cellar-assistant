/** Select's ticks (Select-phone S1, S2): by bottle, whatever tile draws it. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  bottlesIn,
  listPicks,
  markOf,
  type Pick,
  type PickTile,
} from "./picks";
import { selectedWords } from "./select-words";

const pick = (id: string, over: Partial<Pick> = {}): Pick => ({
  id,
  cellarId: "home",
  itemId: `i-${id}`,
  type: "BEER",
  rating: null,
  finished: false,
  ...over,
});
const tile: PickTile = { key: "a1", bottles: [pick("a1"), pick("a2")] };

describe("a tile's box", () => {
  test("a ×2 tile is ticked, mixed or empty by its own bottles", () => {
    assert.equal(markOf(tile, new Map()), false);
    assert.equal(markOf(tile, new Map([["a1", pick("a1")]])), "mixed");
    assert.equal(
      markOf(tile, new Map(tile.bottles.map((b) => [b.id, b]))),
      true,
    );
  });

  test("F-210: a ×2 tile counts 2", () => {
    assert.deepEqual(
      bottlesIn([tile, { key: "b", bottles: [pick("b")] }]).map((b) => b.id),
      ["a1", "a2", "b"],
    );
  });
});

describe("what Add to list takes", () => {
  test("each kind apart, a drink once, only what is rated", () => {
    const kinds = listPicks([
      pick("a", { itemId: "ale", rating: 4 }),
      pick("b", { itemId: "ale", rating: 4 }),
      pick("c", { itemId: "red", type: "WINE" }),
    ]);
    assert.deepEqual(
      kinds.map((k) => [k.kind, k.picks.length, k.unrated]),
      [
        ["beer", 1, 0],
        ["wine", 0, 1],
      ],
    );
  });
});

describe("what the head says", () => {
  const at = (count: number, here: number) =>
    selectedWords({ count, here, where: "Home", left: null });
  test("the ticked ones out of sight are said, and never hidden", () => {
    assert.deepEqual(at(0, 0), { title: "Select bottles", sub: "Home" });
    // R-497: nothing hidden, so the list's name stays under the number.
    assert.deepEqual(at(3, 3), {
      title: "3 selected",
      sub: "Home",
      facts: false,
    });
    assert.deepEqual(at(3, 1), {
      title: "3 selected",
      sub: "1 shown here",
      facts: true,
    });
    assert.deepEqual(at(3, 0), {
      title: "3 selected",
      sub: "none shown here",
      facts: true,
    });
  });
  test("more than one act takes is said", () => {
    assert.match(at(5_001, 5_001).sub ?? "", /5,000 at most at a time/);
  });
});
