/**
 * O-6, W-13: the map opens fitted to your places, located or not; with none
 * it opens on you, and it never waits forever for places that never come.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { holdLocationFlight, openingView } from "./opening-view";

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
