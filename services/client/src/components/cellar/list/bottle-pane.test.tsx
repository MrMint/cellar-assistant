/**
 * F-256 (V3-fid-2, Cellars-desktop `shelf-pane`): the shelf's pane says
 * where it is ("1 of 27") in its head and ends with an "Open the page" row.
 * The item page's sections are stood in for: this is about the pane's
 * frame, not the page's body.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";

mock.module("@/components/item/ItemPageView", () => ({
  ItemPageView: () => <div data-slot="page-view" />,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/cellars/c1/items",
  useSearchParams: () => new URLSearchParams(),
}));

const client = new Client({ url: "http://test.invalid", exchanges: [] });
const render = (node: ReactNode) =>
  renderToStaticMarkup(<Provider value={client}>{node}</Provider>);

const { ItemPane } = await import("@/components/item/ItemPane");
type Source = NonNullable<Parameters<typeof ItemPane>[0]["source"]>;
const ready = {
  state: {
    phase: "ready",
    data: {
      item: { itemId: "i1", type: "WINE", name: "Demo Red", myReview: null },
      editHref: null,
      addableCellars: [],
      bottles: [],
    },
  },
  refresh: () => {},
} as unknown as Source;

describe("the shelf pane's open-the-page row (F-256)", () => {
  test("with a page link, the body ends with an Open the page row to it", () => {
    const html = render(
      <ItemPane
        itemId="i1"
        itemType="WINE"
        cellarId="c1"
        source={ready}
        pageHref="/cellars/c1/wines/b1"
      />,
    );
    const row = html.match(
      /<a[^>]*data-slot="pane-page-row"[^>]*>.*?<\/a>/,
    )?.[0];
    assert.ok(row, "the row is drawn");
    assert.match(row, /href="\/cellars\/c1\/wines\/b1"/);
    assert.match(row, /Open the page/);
    assert.ok(
      html.indexOf('data-slot="page-view"') < html.indexOf("pane-page-row"),
      "after the page's sections",
    );
  });

  test("without one (search's quick look), no row", () => {
    const html = render(
      <ItemPane itemId="i1" itemType="WINE" source={ready} />,
    );
    assert.doesNotMatch(html, /pane-page-row/);
  });
});
