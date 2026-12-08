/**
 * FI3-9 / H5-86 — the place page's pinned bar: Back reads "Back", ⋯ reads
 * "More for this place", and the place's name waits to take over the bar
 * once the hero scrolls away.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, prefetch: () => {} }),
  usePathname: () => "/places/p1",
  useSearchParams: () => new URLSearchParams(),
}));

const { PlaceAppBar } = await import("./PlaceAppBar");

describe("PlaceAppBar", () => {
  const html = renderToStaticMarkup(
    <PlaceAppBar
      name="Copper Lantern"
      overflow={[{ label: "Edit", onSelect: () => {} }]}
    />,
  );

  test("pinned: sticky to the scroller's top (FI3-9)", () => {
    assert.match(html, /data-slot="place-bar"[^>]*class="[^"]*\bsticky\b/);
  });

  test("Back reads Back; ⋯ reads More for {name} (H5-86, board a11y table)", () => {
    assert.match(html, /aria-label="Back"/);
    assert.doesNotMatch(html, /aria-label="Map"/);
    assert.match(html, /aria-label="More for Copper Lantern"/);
    assert.doesNotMatch(html, /More actions/);
  });

  test("the compact bar's name is there, hidden until the hero scrolls away", () => {
    assert.match(
      html,
      /data-slot="place-bar-title"[^>]*class="[^"]*opacity-0[^"]*"><span class="truncate">Copper Lantern</,
    );
  });
});
