/**
 * X12 — universal search's model: which sections a search shows, in what
 * order, the rows each one holds, and where "See all" goes.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  allResultsHref,
  bottleRows,
  boundsAround,
  brandRows,
  buildSections,
  canShowMore,
  cellarRows,
  distanceLabel,
  hasMore,
  itemRows,
  listRows,
  mapSearchHref,
  matchNames,
  metresBetween,
  PLACE_NAME_MATCH,
  peopleRows,
  placeRank,
  placeRows,
  readLimit,
  recipeRows,
  SEARCH_SECTIONS,
  SECTION_LABELS,
  SECTION_PREVIEW_SIZE,
  searchUnanswered,
  sectionAnswered,
  sectionFromParam,
  sectionsToRead,
  seeAllHref,
  semanticSearchFrom,
  showFromParam,
  showMoreHref,
  totalLabel,
} from "./universal-search";

const item = (over: Record<string, unknown> = {}) =>
  ({
    __typename: "Wine",
    id: "w1",
    type: "WINE",
    name: "Barolo",
    country: null,
    isFavorite: false,
    favoriteCount: 0,
    myReview: null,
    score: { average: 4.5, count: 2 },
    images: { edges: [] },
    brands: { edges: [] },
    vintage: "2016-01-01",
    variety: "Nebbiolo",
    ...over,
  }) as never;

const items = (...nodes: unknown[]) =>
  ({
    itemSearch: {
      __typename: "ItemSearchConnection",
      edges: nodes.map((node, i) => ({
        node: { __typename: "ItemSearchResult", id: `h${i}`, item: node },
      })),
    },
  }) as never;

type RankEntry = {
  band: number;
  position: number;
  tierList: {
    id: string;
    createdById: string;
    listType: string;
    itemCount: number;
    bandCounts: number[];
    contentUpdatedAt: string;
  };
};

const places = (
  ...nodes: {
    name: string;
    textRank?: number;
    id?: string;
    trigram?: number;
    entries?: RankEntry[];
    mine?: { isFavorite?: boolean; isVisited?: boolean; wantToVisit?: boolean };
    closed?: boolean | null;
  }[]
) =>
  ({
    me: { __typename: "Viewer", id: "me" },
    placeSearch: {
      __typename: "PlaceSearchConnection",
      edges: nodes.map((n, i) => ({
        node: {
          id: n.id ?? `p${i}`,
          name: n.name,
          primaryCategory: "wine_bar",
          locality: "Columbus",
          region: "OH",
          rating: null,
          textRank: n.textRank ?? 0,
          trigramSimilarity: n.trigram ?? 0,
          reviewStatus: "APPROVED",
          closedPermanently: n.closed ?? null,
          place: {
            id: n.id ?? `p${i}`,
            myInteraction: n.mine ?? null,
            tierListEntries: {
              edges: (n.entries ?? []).map((node) => ({ node })),
            },
          },
        },
      })),
    },
  }) as never;

describe("sections and their links", () => {
  test("RA-18 (7)'s kinds, in order (HOM-40, WALK-25)", () => {
    assert.deepEqual(SEARCH_SECTIONS, [
      "items",
      "places",
      "lists",
      "recipes",
      "people",
      "brands",
      "cellars",
    ]);
    assert.deepEqual(
      SEARCH_SECTIONS.map((section) => SECTION_LABELS[section]),
      ["Items", "Places", "Lists", "Recipes", "People", "Makers", "Cellars"],
    );
    assert.equal(SECTION_PREVIEW_SIZE, 3);
  });

  test("?in= opens a known kind and ignores anything else", () => {
    assert.equal(sectionFromParam("items"), "items");
    // The old Your bottles section's links, and the desktop scope, read as Items.
    assert.equal(sectionFromParam("bottles"), "items");
    assert.equal(sectionFromParam("lists"), "lists");
    assert.equal(sectionFromParam(["people", "items"]), "people");
    assert.equal(sectionFromParam("tabs"), null);
    assert.equal(sectionFromParam(undefined), null);
  });

  test("See all: always in place, its chip lit; places keep a way to the map", () => {
    assert.equal(
      seeAllHref("items", "red wine"),
      "/search?q=red%20wine&in=items",
    );
    assert.equal(
      seeAllHref("places", "Copper & Co"),
      "/search?q=Copper%20%26%20Co&in=places",
    );
    assert.equal(seeAllHref("brands", "krug"), "/search?q=krug&in=brands");
    assert.equal(mapSearchHref("Copper & Co"), "/map?search=Copper%20%26%20Co");
    assert.equal(allResultsHref("red wine"), "/search?q=red%20wine");
  });
});

describe("HOME-20: Show more", () => {
  test("?show= is a whole number from 1 to the last length", () => {
    for (const bad of ["0", "-1", "abc", "1.5", "", undefined])
      assert.equal(showFromParam(bad, "brands"), 1, String(bad));
    assert.equal(showFromParam("2", "brands"), 2);
    assert.equal(showFromParam("9999", "brands"), 5);
    assert.equal(showFromParam("9999", "items"), 3);
    assert.equal(showFromParam("9999", "people"), 1);
    assert.equal(showFromParam("9999", null), 1);
  });

  test("a read never asks for more than the API takes", () => {
    assert.equal(readLimit("bottles", 1), 50);
    assert.equal(readLimit("bottles", 3), 100);
    assert.equal(readLimit("items", 3), 50);
    assert.equal(readLimit("brands", 5), 100);
    assert.equal(readLimit("people", 2), 10);
  });

  test("offered only when it would load rows", () => {
    const data = (shown: number, totalCount: number) =>
      ({
        items: {
          itemSearch: {
            __typename: "ItemSearchConnection",
            edges: Array.from({ length: shown }, () => ({})),
            totalCount,
            totalIsLowerBound: false,
          },
        },
      }) as never;
    assert.equal(canShowMore("items", data(20, 155), 1), true);
    assert.equal(canShowMore("items", data(20, 20), 1), false);
    assert.equal(canShowMore("items", data(50, 155), 3), false, "at the cap");
    assert.equal(canShowMore("lists", {} as never, 1), false);
  });

  test("the link keeps the section and the words", () => {
    assert.equal(
      showMoreHref("items", "red wine", 2),
      "/search?q=red%20wine&in=items&show=2",
    );
  });
});

describe("rows", () => {
  test("an item: name and vintage, type and variety, its score, its page", () => {
    const [row] = itemRows(items(item())).rows;
    assert.deepEqual(row, {
      key: "WINE:w1",
      title: "Barolo 2016",
      description: "Nebbiolo",
      href: "/wines/w1",
      // F-42: the desktop pane opens the item's page body.
      look: { kind: "item", itemId: "w1", itemType: "WINE" },
      thumb: { kind: "item", itemType: "WINE" },
      myScore: null,
      score: 4.5,
    });
  });

  test("FRESH-6: your own rating is kept apart from everyone's average", () => {
    const [row] = itemRows(
      items(
        item({ myReview: { __typename: "ItemReview", id: "r", score: 3 } }),
      ),
    ).rows;
    assert.equal(row?.myScore, 3);
    assert.equal(row?.score, 4.5);
  });

  test("an item with a photo shows it", () => {
    const [row] = itemRows(
      items(
        item({
          images: {
            edges: [
              {
                node: {
                  __typename: "ItemImage",
                  id: "i",
                  fileId: "f",
                  placeholder: null,
                  file: { __typename: "File", id: "f", url: "https://x/y.jpg" },
                },
              },
            ],
          },
        }),
      ),
    ).rows;
    assert.deepEqual(row?.thumb, {
      kind: "image",
      url: "https://x/y.jpg",
      placeholder: null,
    });
  });

  test("a failed item search is no rows, not an error", () => {
    assert.deepEqual(
      itemRows({
        itemSearch: { __typename: "ConflictError", code: "CONFLICT" },
      } as never).rows,
      [],
    );
    assert.deepEqual(itemRows(undefined).rows, []);
  });

  test("a bottle: where it is and how many, opening the bottle in its cellar", () => {
    const { rows, total } = bottleRows({
      me: {
        __typename: "Viewer",
        id: "me",
        aiCapabilities: { semanticSearch: true },
        bottleSearch: {
          totalCount: 7,
          edges: [
            {
              node: {
                cellarItemId: "ci1",
                cellarId: "c1",
                cellarName: "Bar Cart",
                bottleCount: 2,
                item: item({
                  __typename: "Spirit",
                  type: "SPIRIT",
                  id: "s1",
                  name: "Lagavulin 16",
                  vintage: null,
                  variety: undefined,
                }),
              },
            },
            {
              node: {
                cellarItemId: "ci2",
                cellarId: "c2",
                cellarName: "Garage",
                bottleCount: 1,
                item: item({
                  __typename: "Spirit",
                  type: "SPIRIT",
                  id: "s1",
                  name: "Lagavulin 16",
                  vintage: null,
                  variety: undefined,
                }),
              },
            },
          ],
        },
      },
    } as never);
    assert.equal(total, 7);
    assert.deepEqual(
      rows.map((row) => [row.title, row.description, row.href]),
      [
        [
          "Lagavulin 16",
          "Bar Cart · 2 bottles · Spirit",
          "/cellars/c1/spirits/ci1",
        ],
        ["Lagavulin 16", "Garage · Spirit", "/cellars/c2/spirits/ci2"],
      ],
    );
  });

  test("places: with no position, only the ones whose name matched", () => {
    const data = places(
      { name: "Copper Lantern", trigram: 0.9 },
      { name: "Some Wine Bar" },
      { name: "Lantern Room", textRank: 0.1 },
      { name: "Near Miss", trigram: PLACE_NAME_MATCH - 0.01 },
    );
    assert.deepEqual(
      placeRows(data, { bounded: false }).rows.map((row) => row.title),
      ["Copper Lantern", "Lantern Room"],
    );
    assert.equal(placeRows(data, { bounded: true }).rows.length, 4);
    const [row] = placeRows(data, { bounded: true }).rows;
    // HOM-44: the kind in sentence case.
    assert.equal(row?.description, "Wine bar · Columbus");
    assert.equal(row?.href, "/places/p0");
  });

  test("R-53: a place that closed for good says so first", () => {
    const data = places(
      { name: "Shuttered", closed: true },
      { name: "Open", closed: false },
      { name: "Unknown" },
    );
    assert.deepEqual(
      placeRows(data, { bounded: true }).rows.map((row) => row.description),
      [
        "Permanently closed · Wine bar · Columbus",
        "Wine bar · Columbus",
        "Wine bar · Columbus",
      ],
    );
  });

  test("HOME-2: your own places by name join the near ones, wherever they are", () => {
    const near = places({ id: "n1", name: "Near Bar" });
    const anywhere = places(
      {
        id: "s1",
        name: "Copper Saved",
        textRank: 0.2,
        mine: { wantToVisit: true },
      },
      {
        id: "v1",
        name: "Copper Visited",
        trigram: 0.9,
        mine: { isVisited: true },
      },
      { id: "x1", name: "Copper Stranger", textRank: 0.2 },
      { id: "c1", name: "Same Category Only", mine: { isFavorite: true } },
      { id: "n1", name: "Near Bar", textRank: 0.2, mine: { isFavorite: true } },
    );
    const options = { bounded: true, anywhere };
    assert.deepEqual(
      placeRows(near, options).rows.map((row) => row.title),
      ["Copper Saved", "Copper Visited", "Near Bar"],
    );
    // Nothing near still finds them.
    assert.deepEqual(
      placeRows(places(), options).rows.map((row) => row.title),
      ["Copper Saved", "Copper Visited", "Near Bar"],
    );
  });

  test("a place under review says so", () => {
    const data = places({ name: "Mine", trigram: 1 }) as {
      placeSearch: { edges: { node: { reviewStatus: string } }[] };
    };
    const edge = data.placeSearch.edges[0];
    if (edge) edge.node.reviewStatus = "PENDING";
    const [row] = placeRows(data as never, { bounded: false }).rows;
    assert.equal(row?.description, "Wine bar · Columbus · Under review");
  });

  test("recipes: one row per group, the group's name and page, and what you can make", () => {
    const hit = (
      recipeId: string,
      group: { id: string; name: string } | null,
      makeability: { status: string; missing: string[] } | null = null,
    ) => ({
      node: {
        recipeId,
        name: `${recipeId} v1`,
        description: null,
        type: "cocktail",
        recipeGroupId: group?.id ?? null,
        distance: null,
        recipe: {
          id: recipeId,
          imageUrl: null,
          recipeGroup: group,
          makeability,
        },
      },
    });
    const rows = recipeRows({
      recipeSearch: {
        __typename: "RecipeSearchConnection",
        edges: [
          hit(
            "r1",
            { id: "g1", name: "Negroni" },
            { status: "MAKE_NOW", missing: [] },
          ),
          hit("r2", { id: "g1", name: "Negroni" }),
          hit("r3", null, { status: "ONE_AWAY", missing: ["Campari"] }),
        ],
      },
    } as never).rows;
    assert.deepEqual(
      rows.map((row) => [row.title, row.description, row.href]),
      [
        // Ruling 4: a group is one row, with how many of its versions matched.
        [
          "Negroni",
          "Cocktail · 2 versions · You can make this",
          "/recipes/groups/g1",
        ],
        ["r3 v1", "Cocktail · Missing Campari", "/recipes/r3"],
      ],
    );
    assert.deepEqual(rows[0]?.thumb, { kind: "icon", icon: "recipe" });
  });

  test("a recipe's free-form picture is an external thumb, not a next/image one", () => {
    const [row] = recipeRows({
      recipeSearch: {
        __typename: "RecipeSearchConnection",
        edges: [
          {
            node: {
              recipeId: "r1",
              name: "Paper Plane",
              description: null,
              type: "cocktail",
              recipeGroupId: null,
              distance: 0.3,
              recipe: {
                id: "r1",
                imageUrl: "https://example.com/plane.jpg",
                recipeGroup: null,
                makeability: null,
              },
            },
          },
        ],
      },
    } as never).rows;
    assert.deepEqual(row?.thumb, {
      kind: "external",
      url: "https://example.com/plane.jpg",
    });
    assert.equal(row?.description, "Cocktail");
  });

  test("people: a friend opens their profile; anyone else ends in their action", () => {
    const rows = peopleRows({
      userSearch: {
        __typename: "UserSearchConnection",
        edges: [
          {
            node: {
              userId: "u1",
              displayName: "Alfred",
              avatarUrl: null,
              relation: "FRIEND",
            },
          },
          {
            node: {
              userId: "u2",
              displayName: "Alonzo",
              avatarUrl: null,
              relation: "REQUEST_RECEIVED",
              pendingRequestId: "req-2",
            },
          },
          {
            node: {
              userId: "u3",
              displayName: "Alberta",
              avatarUrl: null,
              relation: "NONE",
            },
          },
        ],
      },
    } as never).rows;
    assert.deepEqual(
      rows.map((row) => [row.title, row.description, row.href, row.person]),
      [
        ["Alfred", "Friend", "/users/u1", undefined],
        [
          "Alonzo",
          "Wants to be friends",
          undefined,
          {
            userId: "u2",
            name: "Alonzo",
            relation: "REQUEST_RECEIVED",
            requestId: "req-2",
          },
        ],
        [
          "Alberta",
          undefined,
          undefined,
          { userId: "u3", name: "Alberta", relation: "NONE", requestId: null },
        ],
      ],
    );
  });

  test("the section is Makers, never Brands (L19)", () => {
    assert.equal(SECTION_LABELS.brands, "Makers");
  });

  test("a brand: its kind and item count in the kind's word, zero hidden", () => {
    const rows = brandRows({
      brandSearch: {
        __typename: "BrandSearchConnection",
        edges: [
          {
            node: {
              id: "b1",
              brand: {
                id: "b1",
                name: "Ridge",
                brandType: "winery",
                firstItemType: "WINE",
                itemCount: 3,
              },
            },
          },
          {
            node: {
              id: "b2",
              brand: {
                id: "b2",
                name: "New",
                brandType: null,
                firstItemType: null,
                itemCount: 0,
              },
            },
          },
        ],
      },
    } as never).rows;
    assert.deepEqual(
      rows.map((row) => [row.title, row.description, row.href]),
      [
        ["Ridge", "Winery · 3 wines", "/makers/b1"],
        ["New", undefined, "/makers/b2"],
      ],
    );
  });
});

describe("answered, or failed", () => {
  const emptyPeople = {
    userSearch: { __typename: "UserSearchConnection", edges: [] },
  } as never;

  test("a connection answers, even an empty one; a rejection or an error type does not", () => {
    assert.equal(sectionAnswered("people", { people: emptyPeople }), true);
    assert.equal(sectionAnswered("people", {}), false);
    assert.equal(
      sectionAnswered("items", {
        items: {
          itemSearch: { __typename: "BudgetExceededError", message: "spent" },
        } as never,
      }),
      false,
    );
    // Items answer when either of their reads does.
    assert.equal(
      sectionAnswered("items", { bottles: { me: null } as never }),
      false,
    );
    assert.equal(
      sectionAnswered("lists", {
        lists: {
          myTierLists: { __typename: "TierListConnection", edges: [] },
        } as never,
      }),
      true,
    );
  });

  test("the page is unanswered only when every section it asked failed", () => {
    assert.equal(searchUnanswered(SEARCH_SECTIONS, {}), true);
    // One empty answer is an answer: then "Nothing called …" is true.
    assert.equal(
      searchUnanswered(SEARCH_SECTIONS, { people: emptyPeople }),
      false,
    );
    // An opened section is judged on its own read.
    assert.equal(searchUnanswered(["items"], { people: emptyPeople }), true);
    assert.equal(searchUnanswered([], {}), false);
  });
});

describe("buildSections", () => {
  test("only sections with rows, in order; See all past three", () => {
    const sections = buildSections(
      {
        items: items(
          item({ id: "a" }),
          item({ id: "b" }),
          item({ id: "c" }),
          item({ id: "d" }),
        ),
        places: places({ name: "Copper Lantern", trigram: 1 }),
        people: {
          userSearch: { __typename: "UserSearchConnection", edges: [] },
        } as never,
      },
      { bounded: false },
    );
    assert.deepEqual(
      sections.map((s) => [s.section, s.label, s.rows.length, hasMore(s)]),
      [
        ["items", "Items", 4, true],
        ["places", "Places", 1, false],
      ],
    );
  });

  test("nothing anywhere is no sections — the page's empty state", () => {
    assert.deepEqual(buildSections({}, { bounded: true }), []);
  });

  test("bottles count past their rows", () => {
    const [bottles] = buildSections(
      {
        bottles: {
          me: {
            __typename: "Viewer",
            id: "me",
            aiCapabilities: { semanticSearch: false },
            bottleSearch: {
              totalCount: 9,
              edges: [
                {
                  node: {
                    cellarItemId: "ci1",
                    cellarId: "c1",
                    cellarName: "Bar",
                    bottleCount: 1,
                    item: item(),
                  },
                },
              ],
            },
          },
        } as never,
      },
      { bounded: true },
    );
    assert.equal(bottles?.total, 9);
    assert.equal(bottles && hasMore(bottles), true);
  });
});

describe("the AI line and the place box", () => {
  test("semantic search is read off the viewer, null when unknown", () => {
    assert.equal(
      semanticSearchFrom({
        me: { aiCapabilities: { semanticSearch: false } },
      } as never),
      false,
    );
    assert.equal(semanticSearchFrom(undefined), null);
  });

  test("the box is about 0.3° each way, wider in longitude away from the equator", () => {
    const box = boundsAround({ latitude: 60, longitude: 10 });
    assert.ok(Math.abs(box.north - 60.3) < 1e-9);
    assert.ok(Math.abs(box.south - 59.7) < 1e-9);
    assert.ok(Math.abs(box.east - 10.6) < 1e-9);
    const pole = boundsAround({ latitude: 89.9, longitude: 179.9 });
    assert.equal(pole.north, 90);
    assert.equal(pole.east, 180);
  });
});

describe("totals (MC-search, CROSS-LOT: never a limit as a total)", () => {
  const counted = (total: number | null, lowerBound: boolean) =>
    ({
      itemSearch: {
        __typename: "ItemSearchConnection",
        totalCount: total,
        totalIsLowerBound: lowerBound,
        edges: [item({ id: "a" }), item({ id: "b" })].map((node, i) => ({
          node: { __typename: "ItemSearchResult", id: `h${i}`, item: node },
        })),
      },
    }) as never;

  test("the API's count, and '200+' when it is only a lower bound", () => {
    const exact = itemRows(counted(42, false));
    assert.equal(totalLabel(exact), "42");
    const capped = itemRows(counted(200, true));
    assert.equal(capped.total, 200);
    assert.equal(totalLabel(capped), "200+");
  });

  test("no count from the API is the rows in hand, never the limit", () => {
    const rows = itemRows(counted(null, true));
    assert.equal(totalLabel(rows), "2");
  });

  test("Items: your bottles first, then the drinks you don't have (ruling 1), counted together", () => {
    const sections = buildSections(
      {
        bottles: {
          me: {
            __typename: "Viewer",
            id: "me",
            aiCapabilities: { semanticSearch: true },
            bottleSearch: {
              totalCount: 1,
              edges: [
                {
                  node: {
                    cellarItemId: "ci1",
                    cellarId: "c1",
                    cellarName: "Garage",
                    bottleCount: 1,
                    item: item({ id: "a" }),
                  },
                },
              ],
            },
          },
        } as never,
        items: counted(10, false),
      },
      { bounded: false },
    );
    assert.equal(sections.length, 1);
    const [itemsSection] = sections;
    assert.deepEqual(
      itemsSection?.rows.map((row) => row.key),
      ["c1:ci1", "WINE:b"],
    );
    // One bottle, and the drinks less the one you have.
    assert.equal(itemsSection?.total, 10);
  });
});

describe("distance from you", () => {
  test("Here within 25 m; metres, then kilometres, with a narrow space", () => {
    assert.equal(distanceLabel(10), "Here");
    assert.equal(distanceLabel(142.4), "142\u202fm");
    assert.equal(distanceLabel(1400), "1.4\u202fkm");
    assert.equal(distanceLabel(23_000), "23\u202fkm");
  });

  test("a place row reads its distance from the origin, and names it", () => {
    const data = {
      placeSearch: {
        __typename: "PlaceSearchConnection",
        totalCount: 79,
        totalIsLowerBound: false,
        edges: [
          {
            node: {
              id: "p0",
              name: "Corner Cafe",
              primaryCategory: "cafe",
              locality: "Columbus",
              region: "OH",
              rating: 4.7,
              location: { lat: 40.001, lng: -83 },
              textRank: 1,
              trigramSimilarity: 1,
              reviewStatus: "APPROVED",
            },
          },
        ],
      },
    } as never;
    const placesSection = placeRows(data, {
      bounded: true,
      origin: { latitude: 40, longitude: -83 },
    });
    assert.equal(placesSection.context, "from you");
    assert.equal(placesSection.total, 79);
    assert.equal(placesSection.rows[0]?.description, "Café · 111\u202fm");
    assert.equal(placesSection.rows[0]?.rating, 4.7);
    assert.ok(
      Math.abs(
        metresBetween(
          { latitude: 40, longitude: -83 },
          { lat: 40.001, lng: -83 },
        ) - 111,
      ) < 1,
    );
  });
});

describe("fix round (R1)", () => {
  const recipeHit = (recipeId: string, groupId: string | null) => ({
    node: {
      recipeId,
      name: `${recipeId} v1`,
      description: null,
      type: "cocktail",
      recipeGroupId: groupId,
      distance: null,
      recipe: {
        id: recipeId,
        imageUrl: null,
        recipeGroup: groupId === null ? null : { id: groupId, name: groupId },
        makeability: null,
      },
    },
  });

  test("F-104: groups folded from one page of a longer list read 'n+'", () => {
    const rows = recipeRows({
      recipeSearch: {
        __typename: "RecipeSearchConnection",
        totalCount: 45,
        totalIsLowerBound: false,
        edges: [
          recipeHit("r1", "g1"),
          recipeHit("r2", "g1"),
          recipeHit("r3", null),
        ],
      },
    } as never);
    assert.equal(rows.total, 2);
    assert.equal(totalLabel(rows), "2+");
  });

  test("F-104: every hit in hand, folded, is an exact count of groups", () => {
    const rows = recipeRows({
      recipeSearch: {
        __typename: "RecipeSearchConnection",
        totalCount: 3,
        totalIsLowerBound: false,
        edges: [
          recipeHit("r1", "g1"),
          recipeHit("r2", "g1"),
          recipeHit("r3", null),
        ],
      },
    } as never);
    assert.equal(totalLabel(rows), "2");
  });

  test("F-98, FI1-15: every view reads every kind, your bottles first", () => {
    assert.deepEqual(sectionsToRead(), ["bottles", ...SEARCH_SECTIONS]);
  });
});

describe("phase 5B (J-33): the board's rows", () => {
  const list = (
    over: Partial<RankEntry["tierList"]> = {},
  ): RankEntry["tierList"] => ({
    id: "l1",
    createdById: "me",
    listType: "place",
    itemCount: 113,
    // Indexed by band, bottom first: 3 unrated, 10 Bad … 5 Outstanding.
    bandCounts: [3, 10, 20, 40, 35, 5],
    contentUpdatedAt: "2026-12-01T00:00:00Z",
    ...over,
  });

  test("HOM-43: a place on your list is its rank and band, read off the list's order", () => {
    // Band 5, position 2: the third Outstanding place is #3.
    assert.deepEqual(
      placeRank(
        {
          tierListEntries: {
            edges: [{ node: { band: 5, position: 2, tierList: list() } }],
          },
        },
        "me",
      ),
      { rank: 3, band: 5 },
    );
    // Band 3, position 0: below 5 + 35 places in bands 5 and 4, so #41.
    assert.deepEqual(
      placeRank(
        {
          tierListEntries: {
            edges: [{ node: { band: 3, position: 0, tierList: list() } }],
          },
        },
        "me",
      ),
      { rank: 41, band: 3 },
    );
  });

  test("HOM-43: only your own place lists rank; the biggest wins; unrated has no rank", () => {
    const friends = {
      band: 5,
      position: 0,
      tierList: list({ createdById: "f" }),
    };
    const drinks = {
      band: 5,
      position: 0,
      tierList: list({ listType: "item", itemCount: 500 }),
    };
    const small = {
      band: 5,
      position: 0,
      tierList: list({ id: "s", itemCount: 4, bandCounts: [0, 0, 0, 0, 0, 4] }),
    };
    const big = { band: 4, position: 1, tierList: list() };
    const entries = (...nodes: RankEntry[]) => ({
      tierListEntries: { edges: nodes.map((node) => ({ node })) },
    });
    assert.equal(placeRank(entries(friends, drinks), "me"), null);
    assert.deepEqual(placeRank(entries(small, big), "me"), {
      rank: 7,
      band: 4,
    });
    assert.equal(
      placeRank(entries({ band: 0, position: 0, tierList: list() }), "me"),
      null,
    );
    assert.equal(placeRank(entries(big), null), null);
  });

  test("HOM-43: ranked places lead, by rank, with the rank tile and band word", () => {
    const at = (band: number, position: number) => [
      { band, position, tierList: list() },
    ];
    const rows = placeRows(
      places(
        { name: "Unlisted", trigram: 1 },
        { name: "Mediocre one", trigram: 1, entries: at(2, 0) },
        { name: "Best one", trigram: 1, entries: at(5, 0) },
      ),
      { bounded: false },
    ).rows;
    assert.deepEqual(
      rows.map((row) => [row.title, row.description, row.thumb]),
      [
        [
          "Best one",
          "Wine bar · Columbus · Outstanding",
          { kind: "rank", rank: 1, band: 5 },
        ],
        [
          "Mediocre one",
          "Wine bar · Columbus · Mediocre",
          { kind: "rank", rank: 81, band: 2 },
        ],
        ["Unlisted", "Wine bar · Columbus", { kind: "icon", icon: "place" }],
      ],
    );
  });

  test("HOM-43: an item's line is its style, then its maker", () => {
    const [row] = itemRows(
      items(
        item({
          __typename: "Spirit",
          type: "SPIRIT",
          variety: undefined,
          spiritType: "WHISKEY",
          spiritStyle: null,
          brands: {
            edges: [
              {
                node: {
                  isPrimary: true,
                  brand: { __typename: "Brand", id: "b", name: "Copper Fox" },
                },
              },
            ],
          },
        }),
      ),
    ).rows;
    assert.equal(row?.description, "Whiskey · Copper Fox");
    const [plain] = itemRows(
      items(item({ variety: null, vintage: null })),
    ).rows;
    assert.equal(plain?.description, "Wine");
  });

  test("WALK-25: names match every word typed, accents aside, the ones that start with it first", () => {
    const names = [
      { name: "Madison drinking spots" },
      { name: "Best of Madison" },
      { name: "Café Crawl" },
      { name: "Home Cellar" },
    ];
    assert.deepEqual(
      matchNames(names, "madison").map((n) => n.name),
      ["Madison drinking spots", "Best of Madison"],
    );
    assert.deepEqual(
      matchNames(names, "cafe").map((n) => n.name),
      ["Café Crawl"],
    );
    assert.deepEqual(
      matchNames(names, "cellar home").map((n) => n.name),
      ["Home Cellar"],
    );
    assert.deepEqual(matchNames(names, "  "), []);
  });

  test("WALK-25, H-36: your lists and cellars are kinds of their own", () => {
    const lists = {
      myTierLists: {
        __typename: "TierListConnection",
        edges: [
          {
            node: {
              id: "l1",
              name: "Madison drinking spots",
              listType: "place",
              itemCount: 12,
            },
          },
          {
            node: { id: "l2", name: "Wines", listType: "wine", itemCount: 1 },
          },
        ],
      },
    } as never;
    const cellars = {
      myCellars: {
        __typename: "CellarConnection",
        edges: [{ node: { id: "c1", name: "Home Cellar", itemCount: 3 } }],
      },
    } as never;
    assert.deepEqual(listRows(lists, "madison").rows, [
      {
        key: "l1",
        title: "Madison drinking spots",
        description: "12 places",
        href: "/tier-lists/l1",
        thumb: { kind: "icon", icon: "list" },
      },
    ]);
    assert.equal(listRows(lists, "wines").rows[0]?.description, "1 item");
    assert.deepEqual(cellarRows(cellars, "home cellar").rows, [
      {
        key: "c1",
        title: "Home Cellar",
        description: "3 bottles",
        href: "/cellars/c1",
        thumb: { kind: "icon", icon: "cellar" },
      },
    ]);
    const sections = buildSections(
      { lists, cellars },
      { bounded: false, term: "home cellar" },
    );
    assert.deepEqual(
      sections.map((section) => [section.section, section.total]),
      [["cellars", 1]],
    );
  });
});
