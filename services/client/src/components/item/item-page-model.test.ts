import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ITEM_TYPES_IN_ORDER } from "@/components/app/TypeChip";
import { blockNoun, bottleBlock } from "@/components/cellar/bottle-state";
import {
  bottleStateLine,
  bottlesCountLabel,
  checkFields,
  confirmCheckVariables,
  cookingRecipes,
  countedBlock,
  defaultLogBottle,
  itemFacts,
  PRODUCER_TITLE,
  producerTitle,
  sentence,
  shelfOrigin,
  shelfPager,
  tasteCells,
  type YourBottle,
} from "./item-page-model";

const core = { name: "X", description: null, country: "FRANCE" };

describe("tasteCells (X09: You · Friends · Everyone)", () => {
  test("always three cells, in order, each linking down the page", () => {
    const cells = tasteCells({
      mine: null,
      friends: { average: null, count: 0 },
      everyone: { average: null, count: 0 },
    });
    assert.deepEqual(
      cells.map((cell) => [cell.key, cell.label, cell.href]),
      [
        ["you", "You", "#your-review"],
        ["friends", "Friends", "#reviews"],
        ["everyone", "Everyone", "#reviews"],
      ],
    );
  });

  test("no number is words, never a zero", () => {
    const cells = tasteCells({
      mine: null,
      friends: { average: null, count: 0 },
      everyone: { average: null, count: 0 },
    });
    assert.deepEqual(
      cells.map((cell) => [cell.value, cell.note]),
      [
        [null, "Rate it"],
        [null, "No friends' ratings"],
        [null, "No ratings yet"],
      ],
    );
  });

  test("averages carry their counts, singular and plural", () => {
    const cells = tasteCells({
      mine: 4.5,
      friends: { average: 4.25, count: 1 },
      everyone: { average: 3.9, count: 12 },
    });
    assert.deepEqual(
      cells.map((cell) => [cell.value, cell.note]),
      [
        [4.5, "Your rating"],
        [4.25, "1 friend"],
        [3.9, "12 ratings"],
      ],
    );
  });

  test("a count of zero hides an average the server sent anyway", () => {
    const [, friends] = tasteCells({
      mine: null,
      friends: { average: 3, count: 0 },
      everyone: { average: 3, count: 1 },
    });
    assert.equal(friends?.value, null);
  });

  test("never a percentage in any cell's words", () => {
    for (const cell of tasteCells({
      mine: 2,
      friends: { average: 5, count: 3 },
      everyone: { average: 1, count: 2 },
    })) {
      assert.doesNotMatch(cell.note, /%/);
    }
  });
});

describe("itemFacts (X09: a fact sheet for all six types)", () => {
  test("wine, in the board's order: style, variety, region, strength, country, vintage", () => {
    assert.deepEqual(
      itemFacts("WINE", core, {
        vintage: "2016-01-01",
        wineStyle: "ROSE",
        variety: "SYRAH_SHIRAZ",
        region: "Rhône",
        specialDesignation: "GRAND_CRU",
        vineyardDesignation: "La Landonne",
        alcoholContentPercentage: 13.5,
      }),
      [
        { label: "Style", value: "Rosé" },
        { label: "Variety", value: "Syrah/Shiraz" },
        { label: "Region", value: "Rhône" },
        { label: "Strength", value: "13.5%" },
        { label: "Country", value: "France" },
        { label: "Vintage", value: "2016" },
        { label: "Designation", value: "Grand Cru" },
        { label: "Vineyard", value: "La Landonne" },
      ],
    );
  });

  test("a wine with no vintage is non-vintage, and says so (X19)", () => {
    assert.deepEqual(
      itemFacts("WINE", { ...core, country: null }, { vintage: null }),
      [{ label: "Vintage", value: "NV" }],
    );
  });

  test("beer: style, strength, IBU (H5-47: 'Strength', not ABV)", () => {
    assert.deepEqual(
      itemFacts(
        "BEER",
        { ...core, country: null },
        {
          beerStyle: "IPA",
          alcoholContentPercentage: 6.5,
          internationalBitternessUnit: 60,
        },
      ),
      [
        { label: "Style", value: "Ipa" },
        { label: "Strength", value: "6.5%" },
        { label: "IBU", value: "60" },
      ],
    );
  });

  test("spirit: type, free-text style, strength, country", () => {
    assert.deepEqual(
      itemFacts("SPIRIT", core, {
        spiritType: "BRANDY_COGNAC",
        spiritStyle: "VSOP",
        alcoholContentPercentage: 40,
      }),
      [
        { label: "Type", value: "Brandy & Cognac" },
        { label: "Style", value: "VSOP" },
        { label: "Strength", value: "40%" },
        { label: "Country", value: "France" },
      ],
    );
  });

  test("coffee: roast, species, cultivar, process", () => {
    assert.deepEqual(
      itemFacts(
        "COFFEE",
        { ...core, country: "ETHIOPIA" },
        {
          roastLevel: "LIGHT",
          species: "ARABICA",
          cultivar: "HEIRLOOM",
          process: "WASHED",
        },
      ),
      [
        { label: "Roast", value: "Light" },
        { label: "Species", value: "Arabica" },
        { label: "Cultivar", value: "Heirloom" },
        { label: "Process", value: "Washed" },
        { label: "Country", value: "Ethiopia" },
      ],
    );
  });

  test("sake keeps the restored labels, then region and country", () => {
    const facts = itemFacts(
      "SAKE",
      { ...core, country: "JAPAN" },
      {
        category: "JUNMAI",
        polishGrade: 50,
        aminoAcid: 1.2,
        region: "Niigata",
      },
    );
    assert.deepEqual(facts, [
      { label: "Category", value: "Junmai" },
      { label: "Polish grade", value: "50%" },
      { label: "Amino acid", value: "1.2" },
      { label: "Region", value: "Niigata" },
      { label: "Country", value: "Japan" },
    ]);
  });

  test("tea keeps the restored labels, in sentence case ('Steep temp')", () => {
    const facts = itemFacts(
      "TEA",
      { ...core, country: null },
      { steepingTemperature: "80°C", isOrganic: true },
    );
    assert.deepEqual(facts, [
      { label: "Steep temp", value: "80°C" },
      { label: "Organic", value: "Yes" },
    ]);
  });

  test("nothing recorded is no rows — and nothing is estimated", () => {
    for (const type of ITEM_TYPES_IN_ORDER) {
      if (type === "WINE") continue; // a NULL vintage is an answer (NV)
      assert.deepEqual(itemFacts(type, { ...core, country: null }, {}), []);
    }
  });

  test("blank strings are not facts", () => {
    assert.deepEqual(
      itemFacts("SPIRIT", { ...core, country: null }, { spiritStyle: "  " }),
      [],
    );
  });
});

describe("producerTitle (one brand title per type)", () => {
  test("every type has one word, singular for one brand, plural for more", () => {
    for (const type of ITEM_TYPES_IN_ORDER) {
      assert.equal(producerTitle(type, 1), PRODUCER_TITLE[type].one);
      assert.equal(producerTitle(type, 0), PRODUCER_TITLE[type].one);
      assert.equal(producerTitle(type, 3), PRODUCER_TITLE[type].many);
    }
    assert.equal(producerTitle("SPIRIT", 1), "Distillery");
    assert.equal(producerTitle("WINE", 2), "Wineries");
  });
});

const bottle = (over: Partial<YourBottle> = {}): YourBottle => ({
  id: "b",
  cellarId: "c",
  cellarName: "Home",
  openAt: null,
  emptyAt: null,
  percentageRemaining: 100,
  ...over,
});

describe("Your bottles", () => {
  test("bottleStateLine follows the BottleCard's rules", () => {
    assert.equal(bottleStateLine(bottle()), "Sealed");
    assert.equal(
      bottleStateLine(
        bottle({ openAt: "2026-01-01T00:00:00Z", percentageRemaining: 62.4 }),
      ),
      "Open · 62% left",
    );
    // Below full with no openAt still counts as open.
    assert.equal(
      bottleStateLine(bottle({ percentageRemaining: 80 })),
      "Open · 80% left",
    );
    assert.equal(
      bottleStateLine(
        bottle({
          openAt: "2026-01-01T00:00:00Z",
          emptyAt: "2026-02-01T00:00:00Z",
        }),
      ),
      "Finished",
    );
  });

  test("bottlesCountLabel counts bottles, and says nothing for none", () => {
    assert.equal(bottlesCountLabel(0), null);
    assert.equal(bottlesCountLabel(1), "1 bottle");
    assert.equal(bottlesCountLabel(3), "3 bottles");
  });

  test("defaultLogBottle: the selected one, else your one open bottle, else none", () => {
    const open = bottle({ id: "open", openAt: "2026-01-01T00:00:00Z" });
    const sealed = bottle({ id: "sealed" });
    const done = bottle({ id: "done", emptyAt: "2026-02-01T00:00:00Z" });
    assert.equal(defaultLogBottle([open, sealed], "sealed")?.id, "sealed");
    // A finished bottle is not poured from.
    assert.equal(defaultLogBottle([done, open], "done"), null);
    assert.equal(defaultLogBottle([open, sealed], null)?.id, "open");
    // Two open bottles: a question, not a guess.
    assert.equal(
      defaultLogBottle(
        [open, bottle({ id: "o2", openAt: "2026-01-02T00:00:00Z" })],
        null,
      ),
      null,
    );
    assert.equal(defaultLogBottle([sealed], null), null);
    assert.equal(defaultLogBottle([], null), null);
  });
});

describe("cookingRecipes", () => {
  test("keeps food recipes; cocktails are X14's section", () => {
    const row = (id: string, type: string) => ({
      id,
      recipe: { id, name: id, type },
    });
    assert.deepEqual(
      cookingRecipes([row("a", "cocktail"), row("b", "food")]).map((r) => r.id),
      ["b"],
    );
  });
});

describe("sentence (H5-47: About's values in sentence case)", () => {
  test("lowers each later capitalised word, keeps acronyms and the first letter", () => {
    assert.equal(sentence("Loose Leaf"), "Loose leaf");
    assert.equal(sentence("Medium Dark Roast"), "Medium dark roast");
    assert.equal(sentence("VSOP"), "VSOP");
    assert.equal(sentence(undefined), undefined);
  });
});

describe("checkFields / confirmCheckVariables (RA-11's check card)", () => {
  test("each guess with a value, labelled as About labels it, in the server's order", () => {
    assert.deepEqual(
      checkFields(
        [
          "beerStyle",
          "alcohol_content_percentage",
          "country",
          "brandName",
          "vintage",
        ],
        { name: "X", country: "BELGIUM" },
        { beerStyle: "GEUZE", alcoholContentPercentage: 6, vintage: null },
        "A maker",
      ),
      [
        { key: "beerStyle", label: "Style", value: "Geuze" },
        { key: "alcohol_content_percentage", label: "Strength", value: "6%" },
        { key: "country", label: "Country", value: "Belgium" },
        { key: "brandName", label: "Maker", value: "A maker" },
      ],
    );
  });

  test("an unnamed key reads as words", () => {
    assert.deepEqual(
      checkFields(["polishGrade"], { name: "X" }, { polishGrade: 50 }, null),
      [{ key: "polishGrade", label: "Polish grade", value: "50" }],
    );
  });

  test("Looks right confirms that one guess and changes no value", () => {
    assert.deepEqual(
      confirmCheckVariables(
        { itemId: "i1", type: "BEER", unconfirmed: ["beerStyle", "country"] },
        "beerStyle",
      ),
      { itemId: "i1", type: "BEER", confirmedFields: ["beerStyle"], input: {} },
    );
  });

  test("a field the label read never guessed is never confirmed (no write)", () => {
    assert.equal(
      confirmCheckVariables(
        { itemId: "i1", type: "BEER", unconfirmed: ["beerStyle"] },
        "name",
      ),
      null,
    );
  });
});

describe("shelfPager (RSH-10, MC-pager)", () => {
  const tile = (key: string, itemId: string, name: string) => ({
    key,
    itemId,
    type: "WINE" as const,
    name,
    href: `/cellars/c1/wines/${key}`,
    photoUrl: null,
    photoPlaceholder: null,
  });
  const sections = [
    { bottles: [tile("b1", "i1", "Alpha"), tile("b2", "i2", "Beta")] },
    { bottles: [tile("b3", "i3", "Gamma")] },
  ];
  const link = (href: string) => `${href}?from=c1&sort=a-z`;

  test("finds the tile by its bottle, counts tiles across sections, links both ways", () => {
    const pager = shelfPager(
      sections,
      { itemId: "i2", bottleId: "b2" },
      link,
      "A–Z",
    );
    assert.deepEqual(pager, {
      line: "2 of 3 bottles · A–Z",
      previous: {
        name: "Alpha",
        href: "/cellars/c1/wines/b1?from=c1&sort=a-z",
        type: "WINE",
        photoUrl: null,
        photoPlaceholder: null,
      },
      next: {
        name: "Gamma",
        href: "/cellars/c1/wines/b3?from=c1&sort=a-z",
        type: "WINE",
        photoUrl: null,
        photoPlaceholder: null,
      },
    });
  });

  test("on the item's URL it finds the tile by the item; the ends have one side", () => {
    const first = shelfPager(
      sections,
      { itemId: "i1", bottleId: null },
      link,
      "A–Z",
    );
    assert.equal(first?.line, "1 of 3 bottles · A–Z");
    assert.equal(first?.previous, null);
    assert.equal(first?.next?.name, "Beta");
    const last = shelfPager(
      sections,
      { itemId: "i3", bottleId: null },
      link,
      "A–Z",
    );
    assert.equal(last?.next, null);
  });

  test("a tile drawn twice (shelves) counts once", () => {
    const twice = [...sections, { bottles: [tile("b1", "i1", "Alpha")] }];
    assert.equal(
      shelfPager(twice, { itemId: "i3", bottleId: "b3" }, link, "Shelves")
        ?.line,
      "3 of 3 bottles · Shelves",
    );
  });

  test("F-161: the shelf's count noun, bags for an all-tea shelf, never items", () => {
    const teas = [
      { bottles: [{ ...tile("t1", "i1", "Sencha"), type: "TEA" as const }] },
      { bottles: [{ ...tile("t2", "i2", "Oolong"), type: "TEA" as const }] },
    ];
    assert.equal(
      shelfPager(teas, { itemId: "i2", bottleId: null }, link, "A–Z")?.line,
      "2 of 2 bags · A–Z",
    );
    assert.equal(
      shelfPager(
        [sections[1] ?? { bottles: [] }],
        { itemId: "i3", bottleId: null },
        link,
        "A–Z",
      )?.line,
      "1 of 1 bottle · A–Z",
    );
  });

  test("F-196: counts bottles as the shelf does, a ×2 tile is two", () => {
    const shelf = [
      {
        bottles: [
          tile("b1", "i1", "Alpha"),
          { ...tile("b2", "i2", "Beta"), count: 2 },
        ],
      },
      { bottles: [tile("b3", "i3", "Gamma")] },
    ];
    // The shelf says "4 bottles"; Gamma follows Beta's two.
    assert.equal(
      shelfPager(shelf, { itemId: "i3", bottleId: "b3" }, link, "A–Z")?.line,
      "4 of 4 bottles · A–Z",
    );
    assert.equal(
      shelfPager(shelf, { itemId: "i2", bottleId: "b2" }, link, "A–Z")?.line,
      "2 of 4 bottles · A–Z",
    );
  });

  test("not on that shelf (moved, stale link): no pager", () => {
    assert.equal(
      shelfPager(sections, { itemId: "zz", bottleId: "zz" }, link, "A–Z"),
      null,
    );
  });
});

describe("shelfOrigin (MC-pager's ?from=&sort=)", () => {
  test("one value each, else null", () => {
    assert.deepEqual(shelfOrigin({ from: "c1", sort: "maker" }), {
      from: "c1",
      sort: "maker",
      fromListId: null,
      startPhoto: false,
    });
    assert.deepEqual(shelfOrigin({ from: ["a", "b"], sort: "", list: "" }), {
      from: null,
      sort: null,
      fromListId: null,
      startPhoto: false,
    });
    assert.deepEqual(shelfOrigin({}), {
      from: null,
      sort: null,
      fromListId: null,
      startPhoto: false,
    });
  });

  test("FR-16 / H5-153: ?list= is the list the page was opened from", () => {
    assert.equal(shelfOrigin({ list: "l1" }).fromListId, "l1");
  });

  test("H5-164: ?photo=1 asks for the camera, nothing else does", () => {
    assert.equal(shelfOrigin({ photo: "1" }).startPhoto, true);
    assert.equal(shelfOrigin({ photo: "0" }).startPhoto, false);
    assert.equal(shelfOrigin({ photo: ["1", "1"] }).startPhoto, false);
  });
});

describe("countedBlock (R-399): more bottles than the page reads", () => {
  const sealed = (n: number, over: { openAt?: string } = {}) => ({
    id: `b-${n}`,
    cellarId: "mine",
    cellarName: "My Cellar",
    openAt: over.openAt ?? null,
    emptyAt: null,
    percentageRemaining: over.openAt === undefined ? 100 : 60,
    createdAt: "2026-12-20T10:00:00Z",
  });
  const fifty = Array.from({ length: 50 }, (_, n) => sealed(n));
  const beer = blockNoun("BEER");
  const names = new Map([["shed", "Shed"]]);
  const said = (block: ReturnType<typeof bottleBlock>) => [
    block.status,
    ...block.rows.map(({ title }) => title),
    ...block.cellars.map(({ name, count }) => `${name} ${count}`.trim()),
  ];

  test("says the 56 there are, and that the row goes on", () => {
    const block = countedBlock(
      bottleBlock("BEER", fifty),
      [{ cellarId: "mine", sealed: 56, open: 0 }],
      beer,
      names,
    );
    assert.deepEqual(said(block), [
      "56 sealed",
      "50+ beers",
      "My Cellar 56 beers",
    ]);
  });

  test("before the count is in, no number of them all", () => {
    const block = countedBlock(bottleBlock("BEER", fifty), null, beer, names);
    assert.deepEqual(said(block), ["Sealed", "50+ beers", "My Cellar"]);
  });

  test("those not read are finished ones: the rows are whole", () => {
    const block = countedBlock(
      bottleBlock("BEER", fifty),
      [{ cellarId: "mine", sealed: 50, open: 0 }],
      beer,
      names,
    );
    assert.deepEqual(said(block), [
      "50 sealed",
      "50 beers",
      "My Cellar 50 beers",
    ]);
  });

  test("an open one leads by its level, and a cellar with none read is there", () => {
    const block = countedBlock(
      bottleBlock("WINE", [sealed(99, { openAt: "2026-12-01" }), ...fifty]),
      [
        { cellarId: "shed", sealed: 3, open: 0 },
        { cellarId: "mine", sealed: 50, open: 1 },
      ],
      blockNoun("WINE"),
      names,
    );
    assert.equal(block.status, "60% left");
    assert.deepEqual(
      block.cellars.map(({ name, count }) => `${name} ${count}`),
      ["My Cellar 51 bottles", "Shed 3 bottles"],
    );
  });
});
