import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { offeredCellar } from "./offer";

describe("not-yours sheet's offer (H5-189, FR-27)", () => {
  test("offers the home cellar, not the first", () => {
    const own = [
      { id: "basement", name: "Basement Racks" },
      { id: "home", name: "Home Cellar", home: true },
    ];
    assert.equal(offeredCellar(own)?.id, "home");
  });
  test("the first when none is home; none when you have none", () => {
    assert.equal(offeredCellar([{ id: "a" }, { id: "b" }])?.id, "a");
    assert.equal(offeredCellar([]), null);
  });
});
