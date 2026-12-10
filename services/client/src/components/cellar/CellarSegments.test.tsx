/**
 * F-139 (FR-5, amended), RA-18 (3): the Cellars board's switch reads
 * "Cellars · Recipes", and Recipes goes to recipes. A11Y-2/A11Y-13: the
 * strip is outlined as a group, the current segment wears the ring.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, prefetch: () => {} }),
  usePathname: () => "/cellars",
  useSearchParams: () => new URLSearchParams(),
}));

const { renderToStaticMarkup } = await import("react-dom/server");
const { CELLAR_SEGMENTS, CellarSegments } = await import("./CellarSegments");

describe("Cellars · Recipes (F-139)", () => {
  test("the board's words: Cellars · Recipes", () => {
    assert.deepEqual(
      CELLAR_SEGMENTS.map((s) => `${s.label} -> ${s.href}`),
      ["Cellars -> /cellars", "Recipes -> /recipes"],
    );
    const out = renderToStaticMarkup(<CellarSegments current="cellars" />);
    assert.match(out, /<a[^>]*href="\/recipes"[^>]*>Recipes</);
  });

  test("each segment is 44 px tall (CA-8, F-140)", () => {
    const out = renderToStaticMarkup(<CellarSegments current="cellars" />);
    assert.equal(out.match(/(?<![\w-])h-11\b/g)?.length, 2);
    assert.doesNotMatch(out, /min-h-10/);
  });

  test("outlined as a group, the current one sel with an inset ink ring (A11Y-2, A11Y-13)", () => {
    const out = renderToStaticMarkup(<CellarSegments current="cellars" />);
    assert.match(out, /<nav[^>]*class="[^"]*\bborder-edge-2\b/);
    const current = out.match(/<a[^>]*aria-current="page"[^>]*>/)?.[0] ?? "";
    assert.match(current, /\bbg-sel\b/);
    assert.match(current, /\binset-ring-ink\b/);
    const other = out.match(/<a(?![^>]*aria-current)[^>]*>/)?.[0] ?? "";
    assert.doesNotMatch(other, /inset-ring-ink/);
  });
});

describe("the desktop header's segment (F-147, H5C-header-2, F-45)", () => {
  test("sits in the header's `beside` slot after the title, not in `back`", async () => {
    const { CellarsDesktopHeader } = await import("./CellarSegments");
    for (const current of ["cellars", "recipes"] as const) {
      const header = CellarsDesktopHeader({ current }) as {
        props: { back?: unknown; beside?: { props: { className?: string } } };
      };
      assert.equal(header.props.back, undefined, current);
      assert.ok(header.props.beside !== undefined, current);
      // The slot orders it; no `order-last` trick in the back slot.
      assert.doesNotMatch(
        header.props.beside.props.className ?? "",
        /order-last/,
      );
    }
  });
});
