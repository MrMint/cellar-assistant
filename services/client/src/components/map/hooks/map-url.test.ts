import { describe, expect, it } from "bun:test";
import { kindsFromUrl, parseAsFlag, tierListIdsFromUrl } from "./map-url";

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
    expect(kindsFromUrl(["bar", "wine", "coffee"])).toEqual(["coffee", "bar"]);
    expect(kindsFromUrl([])).toEqual([]);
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
