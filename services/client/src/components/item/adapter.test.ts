import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ITEM_FORM_RULES } from "@/components/item-api/itemFormRules";
import {
  addableCellars,
  brandFromNode,
  cellarBottleForId,
  cellarFromNode,
  cellarItemRedirect,
  checkInFromNode,
  groupCheckInsByDay,
  heldBackNote,
  isCellarOwner,
  itemCharacteristics,
  itemMetaPhrases,
  itemPlateStyle,
  itemShareUrl,
  itemSubtitlePhrases,
  myReviewFromRow,
  recipeIngredientFromNode,
  restoreBottleVariables,
  reviewFromRow,
  teaTextCards,
  tierListEntryFromNode,
  yourBottleFromNode,
  yourBottlesFromFragment,
} from "./adapter";
import { dateFromYear, formLayout, yearFromDate } from "./itemFormLayout";
import { tasteScore } from "./TasteHeader";

const core = { name: "X", description: null, country: "FRANCE" };

describe("itemSubtitlePhrases (the old subTitlePhrases, per type)", () => {
  test("wine: vintage, variety, country, region, ABV", () => {
    assert.deepEqual(
      itemSubtitlePhrases("WINE", core, {
        vintage: "2019-06-01",
        variety: "PINOT_GRIGIO_PINOT_GRIS",
        region: "Alsace",
        alcoholContentPercentage: 12.5,
      }),
      ["2019", "Pinot Grigio", "France", "Alsace", "12.5%"],
    );
  });

  test("beer reads the aliased style; missing values stay undefined", () => {
    assert.deepEqual(
      itemSubtitlePhrases(
        "BEER",
        { ...core, country: null },
        {
          beerStyle: "IPA",
        },
      ),
      [undefined, undefined, "Ipa", undefined],
    );
  });

  test("spirit: vintage, type, free-text style, country, ABV", () => {
    assert.deepEqual(
      itemSubtitlePhrases("SPIRIT", core, {
        spiritType: "BRANDY_COGNAC",
        spiritStyle: "VSOP",
        alcoholContentPercentage: 40,
      }),
      [undefined, "Brandy & Cognac", "VSOP", "France", "40%"],
    );
  });

  test("coffee, sake and tea", () => {
    assert.deepEqual(
      itemSubtitlePhrases("COFFEE", core, {
        roastLevel: "MEDIUM_DARK",
        species: "ARABICA",
      }),
      ["Medium Dark", "France", "Arabica", undefined],
    );
    assert.deepEqual(
      itemSubtitlePhrases("SAKE", core, {
        category: "JUNMAI_GINJO",
        sakeType: "DRY",
        region: "Niigata",
      }),
      ["Junmai Ginjo", "Dry", "France", "Niigata"],
    );
    assert.deepEqual(
      itemSubtitlePhrases("TEA", core, {
        category: "OOLONG",
        form: "loose_leaf",
      }),
      ["Oolong", "Loose Leaf", "France", undefined],
    );
  });
});

describe("itemCharacteristics (sake/tea chips, old order and labels)", () => {
  test("sake: units added, empties dropped, zero kept", () => {
    assert.deepEqual(
      itemCharacteristics("SAKE", {
        category: "JUNMAI",
        polishGrade: 60,
        sakeMeterValue: 0,
        yeastStrain: "",
        servingTemperature: "hiya",
        vintageYear: 2021,
      }),
      [
        { label: "Category", value: "Junmai" },
        { label: "Polish Grade", value: "60%" },
        { label: "SMV", value: 0 },
        { label: "Serving Temp", value: "Hiya" },
        { label: "Vintage", value: 2021 },
      ],
    );
  });

  test("tea: booleans show Yes only when true (G13)", () => {
    const chips = itemCharacteristics("TEA", {
      category: "GREEN",
      harvestYear: 2024,
      steepingTemperature: "80°C",
      isOrganic: true,
      isFairTrade: false,
    });
    assert.deepEqual(chips, [
      { label: "Category", value: "Green" },
      { label: "Harvest Year", value: 2024 },
      { label: "Steep Temp", value: "80°C" },
      { label: "Organic", value: "Yes" },
    ]);
  });

  test("other types have none", () => {
    assert.deepEqual(itemCharacteristics("WINE", { region: "x" }), []);
  });

  test("tea text cards", () => {
    assert.deepEqual(
      teaTextCards("TEA", { flavorProfile: "Grassy", ingredients: "" }),
      { flavorProfile: "Grassy", ingredients: null },
    );
    assert.deepEqual(teaTextCards("SAKE", { flavorProfile: "x" }), {
      flavorProfile: null,
      ingredients: null,
    });
  });
});

describe("rows", () => {
  test("a review: author from user (G4), text through the Lexical reader", () => {
    const review = reviewFromRow({
      id: "r1",
      score: 4.5,
      text: { body: "Lovely" },
      createdAt: "2026-01-02T03:04:05.000Z",
      userId: "u1",
      user: { id: "u1", displayName: "Ann", avatarUrl: null },
    });
    assert.equal(review.score, 4.5);
    assert.deepEqual(review.user, { displayName: "Ann", avatarUrl: "" });
    assert.match(review.text ?? "", /"text":"Lovely"/);
  });

  test("a review with no visible author and no text", () => {
    const review = reviewFromRow({
      id: "r2",
      score: 1,
      text: null,
      createdAt: "2026-01-02T03:04:05.000Z",
      userId: "u9",
      user: null,
    });
    assert.equal(review.user.displayName, "Unknown user");
    assert.equal(review.text, null);
  });

  test("F-151: myReview carries when you rated it, for the line under Your rating", () => {
    assert.equal(
      myReviewFromRow({
        id: "r",
        score: 4,
        text: null,
        updatedAt: "2026-11-03T18:00:00.000Z",
      })?.ratedAt,
      "2026-11-03T18:00:00.000Z",
    );
    assert.equal(
      myReviewFromRow({ id: "r", score: 4, text: null })?.ratedAt,
      null,
    );
  });

  test("F-151: the taste header's scores are one decimal, always", () => {
    assert.equal(tasteScore(4), "4.0");
    assert.equal(tasteScore(4.25), "4.3");
    assert.equal(tasteScore(3.96), "4.0");
    assert.equal(tasteScore(5.4), "5.0");
  });

  test("myReview: null stays null", () => {
    assert.equal(myReviewFromRow(null), null);
    assert.equal(myReviewFromRow({ id: "r", score: 3, text: "hi" })?.score, 3);
  });

  test("a cellar: creator and co-owners as the old users", () => {
    assert.deepEqual(
      cellarFromNode({
        id: "c1",
        name: "Home",
        createdById: "u1",
        createdBy: { id: "u1", displayName: "Ann", avatarUrl: "a.png" },
        coOwners: { edges: [{ node: { id: "u2", displayName: "Bo" } }] },
      }),
      {
        id: "c1",
        name: "Home",
        createdBy: { id: "u1", displayName: "Ann", avatarUrl: "a.png" },
        co_owners: [{ id: "u2", displayName: "Bo", avatarUrl: "" }],
      },
    );
  });

  test("a tier-list entry whose list went invisible", () => {
    assert.deepEqual(
      tierListEntryFromNode({ id: "t", band: 5, tierList: null }),
      {
        id: "t",
        band: 5,
        tier_list: null,
      },
    );
  });

  test("a recipe line and a brand, snake-cased for the old props", () => {
    assert.deepEqual(
      recipeIngredientFromNode({
        id: "ri",
        quantity: 1.5,
        unit: "oz",
        isOptional: false,
        recipe: {
          id: "rc",
          name: "Sour",
          type: "cocktail",
          difficultyLevel: 2,
        },
      }),
      {
        id: "ri",
        quantity: 1.5,
        unit: "oz",
        is_optional: false,
        recipe: {
          id: "rc",
          name: "Sour",
          type: "cocktail",
          image_url: null,
          difficulty_level: 2,
        },
      },
    );
    assert.deepEqual(
      brandFromNode({
        id: "ib",
        isPrimary: true,
        brand: { id: "b", name: "Vietti", brandType: "winery", logoUrl: null },
      }),
      {
        id: "ib",
        is_primary: true,
        brand: {
          id: "b",
          name: "Vietti",
          logo_url: null,
          brand_type: "winery",
        },
      },
    );
    // X23: unset or "other" falls back to the first item's producer, and
    // then to nothing — the row never says "Other".
    assert.equal(
      brandFromNode({
        id: "ib",
        isPrimary: false,
        brand: {
          id: "b",
          name: "Dassai",
          brandType: null,
          firstItemType: "SAKE",
        },
      }).brand.brand_type,
      "kura",
    );
    assert.equal(
      brandFromNode({
        id: "ib",
        isPrimary: false,
        brand: {
          id: "b",
          name: "Acme",
          brandType: "other",
          firstItemType: null,
        },
      }).brand.brand_type,
      null,
    );
  });

  test("check-ins group by UTC day, newest-first order kept", () => {
    const rows = [
      checkInFromNode({
        id: "a",
        createdAt: "2026-03-02T23:00:00Z",
        userId: "u1",
      }),
      checkInFromNode({
        id: "b",
        createdAt: "2026-03-02T01:00:00Z",
        userId: "u2",
      }),
      checkInFromNode({
        id: "c",
        createdAt: "2026-03-01T12:00:00Z",
        userId: "u1",
      }),
    ];
    assert.deepEqual(
      groupCheckInsByDay(rows).map(([day, group]) => [
        day,
        group.map((x) => x.id),
      ]),
      [
        ["2026-03-02", ["a", "b"]],
        ["2026-03-01", ["c"]],
      ],
    );
  });
});

describe("permissions", () => {
  const cellars = [
    { id: "own", name: "Own", createdById: "me", coOwnerIds: [] },
    { id: "co", name: "Co", createdById: "x", coOwnerIds: ["me"] },
    { id: "friend", name: "Friend's", createdById: "x", coOwnerIds: [] },
  ];

  test("Add to Cellar offers own and co-owned cellars only", () => {
    assert.deepEqual(
      addableCellars(cellars, "me").map((c) => c.id),
      ["own", "co"],
    );
    assert.deepEqual(addableCellars(cellars, null), []);
  });

  test("marks the home cellar: the oldest you made that holds anything (FR-27)", () => {
    const made = (id: string, createdAt: string, itemCount: number) => ({
      id,
      name: id,
      createdById: "me",
      coOwnerIds: [],
      createdAt,
      itemCount,
    });
    const home = addableCellars(
      [
        made("basement", "2026-05-01T00:00:00Z", 13),
        made("starter", "2025-01-01T00:00:00Z", 0),
        made("home", "2025-02-01T00:00:00Z", 27),
        {
          ...made("co", "2024-01-01T00:00:00Z", 5),
          createdById: "x",
          coOwnerIds: ["me"],
        },
      ],
      "me",
    ).filter((cellar) => cellar.home === true);
    assert.deepEqual(
      home.map((cellar) => cellar.id),
      ["home"],
    );
  });

  test("isCellarOwner: creator or co-owner", () => {
    assert.equal(isCellarOwner(cellars[1] ?? cellars[0], "me"), true);
    assert.equal(isCellarOwner(cellars[2] ?? cellars[0], "me"), false);
  });
});

describe("cellarBottleForId (F-208)", () => {
  const cellar = {
    createdById: "owner",
    coOwnerIds: ["co"],
    bottleFor: null,
    firstLiveBottleFor: { id: "b-open" },
  };
  test("the one bottle wins for anyone", () => {
    assert.equal(
      cellarBottleForId({ ...cellar, bottleFor: { id: "only" } }, "owner"),
      "only",
    );
  });
  test("a visitor opens the first live bottle when there are several", () => {
    assert.equal(cellarBottleForId(cellar, "friend"), "b-open");
    assert.equal(cellarBottleForId(cellar, null), "b-open");
  });
  test("the owners still go to the item page", () => {
    assert.equal(cellarBottleForId(cellar, "owner"), null);
    assert.equal(cellarBottleForId(cellar, "co"), null);
  });
  test("none live: the item page", () => {
    assert.equal(
      cellarBottleForId({ ...cellar, firstLiveBottleFor: null }, "friend"),
      null,
    );
  });
});

describe("yourBottleFromNode", () => {
  test("keeps the level before it was finished, the place and the dates (ITEM-12)", () => {
    const row = yourBottleFromNode(
      {
        id: "b",
        cellarId: "c",
        percentageRemaining: 0,
        levelBeforeEmpty: 40,
        location: "Rack A",
        acquiredOn: "2020-05-01",
      },
      "Home",
    );
    assert.equal(row.levelBeforeEmpty, 40);
    assert.equal(row.location, "Rack A");
    assert.equal(row.acquiredOn, "2020-05-01");
    assert.equal(row.cellarName, "Home");
  });
});

describe("cellarItemRedirect (decision 1)", () => {
  const base = { cellarId: "c", type: "WINE" as const, id: "x" };

  test("a bottle of this type renders", () => {
    assert.equal(
      cellarItemRedirect({
        ...base,
        bottle: { id: "x", itemType: "WINE" },
        bottleForId: null,
      }),
      null,
    );
  });

  test("a bottle of another type goes to its own segment", () => {
    assert.equal(
      cellarItemRedirect({
        ...base,
        bottle: { id: "x", itemType: "TEA" },
        bottleForId: null,
      }),
      "/cellars/c/teas/x",
    );
  });

  test("an item id with one bottle here goes to the bottle", () => {
    assert.equal(
      cellarItemRedirect({ ...base, bottle: null, bottleForId: "b1" }),
      "/cellars/c/wines/b1",
    );
  });

  test("a bottle you moved goes to the cellar it is in now (ITEM-5)", () => {
    assert.equal(
      cellarItemRedirect({
        ...base,
        bottle: null,
        bottleForId: null,
        movedTo: { cellarId: "d", id: "x", itemType: "WINE" },
      }),
      "/cellars/d/wines/x",
    );
  });

  test("anything else goes to the item page", () => {
    assert.equal(
      cellarItemRedirect({ ...base, bottle: null, bottleForId: null }),
      "/wines/x",
    );
  });

  test("the share URL is absolute, with its scheme", () => {
    assert.equal(
      itemShareUrl("https://cellar.test/", "SAKE", "s1"),
      "https://cellar.test/sakes/s1",
    );
  });
});

describe("itemFormLayout (the old forms' order and labels)", () => {
  const labels = (type: Parameters<typeof formLayout>[0]) =>
    formLayout(type).map((entry) => entry.label);

  test("wine", () => {
    assert.deepEqual(labels("WINE"), [
      "Name",
      "Vintage",
      "Description",
      "Style",
      "Variety",
      "Country",
      "Region",
      "Alcohol content",
      "Vineyard designation",
      "Special designation",
    ]);
  });

  test("tea ends with its two checkboxes", () => {
    const layout = formLayout("TEA");
    assert.deepEqual(
      layout
        .slice(-2)
        .map((entry) =>
          entry.kind === "attribute" ? entry.field.kind : entry.kind,
        ),
      ["boolean", "boolean"],
    );
  });

  test("every type's layout covers every attribute ITEM_FORM_RULES has", () => {
    for (const type of [
      "WINE",
      "BEER",
      "SPIRIT",
      "COFFEE",
      "SAKE",
      "TEA",
    ] as const) {
      const keys = formLayout(type).flatMap((entry) =>
        entry.kind === "attribute" ? [entry.field.key] : [],
      );
      assert.equal(new Set(keys).size, keys.length, `${type} repeats a field`);
      assert.deepEqual(
        [...keys].sort(),
        ITEM_FORM_RULES[type].attributes.map((field) => field.key).sort(),
        `${type}'s form drops or invents a field`,
      );
    }
  });

  test("a vintage year round-trips without losing the stored day", () => {
    assert.equal(yearFromDate("2019-06-01"), "2019");
    assert.equal(dateFromYear("2019", "2019-06-01"), "2019-06-01");
    assert.equal(dateFromYear("2020", "2019-06-01"), "2020-01-01");
    assert.equal(dateFromYear("", "2019-06-01"), "");
  });
});

describe("heldBackNote (lists the API stops at 100 rows)", () => {
  test("names what was held back, newest-first lists as 'newest'", () => {
    assert.equal(
      heldBackNote(100, 130, "check-ins", "newest"),
      "Showing the newest 100 of 130 check-ins.",
    );
    assert.equal(
      heldBackNote(100, 101, "cellars"),
      "Showing the first 100 of 101 cellars.",
    );
  });

  test("nothing when the list is whole or the count is unknown", () => {
    assert.equal(heldBackNote(3, 3, "lists"), null);
    assert.equal(heldBackNote(3, null, "lists"), null);
    assert.equal(heldBackNote(3, undefined, "lists"), null);
  });
});

describe("formLayout create mode (the old create forms' stars)", () => {
  const starred = (type: "SAKE" | "TEA" | "WINE", mode: "create" | "edit") =>
    formLayout(type, mode).flatMap((entry) =>
      entry.kind === "attribute" && entry.required ? [entry.field.key] : [],
    );

  test("sake vintage + category and tea category are required on create", () => {
    assert.deepEqual(starred("SAKE", "create"), ["vintageYear", "category"]);
    assert.deepEqual(starred("TEA", "create"), ["category"]);
  });

  test("edit keeps the database's rule; other types are unchanged", () => {
    assert.deepEqual(starred("SAKE", "edit"), []);
    assert.deepEqual(starred("TEA", "edit"), []);
    assert.deepEqual(starred("WINE", "create"), starred("WINE", "edit"));
  });
});

describe("itemPlateStyle (H-2)", () => {
  test("reads the page's own attribute aliases into the vessel's fields", () => {
    assert.deepEqual(
      itemPlateStyle("WINE", {
        __typename: "Wine",
        wineStyle: "SPARKLING",
        variety: "CHARDONNAY",
      }),
      { style: "SPARKLING", variety: "CHARDONNAY" },
    );
    assert.deepEqual(
      itemPlateStyle("SPIRIT", {
        __typename: "Spirit",
        spiritType: "TEQUILA",
        spiritStyle: "Blanco",
      }),
      { style: "TEQUILA" },
    );
    assert.deepEqual(
      itemPlateStyle("TEA", {
        __typename: "Tea",
        category: "GREEN",
        form: "matcha_powder",
      }),
      { style: "GREEN", form: "matcha_powder" },
    );
    assert.deepEqual(itemPlateStyle("BEER", { beerStyle: "STOUT" }), {
      style: "STOUT",
    });
    assert.equal(itemPlateStyle("SAKE", { category: "JUNMAI" }), null);
  });

  test("an unselected or non-string field is null, not a match", () => {
    assert.deepEqual(itemPlateStyle("WINE", { variety: 3 }), {
      style: null,
      variety: null,
    });
  });
});

describe("F-145: Undo of Delete bottle puts the same bottle back (restoreCellarItem)", () => {
  const row = {
    __typename: "CellarItem",
    id: "b-1",
    cellarId: "c-1",
    createdAt: "2026-10-01T09:00:00.000Z",
    updatedAt: "2026-11-01T09:00:00.000Z",
    acquiredOn: "2026-09-30",
    displayImageId: "img-1",
    drinkFrom: null,
    drinkUntil: "2030-01-01",
    emptyAt: null,
    location: "Rack B",
    openAt: "2026-10-05T20:00:00.000Z",
    packagedOn: null,
    percentageRemaining: 70,
    priceAmount: 24.5,
    priceCurrency: "USD",
    sourceMenuItemId: null,
    sourcePlaceId: "p-1",
    sourceType: "manual" as const,
    item: { __typename: "Tea", id: "t-1", type: "TEA" as const },
  };
  test("under its own id and createdAt, with every field it had", () => {
    assert.deepEqual(restoreBottleVariables(row), {
      cellarId: "c-1",
      cellarItemId: "b-1",
      createdAt: "2026-10-01T09:00:00.000Z",
      input: {
        item: { id: "t-1", type: "TEA" },
        acquiredOn: "2026-09-30",
        displayImageId: "img-1",
        drinkFrom: null,
        drinkUntil: "2030-01-01",
        emptyAt: null,
        location: "Rack B",
        openAt: "2026-10-05T20:00:00.000Z",
        packagedOn: null,
        percentageRemaining: 70,
        priceAmount: 24.5,
        priceCurrency: "USD",
        sourceMenuItemId: null,
        sourcePlaceId: "p-1",
        sourceType: "manual",
      },
    });
  });
  test("no read of the bottle is no restore: never a bottle rebuilt from guesses", () => {
    assert.equal(restoreBottleVariables(null), null);
    assert.equal(restoreBottleVariables(undefined), null);
  });
});

describe("Your bottles keep the level a finish kept (F-150, H-125)", () => {
  const bottle = (id: string, levelBeforeEmpty: number | null) => ({
    node: {
      __typename: "CellarItem",
      id,
      cellarId: "c-1",
      openAt: "2026-10-05T20:00:00.000Z",
      emptyAt: "2026-11-01T20:00:00.000Z",
      percentageRemaining: 0,
      levelBeforeEmpty,
      createdAt: "2026-10-01T09:00:00.000Z",
      cellar: { __typename: "Cellar", id: "c-1", name: "Home" },
    },
  });
  test("levelBeforeEmpty comes through, and none kept is null", () => {
    const { bottles } = yourBottlesFromFragment({
      __typename: "Tea",
      myBottles: {
        totalCount: 2,
        edges: [bottle("b-1", 40), bottle("b-2", null)],
      },
    } as unknown as Parameters<typeof yourBottlesFromFragment>[0]);
    assert.deepEqual(
      bottles.map((row) => [row.id, row.levelBeforeEmpty]),
      [
        ["b-1", 40],
        ["b-2", null],
      ],
    );
  });
});

describe("itemMetaPhrases (CEL-69, ITM-65: one meta line, year · style · strength)", () => {
  test("wine: year, variety, strength — no country or region", () => {
    assert.deepEqual(
      itemMetaPhrases("WINE", {
        vintage: "2019-01-01",
        variety: "ZINFANDEL",
        region: "Sonoma",
        alcoholContentPercentage: 14.5,
      }),
      ["2019", "Zinfandel", "14.5%"],
    );
  });

  test("a wine with no vintage reads NV (D21)", () => {
    assert.deepEqual(itemMetaPhrases("WINE", { vintage: null }), ["NV"]);
  });

  test("tea: year and '<category> tea' in sentence case", () => {
    assert.deepEqual(
      itemMetaPhrases("TEA", {
        vintage: "2026",
        category: "GREEN",
        form: "LOOSE_LEAF",
      }),
      ["2026", "Green tea"],
    );
  });

  test("tea keeps its harvest year (F-107, FI2-28)", () => {
    // The fragment reads a tea's year as `harvestYear`, a number.
    assert.deepEqual(
      itemMetaPhrases("TEA", { harvestYear: 2026, category: "GREEN" }),
      ["2026", "Green tea"],
    );
  });

  test("beer: style and strength", () => {
    assert.deepEqual(
      itemMetaPhrases("BEER", {
        beerStyle: "GEUZE",
        alcoholContentPercentage: 6,
      }),
      ["Geuze", "6%"],
    );
  });
});
