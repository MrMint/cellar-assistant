/**
 * O-6, W-13: the map opens fitted to your places, located or not; with none
 * it opens on you, and it never waits forever for places that never come.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  holdLocationFlight,
  listViewReady,
  type OpeningFit,
  openingView,
} from "./opening-view";

describe("openingView", () => {
  test("your places win over your location", () => {
    assert.equal(openingView({ placeLink: false, ownCount: 3 }), "own");
  });
  test("with no places of yours, the map is on you", () => {
    assert.equal(openingView({ placeLink: false, ownCount: 0 }), "you");
  });
  test("a place's link opens on the place", () => {
    assert.equal(openingView({ placeLink: true, ownCount: 3 }), "place");
  });
});

describe("holdLocationFlight", () => {
  test("waits for your places, then stays off when there are some", () => {
    assert.equal(
      holdLocationFlight({ listLink: false, ownLoaded: false, ownCount: 0 }),
      true,
    );
    assert.equal(
      holdLocationFlight({ listLink: false, ownLoaded: true, ownCount: 2 }),
      true,
    );
  });
  test("flies to you when you have none", () => {
    assert.equal(
      holdLocationFlight({ listLink: false, ownLoaded: true, ownCount: 0 }),
      false,
    );
  });
  test("a list's link never flies to you", () => {
    assert.equal(
      holdLocationFlight({ listLink: true, ownLoaded: true, ownCount: 0 }),
      true,
    );
  });
});

describe("listViewReady (F-281)", () => {
  const start = { north: 1, south: 0, east: 1, west: 0 };
  const fitted = { north: 2, south: -1, east: 2, west: -1 };
  test("while your places are unknown or the fit is flying, the list waits", () => {
    assert.equal(listViewReady({ kind: "deciding" }, start), false);
    assert.equal(listViewReady({ kind: "flying" }, start), false);
  });
  test("landed, the view the map had before the fit is not the list's", () => {
    const fit: OpeningFit = { kind: "landed", from: start };
    assert.equal(listViewReady(fit, start), false);
    assert.equal(listViewReady(fit, fitted), true);
  });
  test("landed before any view was reported, the first view is the fitted one", () => {
    assert.equal(
      listViewReady({ kind: "landed", from: undefined }, undefined),
      false,
    );
    assert.equal(
      listViewReady({ kind: "landed", from: undefined }, fitted),
      true,
    );
  });
  test("no fit (a place link, no places of yours) or the wait ran out: ready on a view", () => {
    assert.equal(listViewReady({ kind: "done" }, start), true);
    assert.equal(listViewReady({ kind: "done" }, undefined), false);
  });
});
