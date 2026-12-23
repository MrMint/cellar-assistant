/**
 * The cellar list's rules (C1): arrangements, groups with "Others", the
 * count strip within a search, jump letters and shelves.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addedTodayOf,
  allCountLine,
  arrange,
  bottlesLabel,
  cellarNoun,
  drinkByLine,
  dueLabel,
  filterBottles,
  type HeldBottle,
  hasSharedStyle,
  kindsHeld,
  kindsLine,
  type ListBottle,
  type ListFilter,
  letterOf,
  lettersOf,
  listSortOf,
  locationLabel,
  makerHitOf,
  NO_FILTER,
  nameSaysMaker,
  needsDetailsLabel,
  noFilteredTitle,
  noMatchTitle,
  OTHER_MAKERS,
  OTHERS,
  onlyThese,
  openBadge,
  parseArrangement,
  parseListFilter,
  shelfCountLine,
  shelfItemHref,
  shelvesOf,
  shownLine,
  soonestOf,
  sortBottles,
  stripCounts,
  tileBadge,
  wineStyleCounts,
  withOwnerNotes,
  withoutMaker,
} from "./model";
import { pickTileOf } from "./picks";

const held = (over: Partial<HeldBottle>): HeldBottle => ({
  id: "h",
  location: null,
  open: false,
  percent: 100,
  drinkBy: null,
  due: null,
  ...over,
});

let n = 0;
const bottle = (over: Partial<ListBottle>): ListBottle => {
  n += 1;
  return {
    key: `b${n}`,
    itemId: `i${n}`,
    type: "BEER",
    name: `Bottle ${n}`,
    maker: null,
    year: null,
    makerId: null,
    style: null,
    photoUrl: null,
    photoPlaceholder: null,
    plate: null,
    rating: null,
    publicScore: null,
    publicCount: null,
    favorite: false,
    open: false,
    percent: 100,
    count: 1,
    match: null,
    note: null,
    noteDate: null,
    addedAt: null,
    href: `/cellars/c/beers/b${n}`,
    ...over,
  };
};

describe("arrangements", () => {
  test("A–Z is the default; old sort values land somewhere sensible", () => {
    assert.equal(parseArrangement(undefined), "a-z");
    assert.equal(parseArrangement("nonsense"), "a-z");
    assert.equal(parseArrangement("recent"), "newest");
    assert.equal(parseArrangement("almost-empty"), "least-left");
    assert.equal(parseArrangement("maker"), "maker");
  });

  test("A–Z sorts by name, numbers in number order, accents ignored", () => {
    const list = [
      bottle({ name: "Zinfandel" }),
      bottle({ name: "10 Barrel" }),
      bottle({ name: "2 Towns" }),
      bottle({ name: "Àbbaye" }),
    ];
    assert.deepEqual(
      sortBottles(list, "a-z").map((b) => b.name),
      ["2 Towns", "10 Barrel", "Àbbaye", "Zinfandel"],
    );
  });

  test("my rating best first, unrated last; not rated yet first", () => {
    const a = bottle({ name: "A", rating: 3 });
    const b = bottle({ name: "B", rating: null });
    const c = bottle({ name: "C", rating: 5 });
    assert.deepEqual(
      sortBottles([a, b, c], "rating").map((x) => x.name),
      ["C", "A", "B"],
    );
    assert.deepEqual(
      sortBottles([a, b, c], "unrated").map((x) => x.name),
      ["B", "A", "C"],
    );
  });

  test("by maker: groups A to Z, then makers of one in maker order (CELLAR-32)", () => {
    const list = [
      bottle({ name: "Dance Math", maker: "Young Blood", rating: 5 }),
      bottle({ name: "Bathtub", maker: "young blood", rating: 3 }),
      bottle({ name: "Nice", maker: "Allagash" }),
      bottle({ name: "Best", maker: "Zero Gravity" }),
      bottle({ name: "Nameless", maker: null }),
      bottle({ name: "Apple", maker: "Bells" }),
      bottle({ name: "Two Hearted", maker: "Bells" }),
    ];
    const sections = arrange(list, "maker");
    assert.deepEqual(
      sections.map((s) => [s.title, s.bottles.map((b) => b.name)]),
      [
        ["Bells", ["Apple", "Two Hearted"]],
        ["Young Blood", ["Bathtub", "Dance Math"]],
        [OTHER_MAKERS, ["Nice", "Best", "Nameless"]],
      ],
    );
    assert.equal(sections[1]?.average, 4);
    assert.equal(sections[0]?.average, null);
  });

  test("makers with one bottle each need no heading", () => {
    const list = [
      bottle({ name: "A", maker: "Zed" }),
      bottle({ name: "B", maker: "Ash" }),
    ];
    assert.deepEqual(
      arrange(list, "maker").map((s) => [
        s.title,
        s.bottles.map((b) => b.name),
      ]),
      [[undefined, ["B", "A"]]],
    );
  });

  test("by variety: a group of one joins Others at the end", () => {
    const list = [
      bottle({ name: "A", style: "Pilsner" }),
      bottle({ name: "B", style: "Amber" }),
      bottle({ name: "C", style: "Pilsner" }),
    ];
    assert.deepEqual(
      arrange(list, "style").map((s) => s.title),
      ["Pilsner", OTHERS],
    );
  });

  test("a sort is one untitled section; an empty list has none", () => {
    const sections = arrange([bottle({}), bottle({})], "newest");
    assert.equal(sections.length, 1);
    assert.equal(sections[0]?.title, undefined);
    assert.deepEqual(arrange([], "a-z"), []);
  });
});

describe("filters and the count strip", () => {
  test("CELLAR-22: Open combines with a kind, a style only with Wine", () => {
    const openWine = parseListFilter(["WINE"], "1", "Red");
    assert.deepEqual(openWine, { type: "WINE", style: "Red", open: true });
    assert.equal(parseListFilter(["BEER"], null, "Red").style, null);
    assert.equal(parseListFilter(["NOPE", "WINE"], null).type, "WINE");
    assert.deepEqual(parseListFilter([], null), NO_FILTER);
    const list = [
      bottle({ name: "a", type: "WINE", wineStyle: "Red", open: true }),
      bottle({ name: "b", type: "WINE", wineStyle: "White", open: true }),
      bottle({ name: "c", type: "WINE", wineStyle: "Red" }),
      bottle({ name: "d", type: "BEER", open: true }),
    ];
    const names = (filter: typeof openWine) =>
      filterBottles(list, filter).map((b) => b.name);
    assert.deepEqual(names(openWine), ["a"]);
    assert.deepEqual(names({ ...openWine, style: null }), ["a", "b"]);
    assert.deepEqual(names({ ...openWine, open: false }), ["a", "c"]);
  });

  test("FRESH-2: wine styles are counted in bottles, most first", () => {
    const counts = wineStyleCounts([
      bottle({ type: "WINE", wineStyle: "White" }),
      bottle({ type: "WINE", wineStyle: "Red", count: 3 }),
      bottle({ type: "WINE", wineStyle: null }),
      bottle({ type: "BEER", wineStyle: "Red" }),
    ]);
    assert.deepEqual(
      counts.map((c) => [c.label, c.count]),
      [
        ["Red", 3],
        ["White", 1],
      ],
    );
  });

  test("HOME-14, CELLAR-23: every count is bottles, not tiles", () => {
    const list = [
      bottle({ name: "A", maker: "M", count: 3, open: true, openCount: 2 }),
      bottle({ name: "B", maker: "M" }),
    ];
    assert.equal(stripCounts(list).open.count, 2);
    assert.equal(arrange(list, "a-z")[0]?.count, 4);
    assert.equal(arrange(list, "maker")[0]?.count, 4);
    assert.equal(lettersOf(list)[0]?.count, 3);
    const open = shelvesOf(list)[0];
    assert.deepEqual([open?.count, open?.more], [2, false]);
  });

  test("counts are bottles within what is shown, in the owner's kind order", () => {
    const list = [
      bottle({ type: "WINE", count: 2, open: true }),
      bottle({ type: "BEER" }),
      bottle({ type: "TEA" }),
    ];
    const strip = stripCounts(list);
    assert.equal(strip.open.count, 1);
    assert.deepEqual(
      strip.kinds.map((k) => [k.label, k.count]),
      [
        ["Beer", 1],
        ["Wine", 2],
        ["Tea", 1],
      ],
    );
    assert.equal(filterBottles(list, { ...NO_FILTER, open: true }).length, 1);
    assert.equal(filterBottles(list, { ...NO_FILTER, type: "TEA" }).length, 1);
    assert.equal(filterBottles(list, NO_FILTER).length, 3);
  });
});

describe("jump to a letter", () => {
  test("accents fold, digits and symbols are #, # comes first", () => {
    assert.equal(letterOf("Àbbaye"), "A");
    assert.equal(letterOf("60th Anniversary"), "#");
    const letters = lettersOf([
      bottle({ name: "Coffee" }),
      bottle({ name: "30th" }),
      bottle({ name: "cider" }),
      bottle({ name: "Ale" }),
    ]);
    assert.deepEqual(
      letters.map((l) => [l.letter, l.count]),
      [
        ["#", 1],
        ["A", 1],
        ["C", 2],
      ],
    );
  });
});

describe("shelves", () => {
  test("open, best, not rated, newest; an empty shelf is left out", () => {
    const list = [
      bottle({ name: "Open one", open: true, percent: 16, rating: 3 }),
      bottle({ name: "Good", rating: 4.5, addedAt: "2026-01-02T00:00:00Z" }),
      bottle({ name: "Meh", rating: 2, addedAt: "2026-01-01T00:00:00Z" }),
    ];
    const shelves = shelvesOf(list);
    assert.deepEqual(
      shelves.map((s) => [s.title, s.count]),
      [
        ["Open now", 1],
        ["Your best", 1],
        ["Newest", 3],
      ],
    );
    assert.deepEqual(shelves[0]?.seeAll, {
      arrangement: "least-left",
      filter: { ...NO_FILTER, open: true },
    });
  });

  test("under Open every shelf counts the open ones, as the strip does (R-11)", () => {
    const list = [
      bottle({ name: "A", open: true, openCount: 1, count: 6, rating: 4.5 }),
    ];
    assert.equal(stripCounts(list, { type: null, open: true }).all.count, 1);
    assert.deepEqual(
      shelvesOf(list, true).map((s) => [s.title, s.count]),
      [
        ["Open now", 1],
        ["Your best", 1],
        ["Newest", 1],
      ],
    );
    assert.equal(shelvesOf(list)[1]?.count, 6);
  });
});

describe("words", () => {
  test("counts, badge, needs details, no match", () => {
    assert.equal(bottlesLabel(240), "240 bottles");
    assert.equal(bottlesLabel(1), "1 bottle");
    assert.equal(bottlesLabel(0), "Empty");
    assert.equal(bottlesLabel(2000, true), "2,000+ bottles");
    assert.equal(
      openBadge(bottle({ open: true, percent: 16.4 })),
      "Open · 16%",
    );
    assert.equal(openBadge(bottle({})), null);
    assert.equal(needsDetailsLabel(1), "1 to finish");
    assert.equal(needsDetailsLabel(3), "3 to finish");
    assert.equal(noMatchTitle(" ipa "), "No bottle matches “ipa”");
  });

  test("the shelf's count line (D18, CEL-31, CEL-42, CEL-38)", () => {
    const line = (over: Partial<Parameters<typeof shelfCountLine>[0]>) =>
      shelfCountLine({ count: 27, open: 5, status: "in-cellar", ...over });
    assert.equal(line({}), "27 bottles · 5 open");
    assert.equal(line({ open: 0 }), "27 bottles");
    assert.equal(line({ open: null }), "27 bottles");
    assert.equal(
      line({ owner: "Test Two", count: 10 }),
      // V3-23: what its card says, open ones too.
      "Test Two · 10 bottles · 5 open",
    );
    assert.equal(line({ status: "finished", count: 2 }), "2 finished");
    assert.equal(line({ count: 0, open: 0 }), null);
    // V3-24: an empty one still says whose it is.
    assert.equal(line({ owner: "Test Two", count: 0, open: 0 }), "Test Two");
  });

  test("V3-12: by variety, a heap of one-offs has no title and is not offered", () => {
    const a = bottle({ name: "A", style: "Riesling" });
    const b = bottle({ name: "B", style: "Gamay" });
    const c = bottle({ name: "C", style: "Gamay" });
    assert.equal(hasSharedStyle([a, b]), false);
    assert.equal(hasSharedStyle([a, b, c]), true);
    const alone = arrange([a, b], "style");
    assert.deepEqual(
      alone.map((s) => s.title),
      [undefined],
    );
    assert.deepEqual(
      arrange([a, b, c], "style").map((s) => s.title),
      ["Gamay", "Others"],
    );
  });

  test("Activity keeps the server's order; the shelf link carries it (CEL-26, MC-pager)", () => {
    const a = bottle({ name: "Zed" });
    const b = bottle({ name: "Alpha" });
    assert.deepEqual(
      sortBottles([a, b], "activity").map((x) => x.name),
      ["Zed", "Alpha"],
    );
    assert.equal(parseArrangement("activity"), "activity");
    assert.equal(listSortOf("activity"), "ACTIVITY_DESC");
    assert.equal(listSortOf("rating"), "NAME_ASC");
    assert.equal(listSortOf(null), "NAME_ASC");
    assert.equal(
      shelfItemHref("/cellars/c1/wines/x", "c1", "a-z"),
      "/cellars/c1/wines/x?from=c1&sort=a-z",
    );
  });

  test("by maker: names lose the maker, Others has no average (CEL-29, CEL-30)", () => {
    const a = bottle({
      name: "Weingut Lindenhof Alte Reben",
      maker: "Weingut Lindenhof",
      makerId: "m9",
      rating: 5,
    });
    const b = bottle({
      name: "Kabinett trocken",
      maker: "Weingut Lindenhof",
      rating: 3,
    });
    const c = bottle({ name: "Solo", maker: "Lone Maker", rating: 4 });
    const [lindenhof, others] = arrange([a, b, c], "maker");
    assert.deepEqual(
      lindenhof?.bottles.map((x) => x.name),
      ["Alte Reben", "Kabinett trocken"],
    );
    assert.equal(lindenhof?.href, "/makers/m9");
    assert.equal(others?.title, OTHER_MAKERS);
    assert.equal(others?.average, null);
    assert.equal(withoutMaker("Ridge", "Ridge"), "Ridge");
    assert.equal(withoutMaker("Ridgeline Red", "Ridge"), "Ridgeline Red");
  });

  test("Added today: bottles added on the local day, newest first (ADD-67)", () => {
    const now = new Date(2026, 11, 8, 15, 0).getTime();
    const at = (h: number, day = 8) =>
      new Date(2026, 11, day, h, 0).toISOString();
    const a = bottle({ name: "Morning", addedAt: at(9) });
    const b = bottle({ name: "Noon", addedAt: at(12) });
    const c = bottle({ name: "Yesterday", addedAt: at(12, 7) });
    const d = bottle({ name: "Never", addedAt: null });
    assert.deepEqual(
      addedTodayOf([a, b, c, d], now).map((x) => x.name),
      ["Noon", "Morning"],
    );
  });
});

describe("fix-shelfb: search, header and counts", () => {
  test("F-161: one noun, bottles or bags, never items", () => {
    assert.deepEqual(cellarNoun(["COFFEE", "TEA"]), ["bag", "bags"]);
    assert.deepEqual(cellarNoun(["BEER", "WINE"]), ["bottle", "bottles"]);
    assert.deepEqual(cellarNoun([]), ["bottle", "bottles"]);
    assert.equal(bottlesLabel(24, false, cellarNoun(["COFFEE"])), "24 bags");
    assert.equal(
      shelfCountLine({
        count: 24,
        open: 0,
        status: "in-cellar",
        noun: cellarNoun(["TEA"]),
      }),
      "24 bags",
    );
    assert.deepEqual(kindsHeld({ wine: 3, coffee: 0, beer: 1, tea: null }), [
      "BEER",
      "WINE",
    ]);
    assert.deepEqual(kindsHeld(null), []);
  });

  test("F-157/F-158: a search keeps the open count and adds '· N match'", () => {
    const line = (over: Partial<Parameters<typeof shelfCountLine>[0]>) =>
      shelfCountLine({ count: 28, open: 6, status: "in-cellar", ...over });
    assert.equal(line({ match: 1 }), "28 bottles · 6 open · 1 match");
    assert.equal(line({ match: null }), "28 bottles · 6 open");
    assert.equal(line({ open: 0, match: 2 }), "28 bottles · 2 match");
    assert.equal(line({ match: 0 }), "28 bottles · 6 open");
  });

  test("F-157: the no-match words take the cellar's shared unit, else item", () => {
    assert.equal(
      noMatchTitle("zzqx", ["WINE", "SAKE"]),
      "No bottle matches “zzqx”",
    );
    assert.equal(noMatchTitle("zzqx", ["COFFEE"]), "No bag matches “zzqx”");
    assert.equal(
      noMatchTitle("zzqx", ["BEER", "WINE"]),
      "No bottle matches “zzqx”",
    );
  });

  test("F-158: one maker named by the search leads with its row", () => {
    const a = bottle({ type: "WINE", maker: "Ålto Estate", makerId: "m1" });
    const b = bottle({ type: "WINE", maker: "Ålto Estate", makerId: "m1" });
    const c = bottle({ type: "BEER", maker: "Other Brewing", makerId: "m2" });
    assert.deepEqual(makerHitOf([a, b, c], "alto"), {
      name: "Ålto Estate",
      line: "2 wines",
      href: "/makers/m1",
    });
    // Under three letters, no maker matched, or two: no row.
    assert.equal(makerHitOf([a, c], "al"), null);
    assert.equal(makerHitOf([a, c], "zzz"), null);
    const d = bottle({ maker: "Alto Two", makerId: "m3" });
    assert.equal(makerHitOf([a, d], "alto"), null);
    assert.equal(kindsLine({ BEER: 3, SAKE: 1 }), "3 beers · 1 sake");
  });

  test("H5-111: a friend's shelf drops the viewer's own notes", () => {
    const mine = bottle({ note: "My words", noteDate: "2026-01-01" });
    const [seen] = withOwnerNotes([mine]);
    assert.equal(seen?.note, null);
    assert.equal(seen?.noteDate, null);
    const plain = [bottle({})];
    assert.equal(withOwnerNotes(plain), plain);
  });

  test("FR-10 (H5-162): a friend's shelf shows the owner's note instead", () => {
    const both = bottle({
      note: "My words",
      noteDate: "2026-01-01",
      ownerNote: "Their words",
      ownerNoteDate: "2026-02-02",
    });
    const [seen] = withOwnerNotes([both]);
    assert.equal(seen?.note, "Their words");
    assert.equal(seen?.noteDate, "2026-02-02");
  });
});

describe("Jump to a letter", () => {
  test("CELLAR-45: Æ, Ø and Ł file where the A to Z order has them", () => {
    assert.deepEqual(
      ["ÆRØ India Pale Ale", "ørsted", "Łódź", "Éclair", "16 Mile"].map(
        letterOf,
      ),
      ["A", "O", "L", "E", "#"],
    );
  });
});

describe("where it lives, when to drink it", () => {
  test("CELLAR-9: Drink by puts the soonest first and no date last", () => {
    const list = [
      bottle({ name: "None" }),
      bottle({ name: "Later", drinkBy: "2031-01-01" }),
      bottle({ name: "Soon", drinkBy: "2027-01-01" }),
    ];
    assert.deepEqual(
      sortBottles(list, "drink-by").map((b) => b.name),
      ["Soon", "Later", "None"],
    );
    assert.equal(parseArrangement("drink-by"), "drink-by");
  });

  test("CELLAR-9: a tile of several is as due as its first", () => {
    assert.deepEqual(
      soonestOf([
        held({ drinkBy: "2030-01-01" }),
        held({ drinkBy: "2026-01-01", due: "soon" }),
      ]),
      { drinkBy: "2026-01-01", due: "soon" },
    );
    assert.equal(tileBadge(bottle({ due: "soon" })), "Drink soon");
    assert.equal(
      tileBadge(bottle({ due: "past", open: true, percent: 16 })),
      "Past its best · 16%",
    );
    assert.equal(tileBadge(bottle({ open: true, percent: 16 })), "Open · 16%");
  });

  test("CELLAR-10: By location, in natural order, a tile per place it is in", () => {
    const pair = bottle({
      key: "p1",
      name: "Pair",
      count: 3,
      href: "/cellars/c/beers/p1",
      bottles: [
        held({ id: "p1", location: "Rack 10" }),
        held({ id: "p2", location: "Rack 2", open: true, percent: 40 }),
        held({ id: "p3", location: "Rack 2" }),
      ],
    });
    const loose = bottle({ name: "Loose", bottles: [held({ id: "l" })] });
    assert.equal(locationLabel(pair), "2 locations");
    assert.deepEqual(
      arrange([pair, loose], "location").map((section) => [
        section.title,
        section.bottles.map((b) => [b.key, b.count, b.bottleIds, b.href]),
      ]),
      [
        ["Rack 2", [["p2", 2, ["p2", "p3"], "/cellars/c/beers/p2"]]],
        ["Rack 10", [["p1", 1, ["p1"], "/cellars/c/beers/p1"]]],
        ["No location", [[loose.key, 1, undefined, loose.href]]],
      ],
    );
    // No location anywhere (a friend's shelf): plain A to Z.
    assert.equal(arrange([loose], "location")[0]?.title, undefined);
  });
});

describe("V1-18: Drink by, bottles of one drink with different dates", () => {
  const pair = () =>
    bottle({
      key: "p1",
      name: "Pair",
      count: 3,
      href: "/cellars/c/beers/p1",
      bottles: [
        held({ id: "p1", drinkBy: "2031-01-01" }),
        held({ id: "p2", drinkBy: "2027-01-01", due: "soon" }),
        held({ id: "p3", drinkBy: "2027-01-01", due: "soon" }),
      ],
    });
  test("are a tile per date, each with its own count, in date order", () => {
    const mid = bottle({ name: "Mid", drinkBy: "2029-01-01" });
    assert.deepEqual(
      arrange([pair(), mid], "drink-by").flatMap((section) =>
        section.bottles.map((b) => [b.name, b.count, b.drinkBy, b.due ?? null]),
      ),
      [
        ["Pair", 2, "2027-01-01", "soon"],
        ["Mid", 1, "2029-01-01", null],
        ["Pair", 1, "2031-01-01", null],
      ],
    );
  });
  test("stay one tile under every other arrangement", () => {
    for (const by of ["a-z", "location"] as const) {
      const tiles = arrange([pair()], by).flatMap((s) => s.bottles);
      assert.deepEqual(
        tiles.map((b) => b.count),
        [3],
        by,
      );
    }
  });
});

describe("VA-2: a line about several bottles speaks for all of them", () => {
  const RACK = "Rack B, row 3";
  const three = (...helds: Parameters<typeof held>[0][]) => {
    const bottles = helds.map((over, i) => held({ id: `v${i}`, ...over }));
    return bottle({
      key: "v0",
      count: bottles.length,
      bottles,
      ...soonestOf(bottles),
    });
  };
  const past = { drinkBy: "2026-01-01", due: "past" } as const;
  const later = { drinkBy: "2031-06-01", due: null } as const;

  test("some past their best are counted, all of them are not", () => {
    const mixed = three(past, past, { ...later, location: RACK });
    assert.equal(tileBadge(mixed), "2 of 3 past their best");
    assert.equal(dueLabel(mixed), "2 of 3 past their best");
    assert.equal(tileBadge(three(past, later)), "1 of 2 past its best");
    assert.equal(tileBadge(three(past, past)), "Past its best");
    assert.equal(
      tileBadge(three({ drinkBy: "2027-01-01", due: "soon" }, later)),
      "1 of 2 to drink soon",
    );
  });

  test("k-cellars-3: an open one still says so, and what is left, when some are due", () => {
    const soon = { drinkBy: "2027-01-01", due: "soon" } as const;
    const lead = { open: true, percent: 40 };
    assert.equal(
      tileBadge({ ...three(soon, later, later), ...lead }),
      "1 of 3 to drink soon · Open 40%",
    );
    assert.equal(
      tileBadge(three(later, { ...soon, ...lead }, later)),
      "1 of 3 to drink soon · Open 40%",
      "the open one need not lead the tile",
    );
    assert.equal(
      tileBadge({ ...three(soon, soon), ...lead }),
      "Drink soon · 40%",
    );
  });

  test("VK-1: with none due, or all of them, the open one is still the one spoken about", () => {
    const soon = { drinkBy: "2027-01-01", due: "soon" } as const;
    const open = { open: true, percent: 67 };
    const line = three(later, { ...later, ...open });
    assert.equal(tileBadge(line), "Open · 67%");
    assert.equal(openBadge(line), "Open · 67%", "a friend's shelf too");
    assert.equal(
      tileBadge(three(soon, { ...soon, ...open })),
      "Drink soon · 67%",
    );
    assert.equal(tileBadge(three(later, later)), null);
    assert.equal(
      tileBadge(three(later, { ...later, ...open, open: false })),
      null,
    );
    // The Open filter shows what the line calls open, that bottle alone.
    assert.deepEqual(
      filterBottles([line, three(later, later)], {
        ...NO_FILTER,
        open: true,
      }).map((b) => [b.key, b.count, tileBadge(b)]),
      [[line.key, 1, "Open · 67%"]],
    );
    // Least left: before a full one, after an emptier one.
    const full = bottle({ name: "A" });
    const low = bottle({ name: "Z", open: true, percent: 20 });
    assert.deepEqual(sortBottles([full, line, low], "least-left"), [
      low,
      line,
      full,
    ]);
  });

  test("a location shows alone only when every bottle has it", () => {
    assert.equal(
      locationLabel(three(past, past, { ...later, location: RACK })),
      "1 of 3 in Rack B, row 3",
    );
    assert.equal(
      locationLabel(three({ location: RACK }, { location: RACK })),
      RACK,
    );
    assert.equal(
      locationLabel(three({ location: RACK }, { location: "Attic" }, {})),
      "2 locations",
    );
    assert.equal(locationLabel(three({}, {})), null);
  });

  test("a finished bottle is not counted", () => {
    const line = three(
      past,
      { ...past, location: RACK },
      {
        finished: true,
        location: "Attic",
      },
    );
    assert.equal(tileBadge(line), "Past its best");
    assert.equal(locationLabel(line), "1 of 2 in Rack B, row 3");
  });

  test("the table's date is one date only when they share it", () => {
    const day = (iso: string) => iso.slice(0, 4);
    assert.equal(drinkByLine(three(past, past, later), day), "2 dates");
    assert.equal(drinkByLine(three(past, past), day), "2026");
    assert.equal(drinkByLine(three(later, {}, {}), day), "1 of 3 by 2031");
    assert.equal(drinkByLine(three(past), day), "2026");
    assert.equal(drinkByLine(three({}, {}), day), null);
  });
});

describe("All bottles", () => {
  const cellars = [
    { id: "lake", name: "Lake House" },
    { id: "home", name: "Home" },
  ];
  const inCellar = (at: number, over: Partial<ListBottle>) =>
    bottle({
      ...over,
      cellar: cellars[at],
      where: cellars[at]?.name,
    });

  test("by cellar: Cellars' own order, a door each, by place then name", () => {
    const sections = arrange(
      [
        inCellar(1, { key: "h1", name: "Zinfandel" }),
        inCellar(1, {
          key: "h2",
          name: "Barolo",
          bottles: [held({ id: "h2", location: "Rack 10" })],
        }),
        inCellar(1, {
          key: "h3",
          name: "Alba",
          bottles: [held({ id: "h3", location: "Rack 2" })],
        }),
        inCellar(0, { key: "l1", name: "Pils", count: 3 }),
      ],
      "cellar",
      cellars,
    );
    assert.deepEqual(
      sections.map((s) => [s.title, s.count, s.href]),
      [
        ["Lake House", 3, "/cellars/lake/items"],
        ["Home", 3, "/cellars/home/items"],
      ],
    );
    assert.deepEqual(
      sections[1]?.bottles.map((b) => b.key),
      ["h3", "h2", "h1"],
    );
    // The head says the cellar, so the tiles don't; the pane still knows it.
    assert.equal(sections[0]?.bottles[0]?.where, undefined);
    assert.equal(sections[0]?.bottles[0]?.cellar?.id, "lake");
  });

  test("a name that holds a word of its maker's says the maker", () => {
    assert.equal(nameSaysMaker("Zombie Dust", "Three Floyds"), false);
    assert.equal(nameSaysMaker("Westvleteren 12", "Abdij Westvleteren"), true);
    // A trade's word, or two letters, name nobody.
    assert.equal(nameSaysMaker("Coffee Stout", "Demo Coffee Roasters"), false);
    assert.equal(nameSaysMaker("La Chouffe", "La Dolce"), false);
    // Accents, case, and letters NFD keeps whole.
    assert.equal(nameSaysMaker("Chateau Leoville", "Château Léoville"), true);
    assert.equal(nameSaysMaker("NORREBRO Bock", "Nørrebro Bryghus"), true);
    // Part of a word is not the word.
    assert.equal(nameSaysMaker("Hopsack", "Hops & Co"), false);
    assert.equal(nameSaysMaker("Anything", null), true);
  });

  test("the lines: cellars, matches, and what the short bar says is shown", () => {
    assert.equal(allCountLine({ cellars: 8, match: null }), "8 cellars");
    assert.equal(allCountLine({ cellars: 1, match: null }), "1 cellar");
    assert.equal(allCountLine({ cellars: 8, match: 12 }), "12 match");
    assert.equal(allCountLine({ cellars: 8, match: 0 }), null);
    const of = (over: Partial<ListFilter>) => ({ ...NO_FILTER, ...over });
    assert.equal(shownLine(NO_FILTER, 1225), "1,225 bottles");
    assert.equal(shownLine(of({ type: "WINE" }), 73), "Wine · 73 bottles");
    assert.equal(
      shownLine(of({ type: "WINE", open: true }), 1),
      "Open wine · 1 bottle",
    );
    assert.equal(shownLine(of({ open: true }), 34), "Open · 34 bottles");
    assert.equal(
      noFilteredTitle(of({ type: "BEER", open: true })),
      "No open beer",
    );
    assert.equal(noFilteredTitle(of({ open: true })), "No open bottles");
  });
});

describe("Open and the kinds", () => {
  const list = [
    bottle({ key: "w", type: "WINE", count: 3, openCount: 1 }),
    bottle({ key: "b", type: "BEER", count: 2, openCount: 0 }),
  ];
  const cells = (strip: ReturnType<typeof stripCounts>) =>
    strip.kinds.map((k) => [k.value, k.count]);

  test("Open counts inside the kind, the kinds inside Open", () => {
    assert.equal(
      stripCounts(list, { type: "BEER", open: false }).open.count,
      0,
    );
    assert.equal(
      stripCounts(list, { type: "WINE", open: false }).open.count,
      1,
    );
    const open = stripCounts(list, { type: "BEER", open: true });
    assert.equal(open.all.count, 1);
    assert.deepEqual(cells(open), [
      ["BEER", 0],
      ["WINE", 1],
    ]);
  });

  test("a kind it holds keeps its place at 0; one it never held has none", () => {
    assert.deepEqual(cells(stripCounts(list, NO_FILTER, ["TEA", "WINE"])), [
      ["BEER", 2],
      ["WINE", 3],
      ["TEA", 0],
    ]);
  });

  test("under Open a tile stands for its open bottles, and keeps its key", () => {
    const [tile] = filterBottles(
      [
        bottle({
          key: "one",
          href: "/cellars/c1/wines/one",
          count: 3,
          openCount: 1,
          bottleIds: ["one", "two", "three"],
          bottles: [
            held({ id: "one" }),
            held({ id: "two", open: true, percent: 40 }),
            held({ id: "three" }),
          ],
        }),
      ],
      { ...NO_FILTER, open: true },
    );
    assert.equal(tile?.key, "one");
    assert.equal(tile?.count, 1);
    assert.equal(tile?.percent, 40);
    assert.equal(tile?.href, "/cellars/c1/wines/two");
    assert.deepEqual(tile?.bottleIds, ["two"]);
  });
});

describe("Select and See them: a tile of only some of its bottles", () => {
  test("counts, names and leads to those alone", () => {
    const tile = bottle({
      key: "a",
      href: "/cellars/c1/beers/a",
      count: 3,
      bottleIds: ["a", "b", "c"],
      bottles: ["a", "b", "c"].map((id) => held({ id })),
    });
    const one = onlyThese(tile, new Set(["c"]));
    assert.deepEqual(
      [one.count, one.bottleIds, one.href],
      [1, ["c"], "/cellars/c1/beers/c"],
    );
    assert.equal(onlyThese(tile, new Set(["a", "b", "c"])), tile);
  });
});

describe("R-339: under Open, a split tile leads to its own bottle", () => {
  // A is sealed and leads; B and C are open, in two racks and by two dates.
  const three = (over: Partial<ListBottle>) =>
    bottle({
      key: "A",
      count: 3,
      openCount: 2,
      bottleIds: ["A", "B", "C"],
      bottles: [
        held({ id: "A", location: "Rack 1", drinkBy: "2027-01-01" }),
        held({
          id: "B",
          location: "Rack 1",
          drinkBy: "2027-01-01",
          open: true,
        }),
        held({
          id: "C",
          location: "Rack 2",
          drinkBy: "2028-01-01",
          open: true,
        }),
      ],
      ...over,
    });
  const lists = {
    "one cellar": three({ href: "/cellars/A-home/beers/A" }),
    "All bottles": three({
      href: "/cellars/A-home/beers/A",
      cellar: { id: "A-home", name: "Home" },
    }),
  };
  for (const [name, tile] of Object.entries(lists)) {
    for (const by of ["location", "drink-by"] as const) {
      test(`${name}, ${by}`, () => {
        const open = filterBottles([tile], { ...NO_FILTER, open: true });
        const tiles = arrange(open, by).flatMap((s) => s.bottles);
        assert.deepEqual(
          tiles.map((b) => [b.key, b.href, b.bottleIds]),
          [
            ["B", "/cellars/A-home/beers/B", ["B"]],
            ["C", "/cellars/A-home/beers/C", ["C"]],
          ],
        );
        // Select ticks, and its batch takes, the tile's own bottles.
        assert.deepEqual(
          tiles.map((b) => pickTileOf(b, "A-home").bottles.map((p) => p.id)),
          [["B"], ["C"]],
        );
      });
    }
  }
});
