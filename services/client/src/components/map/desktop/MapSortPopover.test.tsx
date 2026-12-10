/** F-189: the board's four orders (Map-desktop `sort-open`). */
import { describe, expect, it } from "bun:test";
import { MAP_SORTS, mapSortLabel } from "./MapSortPopover";

describe("MAP_SORTS (F-189)", () => {
  it("offers the board's four orders, Recently added last", () => {
    expect(MAP_SORTS.map((option) => option.label)).toEqual([
      "Nearest",
      "By rank",
      "Name",
      "Recently added",
    ]);
  });

  it("names the added order on the sort button", () => {
    expect(mapSortLabel("added")).toBe("Recently added");
  });
});
