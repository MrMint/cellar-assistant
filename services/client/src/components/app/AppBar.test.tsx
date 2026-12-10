/**
 * F-23 (FD-D7): a long title in the app bar truncates short of the actions,
 * with a gap, instead of running up to the ⋯ button.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    back: () => {},
    forward: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/cellars/1/items/2",
  useSearchParams: () => new URLSearchParams(),
}));

const { renderToStaticMarkup } = await import("react-dom/server");
const { AppBar } = await import("./AppBar");
const { More } = await import("./icons");

const LONG = "Boon Oude Geuze Mariage Parfait";

describe("AppBar title (F-23)", () => {
  test("a long title truncates, with a gap before the actions", () => {
    const html = renderToStaticMarkup(
      <AppBar
        title={LONG}
        parent="/cellars/1"
        actions={[{ label: "More actions", icon: More, onSelect: () => {} }]}
      />,
    );
    const slot = /<div data-slot="app-bar-title" class="([^"]*)"/.exec(html);
    assert.ok(slot, "the title has its own slot");
    const classes = (slot[1] ?? "").split(" ");
    assert.ok(classes.includes("min-w-0"), "the slot may shrink");
    assert.ok(classes.includes("pr-2"), "a gap before the actions");
    assert.match(html, /<h1 class="[^"]*truncate[^"]*">Boon Oude Geuze/);
    assert.ok(
      html.indexOf('data-slot="app-bar-title"') <
        html.indexOf('aria-label="More actions"'),
      "the actions follow the title",
    );
  });
});
