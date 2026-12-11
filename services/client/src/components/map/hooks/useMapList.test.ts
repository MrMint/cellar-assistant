/**
 * F-30 (FR-8): In view sends the kind chips as `kinds`, as the tiles do, so
 * its count is the count of the chip-filtered map.
 */
import { describe, expect, it } from "bun:test";
import { tileFiltersFor } from "../maplibre/tile-view";
import { inViewVariablesFor } from "./useMapList";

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
