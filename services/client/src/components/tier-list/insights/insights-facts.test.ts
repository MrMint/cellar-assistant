/**
 * LST-21 / LST-93: the Insights blocks the boards draw, computed from the
 * list's rows, and the honesty rules that keep a block off the page when it
 * has nothing to say (NX_MIN: page 3, group 4, standout 8, lift 1.5).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addedByMonth,
  type InsightEntry,
  insightEntries,
  type PageEntry,
  rankedGroups,
  shape,
  standouts,
  topOfEachKind,
} from "./insights-facts.ts";

let next = 0;
const entry = (over: Partial<InsightEntry>): InsightEntry => {
  next += 1;
  return {
    id: `e${next}`,
    band: 3,
    rank: next,
    name: `Entry ${next}`,
    kind: null,
    city: null,
    href: null,
    addedAt: null,
    ...over,
  };
};
const many = (n: number, over: Partial<InsightEntry>) =>
  Array.from({ length: n }, () => entry(over));

describe("insightEntries", () => {
  test("ranks the page's rows by band, then position; unrated has no rank", () => {
    const page: PageEntry[] = [
      { id: "a", band: 3, position: 1, name: "A", href: "/a" },
      { id: "b", band: 5, position: 2, name: "B", href: "/b" },
      { id: "c", band: 5, position: 0, name: "C", href: "/c" },
      { id: "d", band: 0, position: 0, name: "D", href: "/d" },
    ];
    const ranks = Object.fromEntries(
      insightEntries([], page).map((e) => [e.id, e.rank]),
    );
    assert.deepEqual(ranks, { c: 1, b: 2, a: 3, d: null });
  });

  test("reads city and kind from the page's facets", () => {
    const [one] = insightEntries(
      [],
      [
        {
          id: "a",
          band: 4,
          position: 0,
          name: "A",
          href: "/a",
          facets: { kind: "Pub", city: "Madison" },
          addedAt: "2026-03-02T10:00:00.000Z",
        },
      ],
    );
    assert.equal(one?.kind, "Pub");
    assert.equal(one?.city, "Madison");
    assert.equal(one?.addedAt, "2026-03-02T10:00:00.000Z");
  });

  test("without the page's rows: kind from the category, no city or link", () => {
    const [one] = insightEntries([
      {
        id: "x",
        band: 4,
        name: "X",
        countryCode: null,
        region: null,
        primaryCategory: "unknown",
      },
    ]);
    assert.equal(one?.kind, null);
    assert.equal(one?.city, null);
    assert.equal(one?.href, null);
    assert.equal(one?.rank, 1);
  });
});

describe("shape", () => {
  test("five bands best first; Unrated only when something sits in it", () => {
    const rows = [entry({ band: 5 }), entry({ band: 1 }), entry({ band: 1 })];
    assert.deepEqual(
      shape(rows).map((r) => [r.band, r.count]),
      [
        [5, 1],
        [4, 0],
        [3, 0],
        [2, 0],
        [1, 2],
      ],
    );
    assert.equal(shape([...rows, entry({ band: 0, rank: null })]).length, 6);
  });
});

describe("rankedGroups", () => {
  test("a group of 3 is not ranked; 4 is, by top-two share", () => {
    const rows = [
      ...many(3, { kind: "Pub", band: 5 }),
      ...many(2, { kind: "Wine bar", band: 5 }),
      ...many(2, { kind: "Wine bar", band: 2 }),
      ...many(4, { kind: "Cafe", band: 4 }),
    ];
    const groups = rankedGroups(rows, "kind");
    assert.deepEqual(
      groups.map((g) => [g.name, g.percent, `${g.top} of ${g.total}`]),
      [
        ["Cafe", 100, "4 of 4"],
        ["Wine bar", 50, "2 of 4"],
      ],
    );
    assert.deepEqual(
      groups[1]?.mix.map((m) => m.count),
      [2, 0, 0, 2, 0],
    );
  });

  test("cities group by city", () => {
    const rows = many(4, { city: "Madison", band: 4 });
    assert.equal(rankedGroups(rows, "city")[0]?.name, "Madison");
    assert.equal(rankedGroups(rows, "kind").length, 0);
  });
});

describe("standouts", () => {
  test("the strongest group at 1.5x the list's share, top and bottom", () => {
    const rows = [
      // 7 of 12 cocktail bars in the top two bands
      ...many(7, { kind: "Cocktail bar", band: 5 }),
      ...many(5, { kind: "Cocktail bar", band: 3 }),
      // 6 of 10 in Chicago in the bottom band
      ...many(6, { city: "Chicago", band: 1 }),
      ...many(4, { city: "Chicago", band: 3 }),
      ...many(30, { band: 3 }),
      ...many(4, { band: 1 }),
    ];
    const found = standouts(rows);
    assert.deepEqual(
      found.map((s) => [s.end, s.facet, s.name, s.count, s.total]),
      [
        ["top", "kind", "Cocktail bar", 7, 12],
        ["bottom", "city", "Chicago", 6, 10],
      ],
    );
  });

  test("a group of 7 never stands out, however strong", () => {
    const rows = [
      ...many(7, { kind: "Pub", band: 5 }),
      ...many(20, { band: 3 }),
    ];
    assert.deepEqual(standouts(rows), []);
  });

  test("nothing at 1.5x the list's own share: no section", () => {
    // Half the list is in the top two bands; a group at 60% is only 1.2x.
    const rows = [
      ...many(6, { kind: "Pub", band: 5 }),
      ...many(4, { kind: "Pub", band: 3 }),
      ...many(14, { band: 5 }),
      ...many(16, { band: 3 }),
    ];
    assert.deepEqual(
      standouts(rows).filter((s) => s.end === "top"),
      [],
    );
  });
});

describe("topOfEachKind", () => {
  test("each kind's best rank, best first; unknown kinds left out", () => {
    const rows = [
      entry({ rank: 1, kind: "Coffee shop" }),
      entry({ rank: 2, kind: "Pub" }),
      entry({ rank: 3, kind: "Coffee shop" }),
      entry({ rank: 4, kind: null }),
      entry({ rank: 5, kind: "Brewery" }),
    ];
    assert.deepEqual(
      topOfEachKind(rows).map((e) => [e.rank, e.kind]),
      [
        [1, "Coffee shop"],
        [2, "Pub"],
        [5, "Brewery"],
      ],
    );
  });
});

describe("addedByMonth", () => {
  test("fewer than 3 months of adds: not drawn", () => {
    const rows = [
      entry({ addedAt: "2026-01-05T00:00:00.000Z" }),
      entry({ addedAt: "2026-02-05T00:00:00.000Z" }),
      entry({ addedAt: "2026-02-09T00:00:00.000Z" }),
    ];
    assert.equal(addedByMonth(rows), null);
  });

  test("twelve bars ending at the newest add, its range, the peak", () => {
    const rows = [
      entry({ addedAt: "2025-12-31T23:00:00.000Z" }),
      entry({ addedAt: "2026-06-01T00:00:00.000Z" }),
      entry({ addedAt: "2026-06-11T00:00:00.000Z" }),
      entry({ addedAt: "2026-11-30T00:00:00.000Z" }),
      entry({ addedAt: "2024-01-01T00:00:00.000Z" }),
    ];
    const added = addedByMonth(rows);
    assert.equal(added?.range, "Dec 2025 – Nov 2026");
    assert.equal(added?.months.length, 12);
    assert.equal(added?.months[0]?.label, "Dec");
    assert.deepEqual(
      added?.months.map((m) => m.count),
      [1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1],
    );
    assert.equal(added?.peak, 6);
  });
});
