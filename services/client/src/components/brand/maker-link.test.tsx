/**
 * Every link to a maker opens `/makers/[id]` (L19, H-25). Since H5-47 the
 * link is About's Maker row; the hero's meta line names the maker as words.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ItemFacts } from "@/components/item/ItemFacts";
import { heroMetaLine } from "@/components/item/ItemHero";
import { makerLink } from "@/components/item/item-page-model";

describe("the item page's maker link", () => {
  test("About's Maker row opens /makers/[id]", () => {
    const html = renderToStaticMarkup(
      <ItemFacts
        facts={[{ label: "Style", value: "Red" }]}
        flavorProfile={null}
        ingredients={null}
        maker={makerLink({ brandId: "b1", name: "Vietti" })}
      />,
    );
    assert.match(html, /href="\/makers\/b1"/);
    assert.doesNotMatch(html, /href="\/brands\//);
  });

  test("the hero's meta line ends with the maker, once", () => {
    assert.equal(
      heroMetaLine(["2016", "Nebbiolo", "Vietti", "14%"], "Vietti"),
      "2016 · Nebbiolo · 14% · Vietti",
    );
    assert.equal(heroMetaLine([null, "", "Nebbiolo"], null), "Nebbiolo");
  });
});
