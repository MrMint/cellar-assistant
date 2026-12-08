/**
 * Home's where-block rules (HOM-3): what "You're at" says, and what a pick
 * in the where sheet outweighs.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  cellarCountLine,
  cellarsAtoZ,
  distanceLine,
  PICK_TTL_MS,
  parseWherePick,
  placeAddHref,
  whereState,
} from "./where-pick";

const home = { id: "c-home", name: "Home Cellar", itemCount: 27 };
const bar = { id: "c-bar", name: "bar cart", itemCount: 40 };
const empty = { id: "c-empty", name: "Attic", itemCount: 0 };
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
      { kind: "unknown", fallback: bar },
    );
    assert.deepEqual(
      whereState({
        where: {},
        pick: { kind: "cellar", id: "c-friend", at: NOW },
        cellars,
      }),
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
      ["Attic", "bar cart", "Home Cellar"],
    );
  });

  test("counts and distances", () => {
    assert.equal(cellarCountLine(0), "Empty");
    assert.equal(cellarCountLine(1), "1 item");
    assert.equal(cellarCountLine(27), "27 items");
    assert.equal(distanceLine(35.4), "35 m");
    assert.equal(distanceLine(1240), "1.2 km");
  });

  test("Rate a drink here and Scan menu open Add at the place", () => {
    assert.equal(placeAddHref("p 1", "bottle"), "/add?mode=bottle&place=p+1");
    assert.equal(placeAddHref("p1", "menu"), "/add?mode=menu&place=p1");
  });
});
