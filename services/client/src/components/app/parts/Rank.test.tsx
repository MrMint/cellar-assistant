/** Band names are sentence case (FR-10, W-a-17): "Very good". */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BANDS, bandName } from "./Rank";

describe("band names (FR-10)", () => {
  test("band 4 reads Very good", () => {
    assert.equal(bandName(4), "Very good");
  });

  test("every band name is sentence case", () => {
    for (const { name } of BANDS)
      assert.equal(name, name.charAt(0) + name.slice(1).toLowerCase(), name);
  });
});
