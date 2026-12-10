import { describe, expect, it } from "bun:test";
import type { PlaceResult } from "../types";
import {
  listStatus,
  SEARCH_TIMEOUT_MESSAGE,
  searchViewGroups,
  sortPlaces,
  withTimeout,
} from "./map-places";

const place = (
  id: string,
  name: string,
  [lng, lat]: [number, number],
): PlaceResult =>
  ({
    id,
    name,
    primary_category: "bar",
    categories: ["bar"],
    location: { type: "Point", coordinates: [lng, lat] },
  }) as unknown as PlaceResult;

const here = { latitude: 43.07, longitude: -89.4 };
const near = place("near", "zebra Bar", [-89.4, 43.071]);
const mid = place("mid", "Alpha Pub", [-89.4, 43.08]);
const far = place("far", "beta Tavern", [-89.4, 43.2]);
const rows = [far, near, mid];

describe("sortPlaces (DSB-13)", () => {
  it("Nearest puts the closest first, and keeps the given order without a position", () => {
    expect(sortPlaces(rows, "nearest", here).map((p) => p.id)).toEqual([
      "near",
      "mid",
      "far",
    ]);
    expect(sortPlaces(rows, "nearest", null).map((p) => p.id)).toEqual([
      "far",
      "near",
      "mid",
    ]);
  });

  it("By rank puts ranked places by rank, then the unranked nearest first", () => {
    const ranks = new Map([
      ["far", { rank: 2, band: 5 as const }],
      ["mid", { rank: 9, band: 3 as const }],
    ]);
    expect(sortPlaces(rows, "rank", here, ranks).map((p) => p.id)).toEqual([
      "far",
      "mid",
      "near",
    ]);
  });

  it("Name sorts A to Z without regard to case", () => {
    expect(sortPlaces(rows, "name", here).map((p) => p.name)).toEqual([
      "Alpha Pub",
      "beta Tavern",
      "zebra Bar",
    ]);
  });

  it("never sorts the caller's array in place", () => {
    const given = [...rows];
    sortPlaces(given, "name", here);
    expect(given).toEqual(rows);
  });
});

describe("searchViewGroups (Map-desktop search)", () => {
  const bounds = { north: 43.1, south: 43.0, east: -89.3, west: -89.5 };
  it("splits the hits into In view, then Beyond this view", () => {
    expect(
      searchViewGroups(rows, bounds).map((g) => [
        g.title,
        g.places.map((p) => p.id),
      ]),
    ).toEqual([
      ["In view", ["near", "mid"]],
      ["Beyond this view", ["far"]],
    ]);
  });
  it("leaves an empty group out, and is one run without bounds", () => {
    expect(searchViewGroups([near], bounds).map((g) => g.title)).toEqual([
      "In view",
    ]);
    expect(searchViewGroups(rows, null)).toEqual([
      { title: null, places: rows },
    ]);
    expect(searchViewGroups([], null)).toEqual([]);
  });
});

describe("withTimeout (DSB-14, H5C-mapbe-2)", () => {
  it("rejects with the timeout's words when the work never answers", async () => {
    const never = new Promise<string>(() => {});
    await expect(withTimeout(never, 5)).rejects.toThrow(SEARCH_TIMEOUT_MESSAGE);
  });
  it("passes an answer through", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 50)).resolves.toBe("ok");
  });
  it("a search that answered with nothing is neither loading nor failed: search-none is reached", () => {
    expect(
      listStatus({
        fetching: false,
        query: "ramen",
        answeredQuery: "ramen",
        error: null,
      }),
    ).toEqual({ loading: false, failed: false });
  });
  it("a timed-out search is failed, not loading", () => {
    expect(
      listStatus({
        fetching: false,
        query: "ramen",
        answeredQuery: null,
        error: SEARCH_TIMEOUT_MESSAGE,
      }),
    ).toEqual({ loading: false, failed: true });
  });
});
