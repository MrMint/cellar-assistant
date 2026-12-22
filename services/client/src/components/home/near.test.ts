/**
 * Home's Near rows (H5-29): the band and rank `nearbyPlaces` carries become a
 * rank tile only together, and a band outside 1–5 is no band.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  nearOrigin,
  nearPlacesFromNodes,
  nearRowWords,
  nearView,
} from "./near";

type Node = Parameters<typeof nearPlacesFromNodes>[0][number];

const node = (band: number | null, rank: number | null): Node =>
  ({
    __typename: "NearbyPlace",
    distanceMeters: 35,
    band,
    rank,
    place: {
      __typename: "Place",
      id: "p1",
      name: "Corner Bar",
      primaryCategory: "cocktail_bar",
      rating: null,
      priceLevel: null,
      location: { __typename: "LngLat", lng: 1, lat: 2 },
      enrichment: null,
      photos: { edges: [] },
    },
  }) as unknown as Node;

describe("nearPlacesFromNodes", () => {
  test("band and rank together make a ranked row", () => {
    const [place] = nearPlacesFromNodes([node(5, 1)]);
    assert.equal(place?.rank, 1);
    assert.equal(place?.band, 5);
  });

  test("a rank without a band, a band without a rank, or band 0 is unranked", () => {
    for (const [band, rank] of [
      [null, 3],
      [4, null],
      [0, 2],
      [7, 2],
    ] as const) {
      const [place] = nearPlacesFromNodes([node(band, rank)]);
      assert.deepEqual([place?.band, place?.rank], [null, null]);
      assert.match(
        place === undefined ? "" : nearRowWords(place).meta,
        /Not ranked$/,
      );
    }
  });
});

describe("nearView (F-182, RV1-5; Landing `bar`, `near`)", () => {
  const here = { lat: 43.07, lng: -89.4 };
  // p0 stands where you stand; p1 is about 800 m east.
  const places = [
    { id: "p0", name: "Corner Bar", coordinates: [-89.4, 43.07] as const },
    { id: "p1", name: "Tea House", coordinates: [-89.39, 43.07] as const },
  ];

  test("at a place: Near <place>, in the at-place slot, without that place", () => {
    const view = nearView({ places, point: here });
    assert.equal(view.slot, "at-place");
    assert.equal(view.title, "Near Corner Bar");
    assert.deepEqual(
      view.places.map((place) => place.id),
      ["p1"],
    );
  });

  test("MC-where's place wins, and is left out too", () => {
    const view = nearView({
      places,
      point: { lat: 43.07, lng: -89.39 },
      wherePlace: { id: "p0", name: "Corner Bar" },
    });
    assert.equal(view.slot, "at-place");
    assert.equal(view.title, "Near Corner Bar");
    assert.deepEqual(
      view.places.map((place) => place.id),
      ["p1"],
    );
  });

  test("not at a place: Near <cellar> when MC-where names one, after Open", () => {
    const far = { lat: 43.2, lng: -89.4 };
    const view = nearView({
      places,
      point: far,
      whereCellarName: "Home Cellar",
    });
    assert.equal(view.slot, "after-open");
    assert.equal(view.title, "Near Home Cellar");
    assert.equal(view.places.length, 2);
  });

  test("R-19: Not at a place, picked: Near you, and the place is a row", () => {
    const view = nearView({
      places,
      point: here,
      nowhere: true,
      whereCellarName: "Home Cellar",
    });
    assert.deepEqual([view.slot, view.title], ["after-open", "Near you"]);
    assert.deepEqual(
      view.places.map((place) => place.id),
      ["p0", "p1"],
    );
  });

  test("R-19: read around a cellar's place, it is still Near <cellar>", () => {
    const view = nearView({
      places,
      point: here,
      nowhere: true,
      whereCellarName: "Home Cellar",
      cellarPlaceId: "p0",
    });
    assert.equal(view.title, "Near Home Cellar");
    assert.deepEqual(
      view.places.map((place) => place.id),
      ["p1"],
    );
  });

  test("not at a place, no cellar: Near you", () => {
    const view = nearView({ places, point: { lat: 43.2, lng: -89.4 } });
    assert.deepEqual([view.slot, view.title], ["after-open", "Near you"]);
  });
});

describe("Near <cellar> from Cellar.place (F-59, H5C-homea-1, FR-28)", () => {
  const cellar = {
    name: "Home Cellar",
    place: { id: "p0", location: { lat: 43.07, lng: -89.4 } },
  };

  test("your location wins: the cellar's place is not read", () => {
    const live = { lat: 1, lng: 2 };
    assert.deepEqual(nearOrigin({ live, cellar }), {
      point: live,
      cellarPlaceId: null,
    });
  });

  test("a chosen place wins over both: Near <place> is measured from it (HOME-4)", () => {
    const place = { lat: 43.1, lng: -89.3 };
    assert.deepEqual(nearOrigin({ place, live: { lat: 1, lng: 2 }, cellar }), {
      point: place,
      cellarPlaceId: null,
    });
  });

  test("no location: Near reads around the cellar's place", () => {
    assert.deepEqual(nearOrigin({ live: null, cellar }), {
      point: { lat: 43.07, lng: -89.4 },
      cellarPlaceId: "p0",
    });
  });

  test("no location and a cellar with no place (or none): nothing to read", () => {
    assert.equal(
      nearOrigin({ live: null, cellar: { name: "Shed", place: null } }),
      null,
    );
    assert.equal(nearOrigin({ live: null, cellar: null }), null);
  });

  test("read from the cellar: Near <cellar>, after Open, without its place", () => {
    const places = [
      { id: "p0", name: "Home", coordinates: [-89.4, 43.07] as const },
      { id: "p1", name: "Tea House", coordinates: [-89.39, 43.07] as const },
    ];
    const view = nearView({
      places,
      point: { lat: 43.07, lng: -89.4 },
      whereCellarName: "Home Cellar",
      cellarPlaceId: "p0",
    });
    assert.deepEqual(
      [view.slot, view.title, view.places.map((place) => place.id)],
      ["after-open", "Near Home Cellar", ["p1"]],
    );
  });
});
