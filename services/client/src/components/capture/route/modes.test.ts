/**
 * The mode row with the router on (decisions I, the tab rule N22 a): a
 * router-lit tab keeps sorting; a tapped tab stops it until Auto.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  initialModes,
  litTab,
  type ModeEvent,
  type ModeState,
  modesReducer,
} from "./modes";

const after = (
  events: readonly ModeEvent[],
  start: ModeState = initialModes({
    routing: true,
    mode: "bottle",
    explicit: false,
  }),
  routing = true,
): ModeState =>
  events.reduce((state, event) => modesReducer(state, event, routing), start);

describe("where the row opens", () => {
  test("with the router on, Auto leads and is lit (`scan`)", () => {
    const state = initialModes({
      routing: true,
      mode: "menu",
      explicit: false,
    });
    assert.equal(litTab(state), "auto");
    assert.equal(state.mode, "bottle");
    assert.equal(state.sorting, true);
  });

  test("an entry that asked for a mode opens on it, not sorting", () => {
    const state = initialModes({ routing: true, mode: "menu", explicit: true });
    assert.equal(litTab(state), "menu");
    assert.equal(state.sorting, false);
  });

  test("routing off is today's row: the remembered mode, nothing sorts (`routing-off`)", () => {
    const state = initialModes({
      routing: false,
      mode: "recipe",
      explicit: false,
    });
    assert.deepEqual(state, { mode: "recipe", sorting: false, routed: false });
  });
});

describe("the tab rule", () => {
  test("the router moving a photo lights that tab, and the next photo is still sorted", () => {
    const state = after([{ type: "routed", mode: "menu" }]);
    assert.equal(litTab(state), "menu");
    assert.equal(state.routed, true, "its tab wears the sparkle");
    assert.equal(state.sorting, true, "the shutter keeps routing");
  });

  test("a label found lights ✦ Label and keeps sorting (`to-label`)", () => {
    const state = after([{ type: "routed", mode: "bottle" }]);
    assert.equal(litTab(state), "bottle");
    assert.equal(state.routed, true);
    assert.equal(state.sorting, true);
  });

  test("the router can move on from a tab it lit", () => {
    const state = after([
      { type: "routed", mode: "menu" },
      { type: "routed", mode: "recipe" },
    ]);
    assert.equal(litTab(state), "recipe");
    assert.equal(state.sorting, true);
  });

  test("a tab the person taps stops the sorting", () => {
    const state = after([{ type: "pick", mode: "bottle" }]);
    assert.equal(litTab(state), "bottle");
    assert.equal(state.sorting, false);
    assert.equal(state.routed, false);
  });

  test("tapping a router-lit tab makes it the person's", () => {
    const state = after([
      { type: "routed", mode: "menu" },
      { type: "pick", mode: "menu" },
    ]);
    assert.deepEqual(state, { mode: "menu", sorting: false, routed: false });
  });

  test("once stopped, the router moves nothing until Auto", () => {
    const stopped = after([
      { type: "pick", mode: "bottle" },
      { type: "routed", mode: "menu" },
    ]);
    assert.equal(litTab(stopped), "bottle");
    const again = after([
      { type: "pick", mode: "bottle" },
      { type: "auto" },
      { type: "routed", mode: "menu" },
    ]);
    assert.equal(litTab(again), "menu");
    assert.equal(again.sorting, true);
  });

  test("a correction from a sheet is the person's: it stops the sorting", () => {
    const state = after([
      { type: "routed", mode: "menu" },
      { type: "corrected", mode: "bottle" },
    ]);
    assert.deepEqual(state, { mode: "bottle", sorting: false, routed: false });
  });

  test("with routing off, Auto and the router change nothing", () => {
    const start = initialModes({
      routing: false,
      mode: "bottle",
      explicit: false,
    });
    const state = after(
      [{ type: "auto" }, { type: "routed", mode: "menu" }],
      start,
      false,
    );
    assert.deepEqual(state, start);
  });
});
