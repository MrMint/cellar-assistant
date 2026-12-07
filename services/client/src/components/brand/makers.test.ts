import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { FragmentOf } from "@/lib/api/graphql";
import { sentenceCase } from "./brand-type-display";
import { makerRowFromCard } from "./makers";
import type { BrandListCardFragment } from "./queries";
import { brandSubtitle, kindCount } from "./shelf";

const card = (
  over: Record<string, unknown>,
): FragmentOf<typeof BrandListCardFragment> =>
  ({
    __typename: "Brand",
    id: "b1",
    name: "Hoshizora Shuzo",
    brandType: "brewery",
    firstItemType: "SAKE",
    description: null,
    logoUrl: null,
    parentBrandId: null,
    itemCount: 3,
    ...over,
  }) as unknown as FragmentOf<typeof BrandListCardFragment>;

describe("makers index rows (CEL-51, CEL-46)", () => {
  test("name, kind and count in the kind's word, opening /makers/<id>", () => {
    const row = makerRowFromCard(card({}));
    assert.equal(row.href, "/makers/b1");
    assert.equal(row.description, "Brewery · 3 sakes");
    assert.equal(row.label, "Hoshizora Shuzo, maker, 3 sakes");
  });

  test("no kind and no first item: the count alone, in items", () => {
    const row = makerRowFromCard(
      card({ brandType: null, firstItemType: null, itemCount: 1 }),
    );
    assert.equal(row.description, "1 item");
  });
});

describe("maker counts (CEL-46) and sentence case (CEL-47)", () => {
  test("a count reads in the kind's own word", () => {
    assert.equal(kindCount(1, "WINE"), "1 wine");
    assert.equal(kindCount(23, "BEER"), "23 beers");
    assert.equal(kindCount(4, null), "4 items");
  });

  test("the subtitle: one kind, each kind when all loaded, else items", () => {
    assert.equal(brandSubtitle([{ type: "WINE" }], 1), "1 wine");
    assert.equal(
      brandSubtitle(
        [{ type: "WINE" }, { type: "WINE" }, { type: "SPIRIT" }],
        3,
      ),
      "2 wines · 1 spirit",
    );
    assert.equal(
      brandSubtitle([{ type: "WINE" }, { type: "SPIRIT" }], 40),
      "40 items",
    );
  });

  test("stored words never render in caps or title case", () => {
    assert.equal(sentenceCase("ZINFANDEL"), "Zinfandel");
    assert.equal(sentenceCase("wine_producer"), "Wine producer");
    assert.equal(sentenceCase("CABERNET_SAUVIGNON"), "Cabernet sauvignon");
  });
});
