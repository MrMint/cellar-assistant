/**
 * VD-2: at 320 the item page's score ran under the heart. The heart is
 * placed over the end of the stars' row, so the row that holds the score has
 * to keep its room and wrap. Whether it does is layout, seen in a browser at
 * 320, 340, 360, 390 and 1440; this keeps the rule on the row.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("VD-2: the row holding the score keeps the heart's room and wraps", () => {
  const source = readFileSync(
    new URL("./ItemPageView.tsx", import.meta.url),
    "utf8",
  );
  const verdict = source.slice(source.indexOf('data-slot="item-verdict"'));
  const row = /<div className="(relative[^"]*)">\s*<AddReview/.exec(verdict);
  assert.ok(row?.[1], "the row around AddReview");
  // The heart is 44 wide, 8 of it hanging past the row.
  assert.match(row[1], /\[&_:has\(>\.t-score\)\]:pr-10/);
  assert.match(row[1], /\[&_:has\(>\.t-score\)\]:flex-wrap/);
});

/* Measured in a browser at 320, 360, 375, 390 and 430: the editor's five stars
   and its score are where the page's own were. */
test("R-537: the editor's stars are drawn at the page's size, in the page's place", () => {
  const source = readFileSync(
    new URL("./ItemPageView.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /\[data-slot=stars\]>\*\]:size-11\.5/);
  assert.match(source, /\[data-star\]_\[data-slot=star\]\]:size-11\.5/);
  assert.doesNotMatch(source, /min-\[3\d\dpx\]:\[&_\[data-slot=stars\]/);
});
