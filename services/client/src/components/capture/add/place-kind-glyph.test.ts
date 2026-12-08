import { describe, expect, test } from "bun:test";
import { KIND_ICON } from "../NewPlaceSheet";
import { ShopBag } from "./camera-glyphs";

describe("place kind glyphs (H5-94)", () => {
  test("Shop is the board's bag, not a storefront", () => {
    expect(KIND_ICON.Shop).toBe(ShopBag);
  });
});
