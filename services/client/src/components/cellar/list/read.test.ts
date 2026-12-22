/**
 * F-4: a tile's style is words, never the stored enum.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { listBottleFromNode } from "./read";

const node = (beerStyle: string) =>
  ({
    count: 1,
    openCount: 0,
    bottleIds: ["b1"],
    match: null,
    lead: {
      id: "b1",
      item: {
        id: "i1",
        type: "BEER",
        name: "Hazy Afternoon",
        beerStyle,
        myReview: null,
      },
    },
  }) as never;

describe("listBottleFromNode", () => {
  test("style reads as words (F-4)", () => {
    assert.equal(listBottleFromNode("c1", node("PALE_ALE")).style, "Pale ale");
    // CELLAR-44: one display name, not the code's joined synonyms.
    assert.equal(
      listBottleFromNode("c1", node("PILSENER_PILSNER_PILS")).style,
      "Pilsner",
    );
    assert.equal(
      listBottleFromNode("c1", node("MOURVEDRE_MONASTRELL")).style,
      "Mourvèdre",
    );
    assert.equal(
      listBottleFromNode("c1", node("INDIA_PALE_ALE")).style,
      "India pale ale",
    );
  });
});

describe("HOME-14, FRESH-2", () => {
  test("a tile carries its open bottles and a wine's own style", () => {
    const tile = listBottleFromNode("c1", {
      ...(wine([{ id: "b1", openAt: "2026-12-20" }, { id: "b2" }]) as object),
      openCount: 2,
    } as never);
    assert.equal(tile.openCount, 2);
    assert.equal(tile.wineStyle, "Red");
    assert.equal(listBottleFromNode("c1", node("PALE_ALE")).wineStyle, null);
  });
});

/** Midday, so no zone's midnight moves the day. */
const NOW = Date.parse("2026-12-21T12:00:00Z");
const wine = (rows: Record<string, unknown>[]) =>
  ({
    count: rows.length,
    openCount: 0,
    match: null,
    bottleIds: rows.map((row) => row.id),
    bottleOpenAt: rows.map((row) => row.openAt ?? null),
    bottleEmptyAt: rows.map((row) => row.emptyAt ?? null),
    bottlePercentages: rows.map(() => 100),
    bottlePackagedOn: rows.map(() => null),
    bottleAcquiredOn: rows.map(() => null),
    bottleDrinkFrom: rows.map(() => null),
    bottleDrinkUntil: rows.map((row) => row.drinkUntil ?? null),
    bottleLocations: rows.map((row) => row.location ?? null),
    lead: {
      id: "b1",
      item: {
        id: "i1",
        type: "WINE",
        name: "Barolo",
        wineStyle: "RED",
        myReview: null,
      },
    },
  }) as never;

describe("CELLAR-9: when to drink it", () => {
  test("the owner's own date, due when it is within three months", () => {
    const tile = listBottleFromNode(
      "c1",
      wine([
        { id: "b1", drinkUntil: "2030-06-01", location: " Rack A " },
        { id: "b2", drinkUntil: "2027-01-15" },
      ]),
      NOW,
    );
    assert.equal(tile.drinkBy, "2027-01-15");
    assert.equal(tile.due, "soon");
    assert.equal(tile.bottles?.[0]?.location, "Rack A");
    assert.equal(tile.bottles?.[0]?.due, null);
  });

  test("an open bottle counts from its opening; a finished one is never due", () => {
    const opened = { openAt: "2026-11-01T00:00:00Z", drinkUntil: "2035-01-01" };
    const open = listBottleFromNode("c1", wine([{ id: "b1", ...opened }]), NOW);
    assert.equal(open.due, "past");
    assert.ok((open.drinkBy ?? "") < "2026-12-21", String(open.drinkBy));
    const done = listBottleFromNode(
      "c1",
      wine([{ id: "b1", ...opened, emptyAt: "2026-11-02T00:00:00Z" }]),
      NOW,
    );
    assert.deepEqual([done.drinkBy, done.due], [null, null]);
    // R-8: what bulk Finish leaves alone.
    assert.equal(done.bottles?.[0]?.finished, true);
    assert.equal(open.bottles?.[0]?.finished, false);
  });
});

describe("H-48: a spirit with no style of its own", () => {
  const spirit = (spiritStyle: string | null, spiritType: string | null) =>
    listBottleFromNode("c1", {
      ...(wine([{ id: "b1" }]) as object),
      lead: {
        id: "b1",
        item: {
          id: "i1",
          type: "SPIRIT",
          name: "Blanco",
          spiritStyle,
          spiritType,
          myReview: null,
        },
      },
    } as never).style;
  test("says its kind; its style wins when it has one; nothing stays nothing", () => {
    assert.equal(spirit(null, "TEQUILA"), "Tequila");
    assert.equal(spirit("BLANCO", "TEQUILA"), "Blanco");
    assert.equal(spirit(null, null), null);
  });
});
