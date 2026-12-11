import { describe, expect, it } from "bun:test";
import {
  cameraFromUrl,
  hrefFollowingCamera,
  kindsFromUrl,
  parseAsFlag,
  placePageHref,
  tierListIdsFromUrl,
} from "./map-url";
import { initialViewFor } from "./useMapInitialFlight";

describe("tierListIdsFromUrl (L40: /map?list=<id>)", () => {
  it("reads a tier list's map link into the map's tierListIds", () => {
    expect(tierListIdsFromUrl({ list: "list-1", tierLists: [] })).toEqual([
      "list-1",
    ]);
  });

  it("keeps the older tierLists param and adds the list once", () => {
    expect(tierListIdsFromUrl({ list: "b", tierLists: ["a", "b"] })).toEqual([
      "a",
      "b",
    ]);
    expect(tierListIdsFromUrl({ list: "c", tierLists: ["a"] })).toEqual([
      "a",
      "c",
    ]);
  });

  it("ignores an empty or missing list", () => {
    expect(tierListIdsFromUrl({ list: null, tierLists: ["a"] })).toEqual(["a"]);
    expect(tierListIdsFromUrl({ list: "  ", tierLists: [] })).toEqual([]);
  });
});

describe("kindsFromUrl", () => {
  it("keeps the chips' kinds in the board's order and drops the rest", () => {
    // H5-157: Beer and Wine are chips of their own now (the board's five).
    expect(kindsFromUrl(["bar", "wine", "coffee"])).toEqual([
      "coffee",
      "bar",
      "wine",
    ]);
    expect(kindsFromUrl(["tea", "beer", "museum"])).toEqual(["beer"]);
    expect(kindsFromUrl([])).toEqual([]);
  });
});

describe("placePageHref (FR-14, H5-85)", () => {
  it("opens the place's page, not the map's sheet", () => {
    expect(placePageHref("p1", null)).toBe("/places/p1");
  });

  it("names the list the map was opened on, so the page ranks on it", () => {
    expect(placePageHref("p1", "l1")).toBe("/places/p1?list=l1");
    expect(placePageHref("p1", "  ")).toBe("/places/p1");
  });
});

describe("parseAsFlag (H5-91: /map?add=1)", () => {
  it("reads the doors' ?add=1 as well as ?add=true", () => {
    expect(parseAsFlag.parse("1")).toBe(true);
    expect(parseAsFlag.parse("true")).toBe(true);
  });

  it("reads 0 and false as no, anything else as absent", () => {
    expect(parseAsFlag.parse("0")).toBe(false);
    expect(parseAsFlag.parse("false")).toBe(false);
    expect(parseAsFlag.parse("yes")).toBeNull();
    expect(parseAsFlag.parse("")).toBeNull();
  });

  it("writes 1", () => {
    expect(parseAsFlag.serialize(true)).toBe("1");
  });
});

describe("cameraFromUrl (F-32, H-3: /map?lat=&lng=&z=)", () => {
  const at = (q: string) => cameraFromUrl(new URLSearchParams(q));

  it("reads lat, lng and z together", () => {
    expect(at("lat=43.0747&lng=-89.387&z=16")).toEqual({
      latitude: 43.0747,
      longitude: -89.387,
      zoom: 16,
    });
    expect(at("lat=42.48&lng=-88.51&z=6.5")?.zoom).toBe(6.5);
  });

  it("is nothing unless all three are numbers in range", () => {
    expect(at("z=16")).toBeNull();
    expect(at("lat=43&lng=-89")).toBeNull();
    expect(at("lat=43&lng=-89&z=")).toBeNull();
    expect(at("lat=abc&lng=-89&z=12")).toBeNull();
    expect(at("lat=91&lng=-89&z=12")).toBeNull();
    expect(at("lat=43&lng=-181&z=12")).toBeNull();
    expect(at("lat=43&lng=-89&z=23")).toBeNull();
    expect(at("lat=43&lng=-89&z=-1")).toBeNull();
  });

  it("opens the map there, ahead of the kept camera and of you", () => {
    const kept = {
      longitude: -87.6,
      latitude: 41.9,
      zoom: 11,
      bearing: 0,
      pitch: 0,
    };
    expect(
      initialViewFor({
        fromUrl: at("lat=43.0747&lng=-89.387&z=16"),
        restored: kept,
        userLocation: { latitude: 1, longitude: 2 },
      }),
    ).toEqual({ latitude: 43.0747, longitude: -89.387, zoom: 16 });
    expect(
      initialViewFor({ fromUrl: null, restored: kept, userLocation: null }),
    ).toEqual(kept);
  });
});

describe("hrefFollowingCamera (C2-10: Back returns where you had panned)", () => {
  const osaka = { latitude: 34.69374, longitude: 135.50218, zoom: 12.345 };

  it("rewrites a link's camera to where the map came to rest, keeping the rest", () => {
    const next = hrefFollowingCamera(
      "http://app.test/map?lat=35.68&lng=139.76&z=12&kinds=coffee",
      osaka,
    );
    expect(next).not.toBeNull();
    const url = new URL(next ?? "");
    expect(url.searchParams.get("kinds")).toBe("coffee");
    // What a Back to this entry mounts on is Osaka, not the link's Tokyo.
    const camera = cameraFromUrl(url.searchParams);
    expect(camera?.latitude).toBeCloseTo(osaka.latitude, 5);
    expect(camera?.longitude).toBeCloseTo(osaka.longitude, 5);
    expect(camera?.zoom).toBe(12.35);
  });

  it("leaves a map opened with no camera in its URL alone", () => {
    expect(
      hrefFollowingCamera("http://app.test/map?kinds=coffee", osaka),
    ).toBeNull();
    expect(
      hrefFollowingCamera("http://app.test/map?lat=1&lng=2", osaka),
    ).toBeNull();
  });

  it("is null when the URL already says where the map is", () => {
    const once =
      hrefFollowingCamera("http://app.test/map?lat=1&lng=2&z=3", osaka) ?? "";
    expect(hrefFollowingCamera(once, osaka)).toBeNull();
  });
});
