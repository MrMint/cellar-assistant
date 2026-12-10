import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { formatDistanceIn } from "./units";

const NNBSP = " ";

describe("formatDistanceIn (FR-1 Units)", () => {
  test("kilometers: metres under one, a tenth under ten, whole past it", () => {
    assert.equal(formatDistanceIn(350, "km"), `350${NNBSP}m`);
    assert.equal(formatDistanceIn(1234, "km"), `1.2${NNBSP}km`);
    assert.equal(formatDistanceIn(12_400, "km"), `12${NNBSP}km`);
  });

  test("miles: a tenth under ten, whole past it", () => {
    assert.equal(formatDistanceIn(1609.344, "mi"), `1.0${NNBSP}mi`);
    assert.equal(formatDistanceIn(400, "mi"), `0.2${NNBSP}mi`);
    assert.equal(formatDistanceIn(20_000, "mi"), `12${NNBSP}mi`);
  });
});
