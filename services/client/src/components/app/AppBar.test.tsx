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
    const gap =
      /<span aria-hidden="true" data-slot="app-bar-title-gap" class="([^"]*)"/.exec(
        html,
      );
    assert.ok(gap, "a gap between the title and the actions");
    assert.ok(
      (gap[1] ?? "").split(" ").includes("shrink-0"),
      "it never shrinks",
    );
    assert.match(html, /<h1 class="[^"]*truncate[^"]*">Boon Oude Geuze/);
    assert.ok(
      html.indexOf("Boon Oude Geuze") <
        html.indexOf('data-slot="app-bar-title-gap"') &&
        html.indexOf('data-slot="app-bar-title-gap"') <
          html.indexOf('aria-label="More actions"'),
      "title, then the gap, then the actions",
    );
  });
});
