/**
 * F-136 (cellar-a F-66, H5C-cellara-2): the count strip's segments have an
 * intrinsic width. They no longer shrink to nothing in a crowded row (kind
 * chips squashed to 24 px, labels overlapping, targets under 44); a strip
 * with more cells than its row has room for scrolls instead.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CountFilters } from "./CountStrip";

const markup = renderToStaticMarkup(
  <CountFilters
    aria-label="Kinds"
    all={{ label: "All", count: 27 }}
    cells={[
      { value: "wine", label: "Wine", count: 12 },
      { value: "coffee", label: "Coffee", count: 9 },
      { value: "spirit", label: "Spirit", count: 6 },
    ]}
    value={null}
    onValueChange={() => {}}
  />,
);
const words = (cls: string | undefined) => (cls ?? "").split(/\s+/);
/** Each segment button's class list and its inner markup. */
const segments = [
  ...markup.matchAll(/<button [^>]*class="([^"]*)"[^>]*>(.*?)<\/button>/g),
].map((m) => ({ cls: words(m[1]), body: m[2] ?? "" }));

describe("CountFilters: segments keep an intrinsic width (F-136)", () => {
  test("no segment may shrink below its content", () => {
    assert.equal(segments.length, 4);
    for (const segment of segments) {
      assert.ok(!segment.cls.includes("min-w-0"), segment.body);
    }
  });

  test("each label holds one line and at least the 44 target with its padding", () => {
    for (const segment of segments) {
      assert.ok(segment.cls.includes("px-1.5"), segment.body);
      assert.ok(segment.cls.includes("whitespace-nowrap"), segment.body);
      // The count line is at least 32: 32 + 2 × 6 padding = the 44 target.
      const count = /^<span class="([^"]*)"/.exec(segment.body);
      assert.ok(count, "no count line");
      assert.ok(words(count[1]).includes("min-w-8"));
    }
  });

  test("a strip wider than its row scrolls rather than squashing", () => {
    const strip = /<div class="([^"]*)"><button/.exec(markup);
    assert.ok(strip, "no strip");
    assert.ok(words(strip[1]).includes("overflow-x-auto"));
  });
});
