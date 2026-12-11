/**
 * QA fix round (FOCUS): F-10, the places number opens the map's list of
 * places rather than a `/places` that 404s (FR-6, WALK-A-6, WALK-B-3);
 * F-31, each stat tile is a 44+ target (QACHECK-4: they were 86 x 39).
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/me",
}));

const { MeCountRow, TILE_HREF } = await import("./MeHub");

const html = renderToStaticMarkup(
  <MeCountRow counts={{ bottles: 225, logs: 300, places: 49, tierLists: 5 }} />,
);

describe("Me hub numbers (F-10, F-31)", () => {
  test("the places number opens the map on the places you have been, never /places (F-70)", () => {
    assert.equal(TILE_HREF.places, "/map?visitStatuses=visited");
    assert.match(
      html,
      /<a\b[^>]*href="\/map\?visitStatuses=visited"[^>]*data-count="places"|<a\b[^>]*data-count="places"[^>]*href="\/map\?visitStatuses=visited"/,
    );
    assert.doesNotMatch(html, /href="\/places"/);
  });

  test("the strip carries no padding; each cell carries the 12 px, so the link is the strip's height", () => {
    assert.match(html, /data-slot="stat-strip" class="[^"]*\bpy-0\b/);
    assert.doesNotMatch(html, /data-slot="stat-strip" class="[^"]*\bpy-3\b/);
    const cells = [...html.matchAll(/data-slot="stat-cell" class="([^"]*)"/g)];
    assert.equal(cells.length, 4);
    for (const [, cls] of cells) assert.match(cls ?? "", /\bpy-3\b/);
  });
});
