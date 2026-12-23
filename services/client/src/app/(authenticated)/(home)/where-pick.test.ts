/**
 * Home's where-block rules (HOM-3): what "You're at" says, and what a pick
 * in the where sheet outweighs.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { writableCellars } from "@/components/capture/where";
import * as wherePick from "./where-pick";
import {
  cellarCountLine,
  cellarsAtoZ,
  PICK_TTL_MS,
  parseWherePick,
  placeAddHref,
  placeFactsLine,
  whereState,
} from "./where-pick";

const cellar = (
  id: string,
  name: string,
  itemCount: number,
  extra: { home?: boolean } = {},
) => ({
  id,
  name,
  itemCount,
  noun: "bottles" as const,
  with: [] as string[],
  home: extra.home ?? false,
});
const home = cellar("c-home", "Home Cellar", 27, { home: true });
const bar = cellar("c-bar", "bar cart with a very long name", 40);
const empty = cellar("c-empty", "Attic", 0);
const cellars = [home, bar, empty];
const NOW = 1_800_000_000_000;

describe("parseWherePick", () => {
  test("a fresh cellar or place pick reads back", () => {
    assert.deepEqual(
      parseWherePick(
        JSON.stringify({ kind: "cellar", id: "c-home", at: NOW - 1 }),
        NOW,
      ),
      { kind: "cellar", id: "c-home", at: NOW - 1 },
    );
    assert.deepEqual(
      parseWherePick(
        JSON.stringify({ kind: "place", id: "p1", name: "Corner", at: NOW }),
        NOW,
      ),
      { kind: "place", id: "p1", name: "Corner", at: NOW },
    );
  });

  test("stale, future, junk or half a pick is no pick", () => {
    const stale = { kind: "cellar", id: "c", at: NOW - PICK_TTL_MS - 1 };
    assert.equal(parseWherePick(JSON.stringify(stale), NOW), undefined);
    const future = { kind: "cellar", id: "c", at: NOW + 1000 };
    assert.equal(parseWherePick(JSON.stringify(future), NOW), undefined);
    assert.equal(parseWherePick("{not json", NOW), undefined);
    assert.equal(parseWherePick(null, NOW), undefined);
    const nameless = { kind: "place", id: "p", at: NOW };
    assert.equal(parseWherePick(JSON.stringify(nameless), NOW), undefined);
    const odd = { kind: "planet", id: "p", at: NOW };
    assert.equal(parseWherePick(JSON.stringify(odd), NOW), undefined);
  });
});

describe("whereState", () => {
  test("the cellar MC-where names, when it is one of yours", () => {
    assert.deepEqual(
      whereState({ where: { cellarId: "c-home" }, pick: undefined, cellars }),
      { kind: "cellar", cellar: home },
    );
  });

  test("a place you are at outweighs the last cellar", () => {
    const place = { id: "p1", name: "Corner" };
    assert.deepEqual(
      whereState({
        where: { cellarId: "c-home", place },
        pick: undefined,
        cellars,
      }),
      { kind: "place", place },
    );
  });

  test("a pick outweighs both guesses, a cellar pick included", () => {
    const place = { id: "p1", name: "Corner" };
    assert.deepEqual(
      whereState({
        where: { cellarId: "c-home", place },
        pick: { kind: "cellar", id: "c-bar", at: NOW },
        cellars,
      }),
      { kind: "cellar", cellar: bar },
    );
    assert.deepEqual(
      whereState({
        where: { cellarId: "c-home" },
        pick: { kind: "place", id: "p2", name: "Bakery", at: NOW },
        cellars,
      }),
      { kind: "place", place: { id: "p2", name: "Bakery" } },
    );
  });

  test("someone else's cellar id is never drawn as yours", () => {
    assert.deepEqual(
      whereState({ where: { cellarId: "c-friend" }, pick: undefined, cellars }),
      { kind: "unknown", fallback: home },
    );
    assert.deepEqual(
      whereState({
        where: {},
        pick: { kind: "cellar", id: "c-friend", at: NOW },
        cellars,
      }),
      { kind: "unknown", fallback: home },
    );
  });

  test("Where are you?'s guess is the home cellar, not the biggest (FI1-9)", () => {
    const state = whereState({ where: {}, pick: undefined, cellars });
    assert.deepEqual(state, { kind: "unknown", fallback: home });
    // No home cellar among them (only co-owned ones): the first one kept.
    assert.deepEqual(
      whereState({ where: {}, pick: undefined, cellars: [bar, empty] }),
      { kind: "unknown", fallback: bar },
    );
  });

  test("nothing known and no cellars: Where are you? with no guess", () => {
    assert.deepEqual(whereState({ where: {}, pick: undefined, cellars: [] }), {
      kind: "unknown",
      fallback: null,
    });
  });
});

describe("the sheet's words", () => {
  test("cellars A to Z, case aside", () => {
    assert.deepEqual(
      cellarsAtoZ(cellars).map((cellar) => cellar.name),
      ["Attic", "bar cart with a very long name", "Home Cellar"],
    );
  });

  test("counts and distances", () => {
    const line = (
      itemCount: number,
      noun: "bottles" | "bags",
      people: string[] = [],
    ) => cellarCountLine({ itemCount, noun, with: people });
    assert.equal(line(0, "bottles"), "Empty");
    assert.equal(line(1, "bottles"), "1 bottle");
    assert.equal(line(27, "bottles"), "27 bottles");
    // A cellar with no noun of its own is counted in bottles too (L8, H-89).
    assert.equal(cellarCountLine({ itemCount: 27 }), "27 bottles");
    assert.equal(cellarCountLine({ itemCount: 1 }), "1 bottle");
    // Home Cellar shows its count as the others do.
    const [home] = writableCellars(
      [
        {
          id: "c-home",
          name: "Home Cellar",
          itemCount: 27,
          itemCounts: { wine: 20, beer: 7 },
          createdById: "u-1",
          coOwnerIds: [],
        } as unknown as Parameters<typeof writableCellars>[0][number],
      ],
      "u-1",
    );
    assert.equal(home?.home, true);
    assert.equal(home && cellarCountLine(home), "27 bottles");
    // FI1-13: the cellar's own noun, and who keeps it with you.
    assert.equal(line(6, "bottles"), "6 bottles");
    assert.equal(line(1, "bags"), "1 bag");
    assert.equal(line(12, "bottles", ["Sam"]), "12 bottles · With Sam");
    assert.equal(line(0, "bags", ["Sam", "Alex"]), "Empty · With Sam and Alex");
    assert.equal(
      line(3, "bottles", ["Sam", "Alex", "Kim"]),
      "3 bottles · With Sam and 2 more",
    );
  });

  test("the place block's line: kind, city, rank (FI1-1)", () => {
    assert.equal(
      placeFactsLine({ kind: "Cocktail bar", city: "Madison", rank: null }),
      "Cocktail bar · Madison · Not ranked",
    );
    assert.equal(
      placeFactsLine({ kind: "Brewery", city: null, rank: 48 }),
      "Brewery · #48",
    );
  });

  test("Rate a drink here and Scan menu open Add at the place", () => {
    assert.equal(
      placeAddHref("p 1", "bottle"),
      "/add?mode=bottle&place=p+1&at=page",
    );
    assert.equal(placeAddHref("p1", "menu"), "/add?mode=menu&place=p1");
  });
});

describe("where-pick keeps no dead formatter (F-177)", () => {
  test("distanceLine is gone: WhereBlock writes distances through the Units formatters", () => {
    assert.equal("distanceLine" in wherePick, false);
  });
});
