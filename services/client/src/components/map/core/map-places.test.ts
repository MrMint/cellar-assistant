import { describe, expect, it } from "bun:test";
import {
  MAP_KIND_CATEGORIES,
  mapKindOf,
} from "@cellar-assistant/contracts/map-tiles";
import type { MapDataItem, PlaceResult } from "../types";
import {
  categoryWords,
  clusteredInView,
  directionsOf,
  distanceWords,
  FILTER_KINDS,
  filterKindOf,
  filterKindOfCategory,
  googleMapsSearchHref,
  hitsToFrame,
  kindCounts,
  listStatus,
  matchesKinds,
  metersBetween,
  orderHits,
  placeKind,
  placeMeta,
  placeRowLabel,
  placesInView,
  placeWhere,
  quickLookIndex,
  SEARCH_TIMEOUT_MESSAGE,
  searchGroups,
  searchViewGroups,
  sortPlaces,
  withTimeout,
} from "./map-places";

const place = (
  id: string,
  primary: string,
  [lng, lat]: [number, number],
  extra: Partial<PlaceResult> = {},
): PlaceResult => ({
  id,
  name: id,
  primary_category: primary,
  categories: [primary],
  location: { coordinates: [lng, lat] },
  ...extra,
});

describe("placeKind", () => {
  it("sorts a place into coffee, food, bar or other by its categories", () => {
    expect(placeKind(place("a", "coffee_shop", [0, 0]))).toBe("coffee");
    expect(placeKind(place("b", "cafe", [0, 0]))).toBe("coffee");
    expect(placeKind(place("c", "italian_restaurant", [0, 0]))).toBe("food");
    expect(placeKind(place("d", "wine_bar", [0, 0]))).toBe("bar");
    expect(placeKind(place("e", "brewery", [0, 0]))).toBe("bar");
    expect(placeKind(place("f", "grocery_store", [0, 0]))).toBe("other");
  });

  // F-31 (FR-8): a place's kind is its primary category's, as the server
  // matches a chip, so a pub listed second does not make a bar.
  it("reads the primary category only, as the server's chips do", () => {
    const poi = place("g", "point_of_interest", [0, 0], {
      categories: ["point_of_interest", "pub"],
    });
    expect(placeKind(poi)).toBe("other");
    expect(filterKindOf(poi)).toBe("other");
  });

  it("is contracts' mapKindOf for every category the map knows (F-31)", () => {
    for (const [kind, categories] of Object.entries(MAP_KIND_CATEGORIES)) {
      for (const category of categories) {
        expect(mapKindOf(category)).toBe(kind as never);
        const chip = filterKindOfCategory(category);
        expect(chip).toBe(
          (FILTER_KINDS as readonly string[]).includes(kind)
            ? (kind as never)
            : "other",
        );
      }
    }
    expect(filterKindOfCategory("whiskey_bar")).toBe("bar");
    expect(filterKindOfCategory("hotel")).toBe("other");
    expect(filterKindOfCategory("peruvian_restaurant")).toBe("food");
    expect(placeKind(place("w", "wine_bar", [0, 0]))).toBe("bar");
  });
});

describe("In view agrees with the pins (F-12, FR-6)", () => {
  // FI-5's viewport: two places drawn as pins, clusters of 26 and 37 in
  // view, and one cluster outside it. The map shows 65 places in view.
  const bounds = { north: 43.1, south: 43.0, east: -89.3, west: -89.5 };
  const cluster = (
    id: number,
    count: number,
    coordinates: [number, number],
  ): MapDataItem => ({
    is_cluster: true,
    cluster_id: id,
    cluster_count: count,
    cluster_center: { coordinates },
  });
  const items: MapDataItem[] = [
    place("a", "cafe", [-89.4, 43.05]),
    place("b", "wine_bar", [-89.41, 43.06]),
    cluster(1, 26, [-89.45, 43.02]),
    cluster(2, 37, [-89.35, 43.08]),
    cluster(3, 50, [-88, 43.05]),
  ];

  it("counts the places folded into clusters in view, not those outside", () => {
    expect(clusteredInView(items, bounds)).toBe(63);
    expect(
      placesInView(items, bounds).length + clusteredInView(items, bounds),
    ).toBe(65);
  });

  it("counts every cluster while the bounds are unknown, and none without clusters", () => {
    expect(clusteredInView(items, null)).toBe(113);
    expect(clusteredInView(items.slice(0, 2), bounds)).toBe(0);
  });
});

describe("placesInView", () => {
  const bounds = { north: 1, south: -1, east: 1, west: -1 };
  const items: MapDataItem[] = [
    place("in", "cafe", [0.5, 0.5]),
    place("out", "cafe", [2, 0]),
    {
      is_cluster: true,
      cluster_id: 1,
      cluster_count: 3,
      cluster_center: { coordinates: [0, 0] },
    },
  ];

  it("keeps the places inside the bounds and drops clusters", () => {
    expect(placesInView(items, bounds).map((p) => p.id)).toEqual(["in"]);
  });

  it("keeps every place while the bounds are unknown", () => {
    expect(placesInView(items, null).map((p) => p.id)).toEqual(["in", "out"]);
  });

  it("orders the places nearest the origin first", () => {
    const near = place("near", "cafe", [0.001, 0]);
    const far = place("far", "cafe", [0.5, 0]);
    expect(
      placesInView([far, near], bounds, { latitude: 0, longitude: 0 }).map(
        (p) => p.id,
      ),
    ).toEqual(["near", "far"]);
  });
});

describe("kindCounts and matchesKinds", () => {
  const places = [
    place("a", "cafe", [0, 0]),
    place("b", "pub", [0, 0]),
    place("c", "cafe", [0, 0]),
  ];

  it("counts each kind", () => {
    expect(kindCounts(places)).toEqual({
      coffee: 2,
      food: 0,
      bar: 1,
      other: 0,
    });
  });

  it("matches every place when no kind is chosen", () => {
    expect(places.filter((p) => matchesKinds(p, []))).toHaveLength(3);
    expect(places.filter((p) => matchesKinds(p, ["bar"]))).toHaveLength(1);
  });

  it("has the board's five chips, Bar holding the beer and wine places too (FRESH-16)", () => {
    expect([...FILTER_KINDS]).toEqual([
      "coffee",
      "food",
      "bar",
      "beer",
      "wine",
    ]);
    const brewery = place("d", "brewery", [0, 0]);
    const wineBar = place("e", "wine_bar", [0, 0]);
    const pub = place("f", "pub", [0, 0]);
    expect(matchesKinds(brewery, ["beer"])).toBe(true);
    expect(matchesKinds(brewery, ["bar"])).toBe(true);
    expect(matchesKinds(wineBar, ["wine"])).toBe(true);
    expect(matchesKinds(wineBar, ["bar"])).toBe(true);
    expect(matchesKinds(wineBar, ["beer"])).toBe(false);
    expect(matchesKinds(pub, ["bar"])).toBe(true);
    expect(filterKindOf(place("g", "taproom", [0, 0]))).toBe("beer");
    expect(filterKindOf(place("h", "grocery_store", [0, 0]))).toBe("other");
  });
});

describe("distance words (KIT § 4: narrow no-break space before units)", () => {
  it("measures metres between two points", () => {
    const m = metersBetween(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 0.01 },
    );
    expect(Math.round(m)).toBe(1112);
  });

  it("says Here within 25 m, metres under a kilometre, then km", () => {
    expect(distanceWords(12)).toBe("Here");
    expect(distanceWords(87)).toBe("90 m");
    expect(distanceWords(1234)).toBe("1.2 km");
    expect(distanceWords(23456)).toBe("23 km");
  });
});

describe("placeWhere", () => {
  it("joins the kind words and the distance from the origin", () => {
    const p = place("a", "coffee_shop", [0, 0.001]);
    expect(placeWhere(p, { latitude: 0, longitude: 0 })).toBe(
      "Coffee shop · 110 m",
    );
    expect(placeWhere(p, null)).toBe("Coffee shop");
  });

  it("names the category in sentence case", () => {
    expect(categoryWords("italian_restaurant")).toBe("Italian restaurant");
    expect(categoryWords("unknown")).toBe("Place");
  });
});

describe("directionsOf (ruling 5)", () => {
  it("goes to the street address when there is one", () => {
    const d = directionsOf(
      place("a", "cafe", [-88, 43], {
        street_address: "1 Main St",
        locality: "Tosa",
      }),
    );
    expect(d.label).toBe("Directions");
    expect(d.href).toContain("destination=1%20Main%20St%2C%20Tosa");
  });

  it("goes to the coordinates and says so without one", () => {
    const d = directionsOf(place("a", "cafe", [-88.1, 43.2]));
    expect(d.label).toBe("To the pin");
    expect(d.href).toContain("destination=43.2%2C-88.1");
  });
});

describe("quickLookIndex (F-193)", () => {
  const items: MapDataItem[] = [
    place("far", "cafe", [0.9, 0.9]),
    place("mid", "cafe", [0.5, 0.5]),
    place("near", "cafe", [0.1, 0.1]),
  ];

  it("keeps the open card on its place when a location fix re-sorts the list", () => {
    // Opened before the first fix: the 3rd row is "near".
    const before = placesInView(items, null, null);
    const peeked = before[2]?.id ?? null;
    expect(peeked).toBe("near");
    // The fix lands and the list sorts nearest first: "near" is now 1st.
    const after = placesInView(items, null, { latitude: 0, longitude: 0 });
    expect(after[2]?.id).toBe("far");
    const index = quickLookIndex(after, peeked);
    expect(index).toBe(0);
    expect(after[index ?? -1]?.id).toBe("near");
  });

  it("is null when nothing is open or the place left the list", () => {
    expect(quickLookIndex(placesInView(items, null), null)).toBeNull();
    expect(quickLookIndex(placesInView(items, null), "gone")).toBeNull();
  });
});

describe("listStatus (H-18)", () => {
  it("loads while a fetch runs or a search waits for its answer", () => {
    expect(
      listStatus({
        fetching: true,
        query: "",
        answeredQuery: null,
        error: null,
      }),
    ).toEqual({ loading: true, failed: false });
    expect(
      listStatus({
        fetching: false,
        query: "bar",
        answeredQuery: null,
        error: null,
      }),
    ).toEqual({ loading: true, failed: false });
  });

  it("stops loading once the search is answered", () => {
    expect(
      listStatus({
        fetching: false,
        query: "bar",
        answeredQuery: "bar",
        error: null,
      }).loading,
    ).toBe(false);
  });

  it("stops loading and fails when the search failed", () => {
    expect(
      listStatus({
        fetching: false,
        query: "bar",
        answeredQuery: null,
        error: "[Network] Failed to fetch",
      }),
    ).toEqual({ loading: false, failed: true });
  });
});

describe("the map's place rows (PLC-3, PLC-16, PLC-19)", () => {
  const at = (
    id: string,
    lng: number,
    primary = "cocktail_bar",
  ): PlaceResult => ({
    id,
    name: id,
    primary_category: primary,
    categories: [primary],
    location: { coordinates: [lng, 0] },
  });
  const origin = { latitude: 0, longitude: 0 };

  it("leads the meta with the band word, then kind and distance", () => {
    expect(placeMeta(at("A", 0.0003), origin, { rank: 10, band: 5 })).toBe(
      "Outstanding · Cocktail bar · 30\u202fm",
    );
    expect(placeMeta(at("B", 0.0003), origin, null)).toBe(
      "Cocktail bar · 30\u202fm",
    );
  });

  it("names a row by name, band, rank, kind and distance", () => {
    expect(
      placeRowLabel(at("Lily", 0.0003), origin, { rank: 10, band: 5 }),
    ).toBe("Lily, Outstanding, #10, Cocktail bar, 30\u202fm");
    expect(placeRowLabel(at("Lily", 0.0003), null, null)).toBe(
      "Lily, Cocktail bar",
    );
  });

  it("groups search hits within 2 km, then farther away, nearest first", () => {
    const groups = searchGroups(
      [at("far", 0.05), at("near2", 0.01), at("near1", 0.001)],
      origin,
    );
    expect(groups.map((g) => g.title)).toEqual(["Within 2 km", "Farther away"]);
    expect(groups[0]?.places.map((p) => p.id)).toEqual(["near1", "near2"]);
    expect(groups[1]?.places.map((p) => p.id)).toEqual(["far"]);
  });

  it("follows the Units setting: Within 1 mi in miles, a clean threshold (FR-13)", () => {
    // 0.016° of longitude at the equator is about 1.78 km: inside 2 km, outside 1 mi.
    const hits = [at("mid", 0.016), at("near", 0.001)];
    const km = searchGroups(hits, origin, "km");
    expect(km.map((g) => g.title)).toEqual(["Within 2 km"]);
    const mi = searchGroups(hits, origin, "mi");
    expect(mi.map((g) => g.title)).toEqual(["Within 1 mi", "Farther away"]);
    expect(mi[0]?.places.map((p) => p.id)).toEqual(["near"]);
    expect(mi[1]?.places.map((p) => p.id)).toEqual(["mid"]);
  });

  it("keeps one ungrouped run without a position, and drops empty groups", () => {
    expect(searchGroups([at("a", 0.05)], null)).toEqual([
      { title: null, places: [at("a", 0.05)] },
    ]);
    expect(searchGroups([at("a", 0.001)], origin).map((g) => g.title)).toEqual([
      "Within 2 km",
    ]);
  });

  it("searches Google Maps for the query", () => {
    expect(googleMapsSearchHref("ramen & co")).toBe(
      "https://www.google.com/maps/search/?api=1&query=ramen%20%26%20co",
    );
  });
});

// Panel orders, search groups and the search timeout (mapa).

const orderPlace = (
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
const near = orderPlace("near", "zebra Bar", [-89.4, 43.071]);
const mid = orderPlace("mid", "Alpha Pub", [-89.4, 43.08]);
const far = orderPlace("far", "beta Tavern", [-89.4, 43.2]);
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

describe("a search's hits (MAP-2, MAP-8, MAP-9)", () => {
  const you = { latitude: 45, longitude: -93 };
  const named = (name: string, lng: number, lat = 45) =>
    place(name, "coffee_shop", [lng, lat]);
  const near = named("Corner Roasters", -93.001);
  const farther = named("Dogwood Coffee", -93.002);
  const cafe = named("Bean There Café", -93.01);
  const names = (places: readonly PlaceResult[]) => places.map((p) => p.name);

  it("puts the place the query names first, accents aside, then the nearest", () => {
    const hits = [farther, near, cafe];
    expect(names(orderHits(hits, you, "bean there cafe"))).toEqual([
      "Bean There Café",
      "Corner Roasters",
      "Dogwood Coffee",
    ]);
    const groups = searchGroups(hits, you, "km", "bean there cafe");
    expect(groups.map((g) => [g.title, names(g.places)])).toEqual([
      ["Best match", ["Bean There Café"]],
      ["Within 2 km", ["Corner Roasters", "Dogwood Coffee"]],
    ]);
  });

  it("one word that is a kind as well stays nearest first", () => {
    expect(names(orderHits([farther, near], you, "coffee"))).toEqual([
      "Corner Roasters",
      "Dogwood Coffee",
    ]);
  });

  it("frames the hits around the nearest one, not two states", () => {
    const here = named("The Lantern Room", -93.05);
    const also = named("Lantern Row", -93.2);
    const away = named("Badger Lantern Pub", -89.4, 43.07);
    expect(names(hitsToFrame([away, also, here], you))).toEqual([
      "Lantern Row",
      "The Lantern Room",
    ]);
    expect(hitsToFrame([], you)).toEqual([]);
  });
});

describe("Directions with a street but no town (MAP-5)", () => {
  it("goes to the coordinates, never to the street in any city", () => {
    const tap = place("tap", "beer_bar", [-93.27, 44.98], {
      street_address: "150 Washington Ave N",
    });
    expect(directionsOf(tap).href).toContain(
      encodeURIComponent("44.98,-93.27"),
    );
    expect(directionsOf(tap).label).toBe("Directions");
    expect(
      directionsOf({ ...tap, locality: "Minneapolis", region: "MN" }).href,
    ).toContain(encodeURIComponent("150 Washington Ave N, Minneapolis, MN"));
  });
});

describe("a place that closed for good (MAP-3)", () => {
  const place = {
    id: "p1",
    name: "Larkspur Wine Room",
    primary_category: "wine_bar",
    categories: ["wine_bar"],
    location: { coordinates: [-89.4, 43] as [number, number] },
  };
  it("says so first on its row, and in the row's name", () => {
    const closed = { ...place, closed_permanently: true };
    expect(placeMeta(closed, null)).toBe("Permanently closed · Wine bar");
    expect(placeRowLabel(closed, null)).toBe(
      "Larkspur Wine Room, Permanently closed, Wine bar",
    );
  });
  it("says nothing when that isn't known", () => {
    expect(placeMeta(place, null)).toBe("Wine bar");
    expect(placeMeta({ ...place, closed_permanently: false }, null)).toBe(
      "Wine bar",
    );
  });
});
