/**
 * F-34 (WALK-A-16): on the desk item page the header's title (the cellar's
 * name) is not an h1, so the item's own name (ItemHero) is the page's one h1.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

const seen: Record<string, unknown>[] = [];
mock.module("@/components/shell/DesktopHeader", () => ({
  DesktopHeaderContent: (props: Record<string, unknown>) => {
    seen.push(props);
    return null;
  },
}));
mock.module("@/hooks/useMediaQuery", () => ({
  breakpointUp: () => "(min-width: 900px)",
  useMediaQuery: () => true,
}));
mock.module("../ItemAppBar", () => ({
  ItemAppBar: () => null,
  ItemDesktopBack: () => null,
  ItemMoreButton: () => null,
}));
mock.module("./ItemMenu", () => ({
  ItemMenu: ({ bar }: { bar: (more: null) => unknown }) => bar(null),
}));

const { ItemTop } = await import("./ItemTop");

describe("ItemTop on a desk (F-34)", () => {
  test("the header's cellar name is not a heading", () => {
    renderToStaticMarkup(
      <ItemTop
        {...({
          parent: "/cellars/c1",
          cellarName: "Home Cellar",
          itemId: "i1",
          itemType: "WINE",
          itemName: "Barolo",
          editHref: null,
        } as unknown as Parameters<typeof ItemTop>[0])}
      />,
    );
    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.title, "Home Cellar");
    assert.equal(seen[0]?.heading, false);
  });
});
