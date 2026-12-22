import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MapDataItem, PlaceResult } from "../types";
import {
  beyondView,
  extentOf,
  firstView,
  listChip,
  NO_TOWN,
  type OwnPoint,
  pointsFrom,
  townChips,
} from "./own-places";

describe("the town chips (H5-156 / F-144, Map board places)", () => {
  // The view sits on Hometown; Hometown runs past its east edge, Northtown
  // lies due north, Westtown further off to the west.
  const view = { north: 43.1, south: 43.0, east: -89.3, west: -89.5 };
  const at = (
    id: string,
    lng: number,
    lat: number,
    town: string | null,
    kind: OwnPoint["kind"] = "bar",
  ): OwnPoint => ({ id, lng, lat, count: 1, town, kind });
  const points: OwnPoint[] = [
    at("h1", -89.4, 43.05, "Hometown"),
    at("h2", -89.2, 43.05, "Hometown"),
    at("h3", -89.25, 43.06, "Hometown", "coffee"),
    at("n1", -89.4, 43.6, "Northtown"),
    at("w1", -91.0, 43.05, "Westtown"),
    at("w2", -91.1, 43.05, "Westtown", "coffee"),
    at("x1", -89.4, 42.0, null),
  ];
  const chips = (over: Partial<Parameters<typeof townChips>[0]> = {}) =>
    townChips({ points, view, kinds: [], onlyIds: null, ...over });

  test("groups the places beyond the view by town, nearest first", () => {
    assert.deepEqual(
      chips().map((chip) => [chip.town, chip.count]),
      [
        ["Hometown", 2],
        ["Northtown", 1],
        [NO_TOWN, 1],
        ["Westtown", 2],
      ],
    );
  });

  test("a town partly in view says +N and fits the whole town", () => {
    const home = chips()[0];
    assert.equal(home?.fit, true);
    assert.equal(home?.label, "+2 yours");
    assert.equal(
      home?.aria,
      "2 more of your places in Hometown, fit them all in view",
    );
    assert.deepEqual(home?.points.map((p) => p.id).sort(), ["h1", "h2", "h3"]);
  });

  test("any other town points its way and moves the map to it", () => {
    const byTown = new Map(chips().map((chip) => [chip.town, chip]));
    const north = byTown.get("Northtown");
    assert.equal(north?.fit, false);
    assert.equal(north?.label, "1 yours");
    assert.equal(north?.turn, 0);
    assert.equal(
      north?.aria,
      "1 of your places in Northtown, move the map there",
    );
    assert.equal(byTown.get("Westtown")?.turn, -90);
    assert.equal(byTown.get(NO_TOWN)?.turn, 180);
    assert.deepEqual(
      byTown.get("Westtown")?.points.map((p) => p.id),
      ["w1", "w2"],
    );
  });

  test("the counts follow the kind chips and a search's hits", () => {
    assert.deepEqual(
      chips({ kinds: ["coffee"] }).map((chip) => [chip.town, chip.count]),
      [
        ["Hometown", 1],
        ["Westtown", 1],
      ],
    );
    assert.deepEqual(
      chips({ onlyIds: new Set(["n1", "w1"]) }).map((c) => [c.town, c.count]),
      [
        ["Northtown", 1],
        ["Westtown", 1],
      ],
    );
  });

  test("groups thousands the same on server and client", () => {
    const many = Array.from({ length: 1234 }, (_, i) =>
      at(`m${i}`, -95, 43.05, "Bigtown"),
    );
    const big = chips({ points: many })[0];
    assert.equal(big?.label, "1,234 yours");
    assert.equal(
      big?.aria,
      "1,234 of your places in Bigtown, move the map there",
    );
    // A list's map counts the list's places, whoever's they are.
    const list = chips({ points: many, ofList: true })[0];
    assert.equal(list?.label, "1,234");
    assert.equal(
      list?.aria,
      "1,234 places on the list in Bigtown, move the map there",
    );
  });

  test("nothing beyond the view, no chips", () => {
    assert.deepEqual(
      chips({ view: { north: 90, south: -90, east: 180, west: -180 } }),
      [],
    );
  });
});

const place = (id: string, lng: number, lat: number): PlaceResult => ({
  id,
  name: id,
  primary_category: "cafe",
  categories: ["cafe"],
  location: { coordinates: [lng, lat] },
});

// Two places in town and a cluster of 5 to the east; the view is 150 km off.
const items: MapDataItem[] = [
  place("a", -89.4, 43.07),
  place("b", -89.38, 43.08),
  {
    is_cluster: true,
    cluster_id: 1,
    cluster_count: 5,
    cluster_center: { coordinates: [-89.3, 43.1] },
  },
];
const points = pointsFrom(items);
const farView = { north: 45, south: 44, east: -89, west: -90 };

describe("your places beyond this view (F-33, F-34)", () => {
  test("counts every one of yours outside the view, clusters by their size", () => {
    assert.equal(beyondView(points, farView).total, 7);
    assert.equal(
      beyondView(points, { north: 44, south: 43, east: -89, west: -90 }).total,
      0,
    );
  });

  test("names the edge each lies past (desktop's edge arrows)", () => {
    const view = { north: 43.09, south: 43.0, east: -89.35, west: -89.45 };
    const beyond = beyondView(points, view);
    assert.equal(beyond.total, 5);
    assert.deepEqual(beyond.edges, { left: 0, right: 5, up: 0, down: 0 });
    assert.deepEqual(beyondView(points, farView).edges, {
      left: 0,
      right: 0,
      up: 0,
      down: 7,
    });
  });

  test("the extent holds them all", () => {
    assert.deepEqual(extentOf(points), {
      west: -89.4,
      east: -89.3,
      south: 43.07,
      north: 43.1,
    });
    assert.equal(extentOf([]), null);
  });
});

describe("the map's first view (F-33, F-191)", () => {
  const extent = extentOf(points);

  test("with no location, it opens on your places, not 150 km away", () => {
    assert.deepEqual(firstView({ extent, located: false, list: false }), {
      kind: "fit",
      bounds: extent,
    });
  });

  test("with a location, it stays on you; a list's link always opens on the list", () => {
    assert.equal(firstView({ extent, located: true, list: false }), null);
    assert.deepEqual(firstView({ extent, located: true, list: true }), {
      kind: "fit",
      bounds: extent,
    });
  });

  test("one place is a centre, not a zero-size box", () => {
    const one = extentOf(pointsFrom([place("a", -89.4, 43.07)]));
    assert.deepEqual(firstView({ extent: one, located: false, list: false }), {
      kind: "center",
      longitude: -89.4,
      latitude: 43.07,
    });
    assert.equal(firstView({ extent: null, located: false, list: true }), null);
  });
});

describe("the list chip for /map?list= (F-191, CC-6)", () => {
  test("a friend's list is named, and Mine is not lit for it", () => {
    assert.deepEqual(
      listChip({
        listId: "L",
        list: { name: "Their bars", createdById: "friend" },
        viewerId: "me",
      }),
      { name: "Their bars", mine: false },
    );
  });

  test("my own list is named too, and counts as mine", () => {
    assert.deepEqual(
      listChip({
        listId: "L",
        list: { name: "Cafes", createdById: "me" },
        viewerId: "me",
      }),
      { name: "Cafes", mine: true },
    );
  });

  test("no list link, no chip; a list not read yet is a plain 'List'", () => {
    assert.equal(listChip({ listId: null, list: null, viewerId: "me" }), null);
    assert.deepEqual(listChip({ listId: "L", list: null, viewerId: "me" }), {
      name: "List",
      mine: false,
    });
  });
});
