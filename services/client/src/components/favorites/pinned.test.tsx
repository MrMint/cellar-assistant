/**
 * F-49 (H-11): the pinned pages' header is AppBar's own, never an h1 of its
 * own. R-500 (LB39): the title and its count sit beside Back, as the boards
 * draw them, and stay at the top (R-485).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }),
  usePathname: () => "/favorites",
  useSearchParams: () => new URLSearchParams(),
}));

const { PinnedHeader } = await import("./pinned");

describe("the pinned pages' header (F-49)", () => {
  test("Back to Lists, with the title and its count beside it", () => {
    const html = renderToStaticMarkup(
      <PinnedHeader title="Favorites" count="4 items" />,
    );
    assert.match(html, /aria-label="Back to Lists"/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.doesNotMatch(html, /app-bar-large-title/);
    assert.match(
      html,
      /<h1 class="[^"]*\bt-screen\b[^"]*">Favorites<\/h1><p class="t-cap tabular[^"]*">4 items<\/p>/,
    );
    assert.match(html, /<header[^>]*class="[^"]*\bsticky\b/);
  });

  test("no count while it is unknown", () => {
    const html = renderToStaticMarkup(<PinnedHeader title="Favorites" />);
    assert.doesNotMatch(html, /<p\b/);
  });
});
