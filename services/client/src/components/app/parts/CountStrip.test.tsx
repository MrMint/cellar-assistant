/**
 * F-136 (cellar-a F-66, H5C-cellara-2): the count strip's segments have an
 * intrinsic width. They no longer shrink to nothing in a crowded row (kind
 * chips squashed to 24 px, labels overlapping, targets under 44); a strip
 * with more cells than its row has room for scrolls instead.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { color, light } from "@/lib/tokens";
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

/** WCAG 2 contrast of two opaque #rrggbb colours. */
const contrast = (a: string, b: string): number => {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
/** The role classes a segment paints with, as palette keys. */
const TEXT: Record<string, "ink1" | "ink2"> = {
  "text-ink": "ink1",
  "text-ink-2": "ink2",
};
const FILL: Record<string, "surface3"> = { "bg-sel": "surface3" };
const roles = (cls: string[]) => ({
  text: cls.flatMap((c) => TEXT[c] ?? []),
  fill: cls.flatMap((c) => FILL[c] ?? []),
});

describe("CountFilters: every label reads at 4.5:1 (F-173)", () => {
  test("the selected All: the ink role on the sel fill, at 4.5:1 in both themes", () => {
    const all = segments[0];
    assert.ok(all, "no All segment");
    assert.match(markup, /aria-pressed="true" data-slot="count-filters-all"/);
    const { text, fill } = roles(all.cls);
    assert.deepEqual(text, ["ink1"], "the label is not one ink role");
    assert.deepEqual(fill, ["surface3"], "the selected fill is not sel");
    // The "All" word sets no colour of its own: it is the button's ink.
    assert.match(all.body, /<span class="t-micro">All<\/span>/);
    for (const palette of [color, light]) {
      assert.ok(contrast(palette.ink1, palette.surface3) >= 4.5);
    }
  });

  test("an unselected cell's ink-2 label reads on the page, both themes", () => {
    for (const segment of segments.slice(1)) {
      assert.deepEqual(roles(segment.cls).text, ["ink2"], segment.body);
      assert.deepEqual(roles(segment.cls).fill, [], segment.body);
    }
    for (const palette of [color, light]) {
      for (const page of [palette.bg, palette.surface1]) {
        assert.ok(contrast(palette.ink2, page) >= 4.5);
      }
    }
  });
});
