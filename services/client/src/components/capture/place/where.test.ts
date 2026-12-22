import { describe, expect, test } from "bun:test";
import {
  boundsAround,
  captureHrefFor,
  cellarIdFromPath,
  cellarNoun,
  cookieValue,
  forgetWhere,
  LAST_CELLAR_KEY,
  metersBetween,
  nearestOwnPlace,
  PICK_TTL_MS,
  parseWherePick,
  placesWithin,
  readLastCellar,
  readWherePickRaw,
  rememberLastCellar,
  rememberWherePick,
  WHERE_PICK_KEY,
  WHERE_PLACE_WITHIN_METERS,
  type WhereCellarNode,
  type WhereStorage,
  whereCellar,
  wherePickOf,
  writableCellars,
} from "../where";

const memory = (): WhereStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
};

const NONE = { wine: 0, beer: 0, spirit: 0, coffee: 0, tea: 0, sake: 0 };
const node = (
  id: string,
  createdById: string,
  extra: Partial<WhereCellarNode> = {},
): WhereCellarNode => ({
  id,
  name: id,
  createdAt: "2026-01-01T00:00:00Z",
  createdById,
  coOwnerIds: [],
  itemCount: 0,
  itemCounts: NONE,
  ...extra,
});

describe("MC-where: the cellar", () => {
  test("the route's cellar, and anything under it", () => {
    expect(cellarIdFromPath("/cellars/c1")).toBe("c1");
    expect(cellarIdFromPath("/cellars/c1/wines/add")).toBe("c1");
    expect(cellarIdFromPath("/cellars/c%201/items")).toBe("c 1");
  });

  test("not a cellar: the index, the new-cellar route, elsewhere", () => {
    expect(cellarIdFromPath("/cellars")).toBeUndefined();
    expect(cellarIdFromPath("/cellars/add")).toBeUndefined();
    expect(cellarIdFromPath("/")).toBeUndefined();
    expect(cellarIdFromPath("/lists/c1")).toBeUndefined();
    expect(cellarIdFromPath(null)).toBeUndefined();
  });

  test("the route wins over the last visited; else the last visited", () => {
    const yours = new Set(["c1", "c2"]);
    expect(whereCellar("/cellars/c2", "c1", yours)).toBe("c2");
    expect(whereCellar("/", "c1", yours)).toBe("c1");
    expect(whereCellar("/", null, yours)).toBeUndefined();
  });

  test("a last cellar you can't add to is never where you are (W1-3)", () => {
    // A friend's cellar, or another account's left in this browser.
    expect(whereCellar("/", "c-friend", new Set(["c1"]))).toBeUndefined();
    // Until your cellars are known, the last one is not trusted.
    expect(whereCellar("/", "c1", null)).toBeUndefined();
    // On a friend's page ＋ still carries it, so Add can say it isn't yours.
    expect(whereCellar("/cellars/c-friend", "c1", new Set(["c1"]))).toBe(
      "c-friend",
    );
  });

  test("the last visited is remembered in this browser", () => {
    const storage = memory();
    expect(readLastCellar(storage)).toBeNull();
    rememberLastCellar("c1", storage);
    expect(storage.map.get(LAST_CELLAR_KEY)).toBe("c1");
    expect(readLastCellar(storage)).toBe("c1");
    expect(readLastCellar(null)).toBeNull();
  });

  test("a storage that throws is no cellar, never an error", () => {
    const broken: WhereStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readLastCellar(broken)).toBeNull();
    expect(() => rememberLastCellar("c1", broken)).not.toThrow();
    expect(() => forgetWhere(broken)).not.toThrow();
  });

  test("sign-out forgets the last cellar and the sheet's pick (C-6)", () => {
    const storage = memory();
    rememberLastCellar("c1", storage);
    rememberWherePick(
      { kind: "place", id: "p1", name: "Corner", at: 1 },
      storage,
    );
    storage.setItem("unrelated", "kept");
    forgetWhere(storage);
    expect(storage.map.has(LAST_CELLAR_KEY)).toBe(false);
    expect(storage.map.has(WHERE_PICK_KEY)).toBe(false);
    expect(storage.map.get("unrelated")).toBe("kept");
  });
});

describe("MC-where: the cellars you keep", () => {
  test("only cellars you made or co-own; a friend's is dropped (W1-3)", () => {
    const cellars = writableCellars(
      [
        node("mine", "me"),
        node("shared", "sam", { coOwnerIds: ["me"] }),
        node("friends", "maya"),
      ],
      "me",
    );
    expect(cellars.map((cellar) => cellar.id)).toEqual(["mine", "shared"]);
    expect(writableCellars([node("mine", "me")], null)).toEqual([]);
  });

  test("the home cellar is the first one you made", () => {
    const cellars = writableCellars(
      [
        node("bar", "me", { createdAt: "2026-03-01T00:00:00Z" }),
        node("home", "me", { createdAt: "2025-01-01T00:00:00Z" }),
        node("older-shared", "sam", {
          coOwnerIds: ["me"],
          createdAt: "2020-01-01T00:00:00Z",
        }),
      ],
      "me",
    );
    expect(cellars.filter((c) => c.home).map((c) => c.id)).toEqual(["home"]);
  });

  test("an empty starter cellar is not home when another holds bottles (FI1-9)", () => {
    const cellars = writableCellars(
      [
        node("starter", "me", { createdAt: "2025-01-01T00:00:00Z" }),
        node("home", "me", {
          createdAt: "2025-02-01T00:00:00Z",
          itemCount: 29,
        }),
        node("bar", "me", { createdAt: "2025-03-01T00:00:00Z", itemCount: 40 }),
      ],
      "me",
    );
    expect(cellars.filter((c) => c.home).map((c) => c.id)).toEqual(["home"]);
    // All empty: the oldest one.
    const empty = writableCellars(
      [
        node("b", "me", { createdAt: "2025-03-01T00:00:00Z" }),
        node("a", "me", { createdAt: "2025-01-01T00:00:00Z" }),
      ],
      "me",
    );
    expect(empty.filter((c) => c.home).map((c) => c.id)).toEqual(["a"]);
  });

  test("who keeps it with you, never you (FI1-13)", () => {
    const [shared, own] = writableCellars(
      [
        node("shared", "sam", {
          coOwnerIds: ["me", "alex"],
          createdBy: { id: "sam", displayName: "Sam" },
          coOwners: [
            { id: "me", displayName: "Me" },
            { id: "alex", displayName: "Alex" },
          ],
        }),
        node("own", "me", {
          createdBy: { id: "me", displayName: "Me" },
          coOwners: [],
        }),
      ],
      "me",
    );
    expect(shared?.with).toEqual(["Sam", "Alex"]);
    expect(own?.with).toEqual([]);
  });

  test("the count's noun follows what the cellar holds", () => {
    expect(cellarNoun(NONE)).toBe("bottles");
    expect(cellarNoun({ ...NONE, wine: 6 })).toBe("bottles");
    expect(cellarNoun({ ...NONE, coffee: 2, tea: 1 })).toBe("bags");
    expect(cellarNoun({ ...NONE, wine: 2, beer: 1 })).toBe("bottles");
  });
});

describe("F-206: no clock read without a pick", () => {
  test("the server's null snapshot never reads the clock", () => {
    let reads = 0;
    const clock = () => {
      reads += 1;
      return 2000;
    };
    expect(wherePickOf(null, clock)).toBeUndefined();
    expect(wherePickOf(undefined, clock)).toBeUndefined();
    expect(wherePickOf("", clock)).toBeUndefined();
    expect(reads).toBe(0);
  });

  test("a stored pick is read against the clock", () => {
    const raw = JSON.stringify({
      kind: "place",
      id: "p1",
      name: "C",
      at: 1000,
    });
    expect(wherePickOf(raw, () => 2000)).toEqual({
      kind: "place",
      id: "p1",
      name: "C",
      at: 1000,
    });
  });
});

describe("MC-where: the where sheet's pick (H5-81)", () => {
  test("a place pick is kept for ＋ to read back", () => {
    const storage = memory();
    rememberWherePick(
      { kind: "place", id: "p1", name: "Corner", at: 1000 },
      storage,
    );
    expect(parseWherePick(readWherePickRaw(storage), 2000)).toEqual({
      kind: "place",
      id: "p1",
      name: "Corner",
      at: 1000,
    });
  });

  test("not at a place is kept, and ends as other picks do (V3-5)", () => {
    const storage = memory();
    rememberWherePick({ kind: "none", at: 1000 }, storage);
    const raw = readWherePickRaw(storage);
    expect(parseWherePick(raw, 1000 + PICK_TTL_MS)).toEqual({
      kind: "none",
      at: 1000,
    });
    expect(parseWherePick(raw, 1001 + PICK_TTL_MS)).toBeUndefined();
    expect(parseWherePick('{"kind":"none"}', 1000)).toBeUndefined();
  });

  test("a pick stored before then still reads (V3-5)", () => {
    expect(
      parseWherePick('{"kind":"place","id":"p1","name":"P","at":1000}', 2000),
    ).toEqual({ kind: "place", id: "p1", name: "P", at: 1000 });
    expect(parseWherePick('{"kind":"cellar","at":1000}', 2000)).toBeUndefined();
  });

  test("a cellar pick also becomes the last cellar", () => {
    const storage = memory();
    rememberWherePick({ kind: "cellar", id: "c2", at: 1000 }, storage);
    expect(readLastCellar(storage)).toBe("c2");
  });
});

describe("MC-where: the place", () => {
  const near = (
    id: string,
    distanceMeters: number,
    yours = true,
  ): Parameters<typeof nearestOwnPlace>[0][number] => ({
    id,
    name: `Place ${id}`,
    distanceMeters,
    yours,
  });

  test("the nearest of your places within 150 m", () => {
    expect(WHERE_PLACE_WITHIN_METERS).toBe(150);
    expect(nearestOwnPlace([near("a", 120), near("b", 40)])).toEqual({
      id: "b",
      name: "Place b",
    });
  });

  test("a place that is not yours is never where you are", () => {
    expect(nearestOwnPlace([near("a", 5, false)])).toBeUndefined();
    expect(nearestOwnPlace([near("a", 5, false), near("b", 90)])?.id).toBe("b");
  });

  test("past 150 m, or no distance, is nowhere", () => {
    expect(nearestOwnPlace([near("a", 151)])).toBeUndefined();
    expect(nearestOwnPlace([near("a", Number.NaN)])).toBeUndefined();
    expect(nearestOwnPlace([])).toBeUndefined();
  });

  test("the box asked for is 150 m each side, so the map never clusters it (FI1-1)", () => {
    const at = { lat: 43.0762, lng: -89.3849 };
    const box = boundsAround(at);
    const north = metersBetween(at, { lat: box.north, lng: at.lng });
    const east = metersBetween(at, { lat: at.lat, lng: box.east });
    expect(Math.round(north)).toBe(150);
    expect(Math.round(east)).toBe(150);
    expect(box.south).toBeLessThan(at.lat);
    expect(box.west).toBeLessThan(at.lng);
  });

  test("the places in the box, within 150 m, nearest first", () => {
    const at = { lat: 43.0762, lng: -89.3849 };
    const places = placesWithin(at, [
      { id: "corner", location: { lat: 43.077, lng: -89.3849 } }, // ~89 m
      { id: "here", location: at },
      { id: "far", location: { lat: 43.079, lng: -89.3849 } }, // ~311 m
    ]);
    expect(places.map((place) => place.id)).toEqual(["here", "corner"]);
    expect(places[0]?.distanceMeters).toBe(0);
  });

  test("the geolocation cookie is read by name", () => {
    expect(
      cookieValue("a=1; user_location=47.6%2C-122.3; b=2", "user_location"),
    ).toBe("47.6,-122.3");
    expect(cookieValue("a=1", "user_location")).toBeUndefined();
    expect(cookieValue("user_location=%E0%A4%A", "user_location")).toBe(
      undefined,
    );
  });
});

describe("Plus's href (WALK-8, HOM-52)", () => {
  test("carries the cellar and the place", () => {
    expect(captureHrefFor({})).toBe("/add");
    expect(captureHrefFor({ cellarId: "c1" })).toBe("/add?cellar=c1");
    expect(
      captureHrefFor({ cellarId: "c1", place: { id: "p1", name: "P" } }),
    ).toBe("/add?cellar=c1&place=p1");
    expect(captureHrefFor({ cellarId: "a&b" })).toBe("/add?cellar=a%26b");
  });
});
