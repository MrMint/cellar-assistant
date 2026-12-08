/**
 * Home's Near rows (H5-29): the band and rank `nearbyPlaces` carries become a
 * rank tile only together, and a band outside 1–5 is no band.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { nearPlacesFromNodes, nearRowWords } from "./near";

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
