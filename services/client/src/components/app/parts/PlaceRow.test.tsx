/**
 * F-141 (map-a F-116, W-b-10): a three-digit rank ("#104") overflowed the
 * 40 × 40 rank tile at the tile's 16 px. From 100 up the rank takes the
 * smaller numeral type (`t-pin`, 12 px tabular), which fits four digits.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MapPin } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlaceRow } from "./PlaceRow";

const tileClasses = (rank: number): string[] => {
  const markup = renderToStaticMarkup(
    <PlaceRow
      name="Bar Goto"
      glyph={MapPin}
      where="Very good · Cocktail bar · 35 m"
      rank={{ rank, band: 4 }}
    />,
  );
  const tile = /<span data-slot="rank-tile"[^>]*class="([^"]*)"/.exec(markup);
  assert.ok(tile, "no rank tile");
  return (tile[1] ?? "").split(/\s+/);
};

describe("PlaceRow: the rank tile holds its number (F-141)", () => {
  test("one and two digits keep the tile's t-head", () => {
    for (const rank of [1, 10, 99]) {
      const cls = tileClasses(rank);
      assert.ok(cls.includes("t-head"), `#${rank}`);
      assert.ok(!cls.includes("t-pin"), `#${rank}`);
    }
  });

  test("three digits and up take t-pin and never wrap", () => {
    for (const rank of [100, 104, 1000]) {
      const cls = tileClasses(rank);
      assert.ok(cls.includes("t-pin"), `#${rank}`);
      assert.ok(!cls.includes("t-head"), `#${rank}`);
      assert.ok(cls.includes("whitespace-nowrap"), `#${rank}`);
    }
  });
});
