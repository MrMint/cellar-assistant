/** Drink tonight's words, its three picks and what its title names. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  makerUnlessNamed,
  settled,
  spanWords,
  swapped,
  threePicks,
  tonightBadge,
  tonightLine,
  tonightScope,
  tonightWhy,
} from "./drink-tonight";

const none = {
  openDays: null,
  openLifeFromDays: null,
  openLifeUntilDays: null,
  until: null,
  untilSource: null,
  typicalFor: null,
  gotOn: null,
};
const TODAY = "2026-12-02";

describe("why, in words (the board's table)", () => {
  const open = (openDays: number, from = 1, until = 3) =>
    tonightWhy(
      {
        ...none,
        reason: "OPEN",
        openDays,
        openLifeFromDays: from,
        openLifeUntilDays: until,
      },
      TODAY,
    );

  test("open", () => {
    assert.equal(open(4, 3, 5), "Open for 4 days, best within 3 to 5");
    assert.equal(open(1), "Open since yesterday, best within 1 to 3");
    assert.equal(open(0), "Opened today, best within 1 to 3");
  });

  test("closing: your date, and the usual one with the kind it is for", () => {
    const closing = { ...none, reason: "CLOSING" as const };
    assert.equal(
      tonightWhy(
        { ...closing, until: "2027-01-16", untilSource: "USER" },
        TODAY,
      ),
      "Drink by Jan 16, the date you set",
    );
    for (const kind of ["beer", "IPA"]) {
      assert.equal(
        tonightWhy(
          {
            ...closing,
            until: "2026-12-04",
            untilSource: "TYPICAL",
            typicalFor: kind,
          },
          TODAY,
        ),
        `Usually best by Dec 4 for ${kind}`,
      );
    }
  });

  test("top rated: how long you have had it", () => {
    assert.equal(
      tonightWhy({ ...none, reason: "RATED", gotOn: "2024-12-30" }, TODAY),
      "Top rated, and yours for almost 2 years",
    );
    assert.deepEqual([0, 7, 20, 200, 360, 366, 420, 1000].map(spanWords), [
      "less than a week",
      "a week",
      "2 weeks",
      "7 months",
      "a year",
      "a year",
      "over a year",
      "almost 3 years",
    ]);
  });

  test("the badge says only what decides the evening", () => {
    assert.equal(tonightBadge(1, null), null);
    assert.equal(tonightBadge(1, 40), "Open · 40%");
    assert.equal(tonightBadge(2, null), "1 of 2");
    assert.equal(tonightBadge(2, 40), "1 of 2 · Open · 40%");
  });

  test("the row's line", () => {
    assert.deepEqual([3, 1, 0].map(tonightLine), [
      "Drink tonight, and 2 more",
      "Drink tonight",
      "All skipped until tomorrow",
    ]);
  });

  test("a maker is named only when the drink's name leaves it out", () => {
    assert.equal(makerUnlessNamed("Saison Dupont", "Brasserie Dupont"), null);
    assert.equal(
      makerUnlessNamed("Carpano Antica Formula", "Fratelli Branca"),
      "Fratelli Branca",
    );
    // "Brewing" is every brewery's.
    assert.equal(
      makerUnlessNamed("Brewing Up", "Surly Brewing"),
      "Surly Brewing",
    );
  });
});

type P = Parameters<typeof threePicks>[0][number];
const p = (
  itemId: string,
  reason: P["reason"],
  type: P["type"] = "WINE",
): P => ({ itemId, reason, type });
const ids = (picks: readonly P[]) => picks.map(({ itemId }) => itemId);

const list = [
  p("o1", "OPEN"),
  p("o2", "OPEN", "BEER"),
  p("c1", "CLOSING", "BEER"),
  p("c2", "CLOSING"),
  p("r1", "RATED"),
  p("r2", "RATED", "SPIRIT"),
];

describe("which three", () => {
  test("one of each reason, in turn", () => {
    assert.deepEqual(ids(threePicks(list)), ["o1", "c1", "r1"]);
  });

  test("a reason with none left gives way to the next", () => {
    assert.deepEqual(ids(threePicks(list.slice(2))), ["c1", "c2", "r1"]);
    assert.deepEqual(ids(threePicks([p("r1", "RATED")])), ["r1"]);
    assert.deepEqual(threePicks([]), []);
  });

  test("two of a kind want another kind third, from any reason", () => {
    const wines = [
      p("o1", "OPEN"),
      p("c1", "CLOSING"),
      p("r1", "RATED"),
      p("r2", "RATED", "SPIRIT"),
    ];
    assert.deepEqual(ids(threePicks(wines)), ["o1", "c1", "r2"]);
    assert.deepEqual(ids(threePicks(wines.slice(0, 3))), ["o1", "c1", "r1"]);
  });

  test("Not tonight: the others stay, and the slot takes the same reason", () => {
    const picks = threePicks(list);
    assert.deepEqual(ids(swapped(list, picks, 0)), ["o2", "c1", "r1"]);
    assert.deepEqual(ids(swapped(list, picks, 1)), ["o1", "r2", "r1"]);
  });

  test("Not tonight with nothing left takes the slot away", () => {
    const two = [p("o1", "OPEN"), p("c1", "CLOSING")];
    assert.deepEqual(ids(swapped(two, two, 0)), ["c1"]);
  });

  test("a fresh read keeps what is up in its place, and fills the rest", () => {
    assert.deepEqual(
      ids(
        settled(list, [p("r1", "RATED"), p("x", "CLOSING"), p("o1", "OPEN")]),
      ),
      ["r1", "c1", "o1"],
    );
    assert.deepEqual(ids(settled(list, [])), ["o1", "c1", "r1"]);
    assert.deepEqual(settled([], threePicks(list)), []);
  });
});

describe("the title at a cellar", () => {
  const at = (id: string) => ({
    id,
    name: id,
    location: { lat: 0, lng: 0 },
  });
  const home = { id: "home", name: "Home Cellar", place: at("House") };
  const bar = { id: "bar", name: "Bar Cart", place: at("House") };
  const lake = { id: "lake", name: "Lake House Fridge", place: null };
  const all = { name: null, single: false };

  test("named only when it leaves some of your cellars out", () => {
    assert.deepEqual(tonightScope([home, bar, lake], null), all);
    assert.deepEqual(tonightScope(null, "home"), all);
    assert.deepEqual(tonightScope([home, bar], "home"), all);
    assert.deepEqual(tonightScope([lake], "lake"), all);
    assert.deepEqual(tonightScope([home, bar, lake], "home"), {
      name: "House",
      single: false,
    });
    assert.deepEqual(tonightScope([home, bar, lake], "lake"), {
      name: "Lake House Fridge",
      single: true,
    });
  });
});
