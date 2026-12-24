import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ToFinishSummary } from "@/lib/api/to-finish";
import {
  addWords,
  catalogWords,
  chipsOf,
  chosenCount,
  chosenTitle,
  groupReady,
  readyFacts,
  readyTitle,
  setWords,
  takesKind,
} from "./finish-many";
import { type Draft, rowOf, sureKind } from "./needs";

const draft = (over: Partial<Draft> = {}): Draft => ({
  id: "d1",
  itemType: "WINE",
  cellarId: "home",
  displayName: "Hillside",
  displayMaker: null,
  draftFields: { name: "Hillside" },
  confirmedFields: [],
  vintageAnswer: "UNANSWERED",
  imageId: null,
  ...over,
});
const summary = (over: Partial<ToFinishSummary> = {}): ToFinishSummary => ({
  total: 240,
  readyDrinks: 171,
  readyBottles: 402,
  newDrinks: 171,
  cellars: [],
  needs: [],
  ...over,
});

describe("the chips", () => {
  test("most first; a failed photo counts under No name; none is no chip", () => {
    const chips = chipsOf([
      { need: "PHOTO", count: 2 },
      { need: "NO_NAME", count: 5 },
      { need: "NO_YEAR", count: 22 },
      { need: "NO_KIND", count: 0 },
    ]);
    assert.deepEqual(
      chips.map(({ word, count, pick }) => [word, count, pick]),
      [
        ["No year", 22, "year"],
        ["No name", 7, null],
      ],
    );
    assert.deepEqual(chips[1]?.needs, ["PHOTO", "NO_NAME"]);
  });
});

describe("the panel", () => {
  test("says what is new to the catalog", () => {
    assert.equal(readyTitle(summary()), "171 new drinks");
    assert.equal(
      catalogWords(summary()),
      "Added to the catalog everyone shares",
    );
    const some = summary({ newDrinks: 12 });
    assert.equal(readyTitle(some), "171 drinks");
    assert.equal(catalogWords(some), "12 new to the catalog everyone shares");
    assert.equal(catalogWords(summary({ newDrinks: 0 })), null);
  });

  test("the button says bottles, or drinks where none goes in a cellar", () => {
    assert.equal(addWords({ drinks: 171, bottles: 402 }), "Add 402 bottles");
    assert.equal(addWords({ drinks: 1, bottles: 1 }), "Add 1 bottle");
    assert.equal(addWords({ drinks: 3, bottles: 0 }), "Add 3 drinks");
  });

  test("what is cleared comes off the server's own numbers", () => {
    const count = chosenCount(summary(), [
      draft({ quantity: 12 }),
      draft({ id: "d2", cellarId: null, quantity: 3 }),
    ]);
    assert.deepEqual(count, { drinks: 169, bottles: 390 });
    assert.equal(chosenTitle(169, 171), "169 of 171 drinks");
    assert.equal(chosenTitle(171, 171), "171 drinks");
  });
});

describe("R-603: coffee and tea come in bags", () => {
  const coffee = draft({ itemType: "COFFEE", quantity: 2 });
  const tea = draft({ id: "tea", itemType: "TEA" });
  const wine = draft({ id: "wine" });
  const said = (ready: Draft[], readyDrinks = ready.length) =>
    addWords(chosenCount(summary({ readyDrinks, readyBottles: 3 }), [], ready));

  test("the button says bags when all it adds are", () => {
    assert.equal(said([coffee, tea]), "Add 3 bags");
  });
  test("bottles when kinds are mixed, or not all are known here", () => {
    assert.equal(said([coffee, wine]), "Add 3 bottles");
    assert.equal(said([coffee, tea], 9), "Add 3 bottles");
    assert.equal(said([], 0), "Add 3 bottles");
  });
  test("a cleared one doesn't count", () => {
    const count = chosenCount(
      summary({ readyDrinks: 2, readyBottles: 3 }),
      [wine],
      [coffee, wine],
    );
    assert.equal(addWords(count), "Add 2 bags");
  });
  test("so does its row", () => {
    assert.match(readyFacts(coffee), /^2 bags/);
  });
});

describe("the chooser", () => {
  test("groups by cellar in the panel's order, no cellar last", () => {
    const groups = groupReady(
      [
        draft({ id: "a", cellarId: null }),
        draft({ id: "b", cellarId: "lake" }),
        draft({ id: "c" }),
      ],
      [
        { id: "home", name: "Home Cellar" },
        { id: "lake", name: "Lake House" },
      ],
    );
    assert.deepEqual(
      groups.map(({ name, drafts }) => [name, drafts.length]),
      [
        ["Home Cellar", 1],
        ["Lake House", 1],
        ["Just the catalog", 1],
      ],
    );
  });

  test("a row says its bottles, year, style and maker", () => {
    assert.equal(
      readyFacts(
        draft({
          quantity: 6,
          vintageAnswer: "NON_VINTAGE",
          displayMaker: "Bodega Norte",
        }),
      ),
      "6 bottles · No vintage · Bodega Norte",
    );
  });
});

describe("a kind for many (F3)", () => {
  test("R-570: a wine somebody picked is sure, and says No style", () => {
    const picked = draft({ need: "NO_KIND", kindUnknown: false });
    const none = draft({ id: "none", need: "NO_KIND", kindUnknown: true });
    assert.equal(sureKind(picked), "WINE");
    assert.equal(sureKind(none), null);
    assert.deepEqual(takesKind([picked, none], "BEER"), [none]);
    const row = rowOf(picked);
    assert.equal(row.status, "No style");
    assert.match(row.detail, /^Wine/);
    assert.equal(rowOf(none).status, "No kind");
    const word = (...held: Draft[]) =>
      chipsOf([{ need: "NO_KIND", count: held.length }], held)[0]?.word;
    assert.equal(word(picked), "No style");
    assert.equal(word(picked, none), "No kind");
  });

  test("a drink of another kind isn't sent; a wine may be no kind at all", () => {
    const gin = draft({ id: "gin", itemType: "SPIRIT" });
    const wine = draft({ id: "wine" });
    const unknown = draft({
      id: "none",
      itemType: "SPIRIT",
      reason: "UNKNOWN_KIND",
    });
    assert.equal(sureKind(gin), "SPIRIT");
    assert.equal(sureKind(wine), null);
    assert.deepEqual(
      takesKind([gin, wine, unknown], "BEER").map(({ id }) => id),
      ["wine", "none"],
    );
  });

  test("the toast says how many weren't changed", () => {
    assert.equal(setWords(22, 22, "No vintage"), "22 set to No vintage");
    assert.equal(setWords(2, 3, "Beer"), "2 set to Beer. 1 wasn’t changed.");
    assert.equal(setWords(0, 3, "Beer"), "None were changed");
  });
});
