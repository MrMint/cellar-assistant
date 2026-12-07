import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { FragmentOf } from "@/lib/api/graphql";
import { sentenceCase } from "./brand-type-display";
import {
  byMostItems,
  makerMark,
  makerRowFromCard,
  makersCountLine,
} from "./makers";
import type { BrandListCardFragment } from "./queries";
import { brandSubtitle, kindCount, makerCount } from "./shelf";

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

  test("a maker with nothing reads 'No bottles yet', never '0 items' (W-12)", () => {
    const row = makerRowFromCard(
      card({ brandType: "winery", firstItemType: null, itemCount: 0 }),
    );
    assert.equal(row.description, "Winery · No bottles yet");
    assert.equal(row.label, "Hoshizora Shuzo, maker, no bottles yet");
    assert.equal(makerCount(0, null), "No bottles yet");
    assert.equal(makerCount(2, "BEER"), "2 beers");
    assert.equal(brandSubtitle([], 0), "No bottles yet");
  });

  test("the board's two-letter round monogram (FI-11)", () => {
    assert.equal(makerRowFromCard(card({})).mark, "HS");
    assert.equal(makerMark("Krug"), "K");
    assert.equal(makerMark("Domaine de la Romanée-Conti"), "DD");
    assert.equal(makerMark("Smith & Hook"), "SH");
    assert.equal(makerMark("  "), "");
  });

  test("matches sort like the index: most items first, ties A to Z (L39)", () => {
    const rows = [
      makerRowFromCard(card({ id: "a", name: "bravo", itemCount: 2 })),
      makerRowFromCard(card({ id: "b", name: "Alpha", itemCount: 2 })),
      makerRowFromCard(card({ id: "c", name: "Zulu", itemCount: 9 })),
      makerRowFromCard(card({ id: "d", name: "Aardvark", itemCount: 0 })),
    ];
    assert.deepEqual(
      byMostItems(rows).map((row) => row.name),
      ["Zulu", "Alpha", "bravo", "Aardvark"],
    );
  });

  test("the count line says the order, or how many match", () => {
    assert.equal(makersCountLine(138, false), "138 makers · most items first");
    assert.equal(makersCountLine(1, false), "1 maker · most items first");
    assert.equal(makersCountLine(3, true), "3 matches");
    assert.equal(makersCountLine(1, true), "1 match");
    assert.equal(makersCountLine(0, true), null);
    assert.equal(makersCountLine(null, false), null);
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
