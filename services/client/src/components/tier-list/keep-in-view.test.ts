/**
 * F-214 (V3-5): the picked row's scroll after a move or Undo lands it clear
 * of the sticky band head and the dock.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { KEEP_IN_VIEW_GAP, revealDelta } from "./keep-in-view";

/** The clear part of a 390×844 scroller: under the band head, over the dock. */
const VIEW = { top: 100, bottom: 640 };
const GAP = KEEP_IN_VIEW_GAP;

describe("revealDelta", () => {
  test("a row already clear of both stays put", () => {
    assert.equal(revealDelta({ top: 300, bottom: 364 }, VIEW), 0);
  });

  test("a row half under the band head scrolls up to sit just below it", () => {
    assert.equal(revealDelta({ top: 70, bottom: 134 }, VIEW), 70 - 100 - GAP);
  });

  test("a row above the screen comes back down into view", () => {
    assert.equal(
      revealDelta({ top: -900, bottom: -836 }, VIEW),
      -900 - 100 - GAP,
    );
  });

  test("a row behind the dock or below the screen scrolls up into view", () => {
    assert.equal(revealDelta({ top: 600, bottom: 664 }, VIEW), 664 - 640 + GAP);
    assert.equal(
      revealDelta({ top: 2000, bottom: 2064 }, VIEW),
      2064 - 640 + GAP,
    );
  });

  test("a row taller than the view lines up with its top", () => {
    assert.equal(
      revealDelta({ top: 400, bottom: 1400 }, VIEW),
      400 - 100 - GAP,
    );
  });
});
