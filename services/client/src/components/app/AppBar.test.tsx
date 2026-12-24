/**
 * F-238 (F-198, #1017): the app's scroller pads 16, and a sticky bar at
 * `top-0` stuck 16 below where it sits (its `-mt-4` pulls it into that
 * padding), over the large title under it. AppBar sets the offset once,
 * `-top-4`, so every page with a sticky bar is right without its own fix.
 *
 * F-23 (FD-D7): a long title in the app bar truncates short of the actions,
 * with a gap, instead of running up to the ⋯ button.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    replace: () => {},
    push: () => {},
    back: () => {},
    forward: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/me/settings",
  useSearchParams: () => new URLSearchParams(),
}));

mock.module("./BottomSheet", () => ({
  BottomSheet: ({ children }: { children?: unknown }) => children,
}));

const { renderToStaticMarkup } = await import("react-dom/server");
const { AppBar } = await import("./AppBar");
const { More } = await import("./icons");

const headerOf = (html: string) => /<header\b[^>]*>/.exec(html)?.[0] ?? "";

describe("AppBar sticky offset (F-238)", () => {
  test("a sticky bar pins at -top-4, matching its -mt-4, never top-0", () => {
    const header = headerOf(
      renderToStaticMarkup(<AppBar title="Settings" parent="/me" sticky />),
    );
    assert.match(header, /\bsticky\b/, header);
    assert.match(header, /\s-top-4\b/, header);
    assert.match(header, /\s-mt-4\b/, header);
    assert.doesNotMatch(header, /\stop-0\b/, header);
  });

  test("R-485, R-500: the title and its count sit beside Back", () => {
    const html = renderToStaticMarkup(
      <AppBar title="Top rated" meta="190 rated" parent="/tier-lists" sticky />,
    );
    assert.match(
      html,
      /<h1[^>]*>Top rated<\/h1><p class="[^"]*t-cap[^"]*">190 rated<\/p>/,
    );
    // From `md` the desktop header is the bar: this one does not stick.
    assert.match(headerOf(html), /\bmd:static\b/);
    // A row's chevron and buttons are z-10, and pass under the bar.
    assert.match(headerOf(html), /\sz-20\b/);
  });

  test("a bar that does not stick takes no offset", () => {
    const header = headerOf(
      renderToStaticMarkup(<AppBar title="Settings" parent="/me" />),
    );
    assert.doesNotMatch(header, /-top-4|\bsticky\b/, header);
  });
});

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

describe("AppBar overflow icons (R-498)", () => {
  const menu = (icon?: typeof More) =>
    renderToStaticMarkup(
      <AppBar
        title="A place"
        overflow={[{ label: "Edit place", icon, onSelect: () => {} }]}
      />,
    );

  test("an item's icon leads its label", () => {
    assert.match(menu(More), /<li><button[^>]*><svg.*?<\/svg>Edit place</);
  });

  test("an item with none is its label alone", () => {
    assert.match(menu(), /<li><button[^>]*>Edit place</);
  });
});
