import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { IN_VIEW_COUNT_CAP, inViewCountText } from "./in-view-count";

describe("In view's count (L10)", () => {
  test("exact below the cap", () => {
    assert.equal(inViewCountText(0), "0");
    assert.equal(inViewCountText(446), "446");
    assert.equal(inViewCountText(9_999), "9,999");
  });
  test("exact at the cap, 10,000+ only past it", () => {
    assert.equal(IN_VIEW_COUNT_CAP, 10_000);
    assert.equal(inViewCountText(9_999), "9,999");
    assert.equal(inViewCountText(10_000), "10,000");
    assert.equal(inViewCountText(10_001), "10,000+");
    assert.equal(inViewCountText(123_456), "10,000+");
  });
});
