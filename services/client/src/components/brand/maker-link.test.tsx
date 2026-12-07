/**
 * Every link to a maker opens `/makers/[id]` (L19, H-25): the item hero's
 * producer line no longer leans on the `/brands/[id]` redirect.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

// The heart needs an urql client; it is beside the point here.
mock.module("@/components/item/LoveButton", () => ({
  LoveButton: () => <button type="button">Love</button>,
}));

const { ItemHero } = await import("@/components/item/ItemHero");

describe("the item hero's maker link", () => {
  test("opens /makers/[id]", () => {
    const html = renderToStaticMarkup(
      <ItemHero
        itemId="item-1"
        type="WINE"
        name="Barolo"
        isFavorite={false}
        producer={{ brandId: "b1", name: "Vietti" }}
        subtitle={[]}
        picture={<div />}
      />,
    );
    assert.match(html, /href="\/makers\/b1"/);
    assert.doesNotMatch(html, /href="\/brands\//);
  });
});
