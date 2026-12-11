/**
 * F-49 (H-11): the pinned pages' header is AppBar's own: Back on its row and
 * the large title under it (`largeTitle`), never an h1 of its own beside
 * Back.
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
  test("Back to Lists, then the large title on its own row", () => {
    const html = renderToStaticMarkup(
      <PinnedHeader title="Favorites" count="4 items" />,
    );
    assert.match(html, /aria-label="Back to Lists"/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(
      html,
      /<h1 data-slot="app-bar-large-title" class="t-large[^"]*">Favorites<\/h1>/,
    );
    // The count sits under the title, outside the Back row.
    const row = html.slice(0, html.indexOf("app-bar-large-title"));
    assert.doesNotMatch(row, /4 items/);
    assert.match(html, /<p class="t-cap tabular[^"]*">4 items<\/p>/);
  });

  test("no count while it is unknown", () => {
    const html = renderToStaticMarkup(<PinnedHeader title="Favorites" />);
    assert.doesNotMatch(html, /<p\b/);
  });
});
