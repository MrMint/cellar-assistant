import { describe, expect, test } from "bun:test";
import {
  captureHrefFor,
  cellarIdFromPath,
  cookieValue,
  LAST_CELLAR_KEY,
  nearestOwnPlace,
  readLastCellar,
  rememberLastCellar,
  WHERE_PLACE_WITHIN_METERS,
  type WhereStorage,
  whereCellar,
} from "../where";

const memory = (): WhereStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
};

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
    expect(whereCellar("/cellars/c2", "c1")).toBe("c2");
    expect(whereCellar("/", "c1")).toBe("c1");
    expect(whereCellar("/", null)).toBeUndefined();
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
    };
    expect(readLastCellar(broken)).toBeNull();
    expect(() => rememberLastCellar("c1", broken)).not.toThrow();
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
