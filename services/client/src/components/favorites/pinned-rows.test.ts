/**
 * The pinned pages' row rules as data (Social-Lists `pin-top`,
 * `pin-favorites`, `pin-want`): Top rated's star groups, an item row's
 * "Kind · Maker", and the strip's kind order.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  groupByStars,
  itemPinnedRow,
  kindCells,
  metaLine,
  PINNED_KINDS,
} from "./pinned-rows";

describe("groupByStars (pin-top: 5.0 ★ 21)", () => {
  test("grouped to the half star, best first, board order kept within a group", () => {
    const groups = groupByStars(
      [
        { id: "a", s: 4.5 },
        { id: "b", s: 5 },
        { id: "c", s: 4.4 },
        { id: "d", s: 5 },
        { id: "e", s: null },
      ],
      (row) => row.s,
    );
    assert.deepEqual(
      groups.map((g) => [g.label, g.rows.map((r) => r.id)]),
      [
        ["5.0", ["b", "d"]],
        ["4.5", ["a", "c"]],
      ],
    );
  });
  test("nothing scored is no groups", () => {
    assert.deepEqual(
      groupByStars([{ s: null }], (row) => row.s),
      [],
    );
  });
});

describe("itemPinnedRow", () => {
  const item = { id: "i1", itemId: "i1", name: "Saison", score: 4 };
  test("Kind · Maker, the item's page, the kind's glyph without a photo", () => {
    const row = itemPinnedRow({ type: "BEER", item, maker: "Brasserie" });
    assert.equal(row.meta, "Beer · Brasserie");
    assert.equal(row.href, "/beers/i1");
    assert.equal(row.photoUrl, null);
    assert.equal(row.rating, null);
  });
  test("no maker is the kind alone; a rating leads when given", () => {
    const row = itemPinnedRow({ type: "WINE", item }, 4.5);
    assert.equal(row.meta, "Wine");
    assert.equal(row.rating, 4.5);
  });
});

test("metaLine skips the empty parts", () => {
  assert.equal(metaLine(["Bar", null, " ", "Madison"]), "Bar · Madison");
});

test("the strip's kinds in the boards' order", () => {
  assert.deepEqual(PINNED_KINDS, [
    "BEER",
    "WINE",
    "SPIRIT",
    "COFFEE",
    "TEA",
    "SAKE",
  ]);
  assert.deepEqual(
    kindCells((kind) => (kind === "TEA" ? 2 : null)).map((c) => c.count),
    [0, 0, 0, 0, 2, 0],
  );
});
