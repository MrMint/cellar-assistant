/**
 * The item page's bottle block (RA-14): the status, the rows and their one
 * act each, and the cellar rows, state by state as Cellars-Bottles and
 * Cellars-Pour draw them.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addedAt,
  type BlockBottle,
  blockNoun,
  bottleBlock,
  gaugeCells,
} from "./bottle-state";

const sealed = (id: string, cellarId = "c-1"): BlockBottle => ({
  id,
  cellarId,
  cellarName: cellarId === "c-1" ? "Home" : "Garage",
  openAt: null,
  emptyAt: null,
  percentageRemaining: 100,
});
const opened = (id: string, level = 70): BlockBottle => ({
  ...sealed(id),
  openAt: "2026-12-02T18:00:00Z",
  percentageRemaining: level,
});
const finished = (id: string): BlockBottle => ({
  ...sealed(id),
  openAt: "2026-11-30T18:00:00Z",
  emptyAt: "2026-12-01T18:00:00Z",
  percentageRemaining: 0,
});

describe("the status line (ITM-25, ITM-32)", () => {
  test("an open bottle's status is its level alone, never Open · …", () => {
    const block = bottleBlock("WINE", [opened("b-1"), sealed("b-2")]);
    assert.equal(block.status, "70% left");
    assert.equal(block.level, 70);
    assert.equal(block.lead?.id, "b-1");
  });

  test("sealed bottles are counted: Sealed, 2 sealed", () => {
    assert.equal(bottleBlock("WINE", [sealed("b-1")]).status, "Sealed");
    const two = bottleBlock("WINE", [sealed("b-1"), sealed("b-2")]);
    assert.equal(two.status, "2 sealed");
    assert.equal(two.level, null, "no gauge while nothing is open");
  });

  test("none: No beers, no rows, no cellar rows (ITM-37, ITM-38)", () => {
    const block = bottleBlock("BEER", []);
    assert.equal(block.status, "No beers");
    assert.deepEqual(block.rows, []);
    assert.deepEqual(block.cellars, []);
    assert.equal(block.lead, null);
  });

  test("the finished bottle the URL names does not lead: the live one does", () => {
    const block = bottleBlock("WINE", [finished("b-9"), opened("b-1")]);
    assert.equal(block.status, "70% left");
    assert.equal(block.lead?.id, "b-1");
  });

  test("only a finished bottle: Finished, nothing to log from", () => {
    const block = bottleBlock("WINE", [finished("b-9")]);
    assert.equal(block.status, "Finished");
    assert.equal(block.lead, null);
  });
});

describe("Finished it? (ITM-28)", () => {
  test("an open lead at 0% asks in the status", () => {
    const block = bottleBlock("WINE", [opened("b-1", 0), sealed("b-2")]);
    assert.equal(block.status, "Finished it?");
    assert.equal(block.asking, true);
    assert.equal(block.rows[0]?.act, null, "no Pour… at 0%");
  });

  test("Not yet leaves it at 0% left", () => {
    const block = bottleBlock("WINE", [opened("b-1", 0)], { notYet: true });
    assert.equal(block.status, "0% left");
    assert.equal(block.asking, false);
  });
});

describe("rows and their one act (ITM-2, ITM-3, ITM-29)", () => {
  test("identical sealed bottles share a row, which offers Open one", () => {
    const block = bottleBlock("WINE", [sealed("b-1"), sealed("b-2")]);
    assert.equal(block.rows.length, 1);
    assert.equal(block.rows[0]?.title, "2 bottles");
    assert.equal(block.rows[0]?.note, "Sealed");
    assert.equal(block.rows[0]?.act, "open");
  });

  test("a sealed bottle never offers Pour…", () => {
    const block = bottleBlock("WINE", [sealed("b-1")]);
    assert.notEqual(block.rows[0]?.act, "pour");
  });

  test("with a bottle open, the open row pours and a sealed one can still be opened (ITEM-28)", () => {
    const block = bottleBlock("WINE", [opened("b-1"), sealed("b-2")]);
    assert.deepEqual(
      block.rows.map((row) => [row.title, row.act]),
      [
        ["Bottle 1", "pour"],
        ["Bottle 2", "open"],
      ],
    );
    assert.equal(block.rows[0]?.date?.label, "Opened");
  });

  test("an open beer is Open with no level, and its row finishes it (ITEM-6)", () => {
    const block = bottleBlock("BEER", [opened("b-1", 100)]);
    assert.equal(block.status, "Open");
    assert.equal(block.level, null);
    assert.equal(block.rows[0]?.title, "This beer");
    assert.equal(block.rows[0]?.act, "finish");
  });

  test("several rows are told apart by place, else by number (CELLAR-36)", () => {
    const at = (id: string, location: string | null): BlockBottle => ({
      ...sealed(id),
      location,
    });
    const block = bottleBlock("WINE", [
      at("b-1", "Rack C"),
      at("b-2", "Rack D"),
      at("b-3", null),
    ]);
    assert.deepEqual(
      block.rows.map((row) => [row.title, row.titleIsPlace]),
      [
        ["Rack C", true],
        ["Rack D", true],
        ["Bottle 3", false],
      ],
    );
  });

  test("on someone else's page yours is Your bottle (ITEM-30)", () => {
    const block = bottleBlock("WINE", [sealed("b-1")], { visiting: true });
    assert.equal(block.rows[0]?.title, "Your bottle");
  });

  test("the date the person set is the Added date, not the record's (CELLAR-39)", () => {
    assert.equal(
      addedAt({ acquiredOn: "2020-05-01", createdAt: "2026-12-08T09:00:00Z" }),
      "2020-05-01T12:00:00Z",
    );
    assert.equal(
      addedAt({ acquiredOn: null, createdAt: "2026-12-08T09:00:00Z" }),
      "2026-12-08T09:00:00Z",
    );
  });

  test("a finished bottle stays as a row with Put back", () => {
    const block = bottleBlock("WINE", [opened("b-1"), finished("b-9")]);
    const row = block.rows.find((r) => r.kind === "finished");
    assert.equal(row?.act, "putBack");
    assert.equal(row?.date?.label, "Finished");
  });

  test("a bottle added today is its own row, not under the oldest's date (F-205)", () => {
    const added = (id: string, createdAt: string): BlockBottle => ({
      ...sealed(id),
      createdAt,
    });
    const block = bottleBlock("WINE", [
      added("b-1", "2025-10-08T18:00:00Z"),
      added("b-2", "2025-10-08T19:00:00Z"),
      added("b-3", "2026-12-08T09:00:00Z"),
    ]);
    assert.deepEqual(
      block.rows.map((row) => [row.title, row.bottles[0]?.id, row.act]),
      [
        ["2 bottles", "b-1", "open"],
        ["Bottle 2", "b-3", null],
      ],
    );
    assert.equal(block.status, "3 sealed");
  });

  test("sealed bottles in two cellars are two rows that name their cellar", () => {
    const block = bottleBlock("WINE", [sealed("b-1"), sealed("b-2", "c-2")]);
    assert.deepEqual(
      block.rows.map((row) => row.note),
      ["Sealed · Home", "Sealed · Garage"],
    );
  });
});

describe("cellar rows", () => {
  test("each cellar counts this item's bottles still in it, in the type's noun", () => {
    const block = bottleBlock("TEA", [
      opened("b-1"),
      sealed("b-2"),
      sealed("b-3", "c-2"),
      finished("b-9"),
    ]);
    assert.deepEqual(block.cellars, [
      { id: "c-1", name: "Home", count: "2 bags" },
      { id: "c-2", name: "Garage", count: "1 bag" },
    ]);
  });
});

describe("nouns (ITM-64)", () => {
  test("tea is a bag, beer a beer, wine a bottle", () => {
    assert.equal(blockNoun("TEA").one, "bag");
    assert.equal(blockNoun("BEER").many, "beers");
    assert.equal(blockNoun("WINE").one, "bottle");
  });
});

describe("the ten-cell gauge", () => {
  test("70% lights seven; a drop lights one; empty lights none", () => {
    assert.equal(gaugeCells(70), 7);
    assert.equal(gaugeCells(3), 1);
    assert.equal(gaugeCells(0), 0);
    assert.equal(gaugeCells(100), 10);
  });
});
