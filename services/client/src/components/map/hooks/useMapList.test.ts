/**
 * F-30 (FR-8): In view sends the kind chips as `kinds`, as the tiles do, so
 * its count is the count of the chip-filtered map.
 */
import { describe, expect, it } from "bun:test";
import { IN_VIEW_LIST_CAP } from "../core/in-view-count";
import { tileFiltersFor } from "../maplibre/tile-view";
import {
  inViewCounts,
  inViewVariablesFor,
  listedRows,
  listReadsOn,
  rowsShown,
  worldBox,
} from "./useMapList";

const box = { north: 43.1, south: 43.0, east: -89.3, west: -89.5 };
const filtersWith = (kinds: ("coffee" | "food" | "bar" | "beer" | "wine")[]) =>
  tileFiltersFor({
    itemTypes: [],
    kinds,
    minRating: undefined,
    visitStatuses: [],
    tierListIds: [],
  });

describe("In view's variables (F-30)", () => {
  it("sends the chips as kinds, not folded into categories", () => {
    const vars = inViewVariablesFor(box, filtersWith(["wine", "coffee"]));
    expect(vars.kinds).toEqual(["coffee", "wine"]);
    expect(vars.categories).toBeNull();
    expect(vars.bounds).toEqual(box);
  });

  it("sends no kinds when no chip is on", () => {
    expect(inViewVariablesFor(box, filtersWith([])).kinds).toBeNull();
  });
});

describe("In view's count with a kind chip (W2-D1)", () => {
  // Coffee at Chicago z12: the server counts 767 in the box, page 1 holds 100.
  it("counts the server's chip-filtered total, not the rows loaded", () => {
    const counts = inViewCounts({
      total: 767,
      held: 100,
      shown: 100,
      bandsFiltered: false,
    });
    expect(counts.inView).toBe(767);
    expect(counts.clustered).toBe(667);
  });
  it("past the cap stays a lower bound", () => {
    expect(
      inViewCounts({
        total: 10_001,
        held: 100,
        shown: 100,
        bandsFiltered: false,
      }).inView,
    ).toBe(10_001);
  });
  it("the band chips filter on the client, so they count the rows shown", () => {
    expect(
      inViewCounts({ total: 30, held: 30, shown: 4, bandsFiltered: true })
        .inView,
    ).toBe(4);
  });
  it("searching counts the hits", () => {
    expect(
      inViewCounts({ total: null, held: 0, shown: 12, bandsFiltered: false }),
    ).toEqual({ clustered: 0, inView: 12 });
  });
});

describe("the list's cap (W2-D3, FR-3)", () => {
  it("reads on while the server names a page, under the cap", () => {
    expect(listReadsOn(true, 4_900)).toBe(true);
    expect(listReadsOn(false, 100)).toBe(false);
  });
  it("stops at the cap though the server names a next page", () => {
    expect(listReadsOn(true, IN_VIEW_LIST_CAP)).toBe(false);
    expect(listReadsOn(true, 21_179)).toBe(false);
  });
});

describe("In view's box inside WGS-84 (W2-D4)", () => {
  const inLimits = (b: {
    west: number;
    east: number;
    south: number;
    north: number;
  }) =>
    b.west >= -180 &&
    b.east <= 180 &&
    b.south >= -90 &&
    b.north <= 90 &&
    b.west < b.east;
  it("a list's world view at z0.97, wider than the world, asks for all of it", () => {
    const vars = inViewVariablesFor(
      { west: -262.4, east: 151.8, south: -88.6, north: 88.9 },
      filtersWith([]),
    );
    expect(inLimits(vars.bounds)).toBe(true);
    expect(vars.bounds).toEqual({
      west: -180,
      east: 180,
      south: -88.6,
      north: 88.9,
    });
  });
  it("a box over the antimeridian keeps its centre's side", () => {
    expect(worldBox({ west: 150, east: 200, south: 0, north: 10 })).toEqual({
      west: 150,
      east: 180,
      south: 0,
      north: 10,
    });
  });
  it("a box panned a world over comes back", () => {
    expect(worldBox({ west: 350, east: 370, south: 0, north: 10 })).toEqual({
      west: -10,
      east: 10,
      south: 0,
      north: 10,
    });
  });
  it("an ordinary box is unchanged", () => {
    expect(worldBox(box)).toEqual(box);
  });
});

describe("offline keeps the last rows (MAP-14)", () => {
  const row = (id: string, primary_category: string) =>
    ({ id, primary_category, categories: [primary_category] }) as never;
  const last = [row("a", "coffee_shop"), row("b", "pub")];

  it("lists what was loaded when the view's read brings nothing", () => {
    const base = { loaded: [], last, kinds: [] };
    expect(rowsShown({ ...base, offline: true })).toEqual(last);
    expect(rowsShown({ ...base, offline: false })).toEqual([]);
  });

  it("a kind chip still narrows them", () => {
    const rows = rowsShown({
      loaded: [],
      last,
      kinds: ["coffee"],
      offline: true,
    });
    expect(rows.map((place) => place.id)).toEqual(["a"]);
  });
});

describe("a list's map reads by rank (VQ-15)", () => {
  const place = (id: string, lat: number) =>
    ({
      id,
      name: id,
      primary_category: "pub",
      categories: ["pub"],
      location: { coordinates: [-89, lat] },
    }) as never;
  const input = {
    base: [place("second", 43.001), place("first", 43.1)],
    kinds: [],
    bands: [],
    ranks: new Map([
      ["first", { rank: 1, band: null }],
      ["second", { rank: 2, band: null }],
    ]) as never,
    ofList: true,
    searching: false,
    origin: { latitude: 43, longitude: -89 } as never,
  };
  const ids = (over: object) =>
    listedRows({ ...input, ...over }).map((row) => row.id);

  it("#1 comes first, however far", () => {
    expect(ids({})).toEqual(["first", "second"]);
  });

  it("any other map, and a search, keep the nearest first", () => {
    expect(ids({ ofList: false })).toEqual(["second", "first"]);
    expect(ids({ searching: true })).toEqual(["second", "first"]);
  });
});
