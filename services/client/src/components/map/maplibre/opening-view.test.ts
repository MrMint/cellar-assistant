/**
 * O-6, W-13, L22: located, the map opens on you; not located, it opens fitted
 * to your places; a list's link opens on the list; and it never waits forever
 * for places that never come.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  holdLocationFlight,
  listViewReady,
  nearestZoom,
  type OpeningFit,
  openingView,
} from "./opening-view";

const base = { placeLink: false, listLink: false, located: false };

describe("openingView", () => {
  test("located, the map stays on you even with places elsewhere (L22)", () => {
    assert.equal(openingView({ ...base, located: true, ownCount: 3 }), "you");
  });
  test("not located, your places frame the first view", () => {
    assert.equal(openingView({ ...base, ownCount: 3 }), "own");
  });
  test("with no places of yours, the map is on you", () => {
    assert.equal(openingView({ ...base, ownCount: 0 }), "you");
  });
  test("a list's link opens on the list, located or not", () => {
    assert.equal(
      openingView({ ...base, listLink: true, located: true, ownCount: 3 }),
      "own",
    );
  });
  test("a place's link opens on the place", () => {
    assert.equal(
      openingView({ ...base, placeLink: true, located: true, ownCount: 3 }),
      "place",
    );
  });
});

describe("holdLocationFlight", () => {
  const hold = { listLink: false, located: false };
  test("not located: waits for your places, then stays off when there are some", () => {
    assert.equal(
      holdLocationFlight({ ...hold, ownLoaded: false, ownCount: 0 }),
      true,
    );
    assert.equal(
      holdLocationFlight({ ...hold, ownLoaded: true, ownCount: 2 }),
      true,
    );
  });
  test("flies to you when you have none", () => {
    assert.equal(
      holdLocationFlight({ ...hold, ownLoaded: true, ownCount: 0 }),
      false,
    );
  });
  test("located: flies to you without waiting for your places (L22)", () => {
    assert.equal(
      holdLocationFlight({
        ...hold,
        located: true,
        ownLoaded: false,
        ownCount: 0,
      }),
      false,
    );
    assert.equal(
      holdLocationFlight({
        ...hold,
        located: true,
        ownLoaded: true,
        ownCount: 5,
      }),
      false,
    );
  });
  test("a list's link never flies to you", () => {
    assert.equal(
      holdLocationFlight({
        listLink: true,
        located: true,
        ownLoaded: true,
        ownCount: 0,
      }),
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

describe("nearestZoom (MAP-6)", () => {
  const at = { latitude: 45, longitude: -93 };
  // One place every 0.005° (about 390 m) east of you.
  const points = Array.from({ length: 20 }, (_, i) => ({
    lng: -93 + (i + 1) * 0.005,
    lat: 45,
  }));

  test("opens wide enough to hold the eight nearest", () => {
    const zoom = nearestZoom({ at, points, halfPx: 160 });
    assert.ok(zoom < 14, String(zoom));
    // The world is 512 * 2^z px wide: the eighth place sits at the edge.
    const px = (0.04 / 360) * 512 * 2 ** zoom;
    assert.ok(Math.abs(px - 160) < 1, String(px));
  });

  test("stays the neighbourhood with places close by, or none in reach", () => {
    const close = points.map((p) => ({ ...p, lng: -93 + (p.lng + 93) / 100 }));
    assert.equal(nearestZoom({ at, points: close, halfPx: 160 }), 14);
    assert.equal(nearestZoom({ at, points: [], halfPx: 160 }), 14);
    const away = [{ lng: -89.4, lat: 43 }];
    assert.equal(nearestZoom({ at, points: away, halfPx: 160 }), 14);
  });
});
