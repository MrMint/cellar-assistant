import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  IN_VIEW_COUNT_CAP,
  IN_VIEW_LIST_CAP,
  inViewCountText,
  inViewRestWords,
} from "./in-view-count";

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

describe("the desktop list's foot (W2-D3, FR-3)", () => {
  test("the list cap sits under the count's cap", () => {
    assert.ok(IN_VIEW_LIST_CAP < IN_VIEW_COUNT_CAP);
  });
  test("past the count's cap it says more than, never an exact remainder", () => {
    assert.equal(
      inViewRestWords(10_001, IN_VIEW_LIST_CAP),
      "More than 5,000 other places in view. Zoom in to list them.",
    );
  });
  test("under the cap the rest is exact", () => {
    assert.equal(
      inViewRestWords(7_856, IN_VIEW_LIST_CAP),
      "2,856 more places in view. Zoom in to list them.",
    );
    assert.equal(
      inViewRestWords(101, 100),
      "1 more place in view. Zoom in to list them.",
    );
  });
  test("nothing when every place is listed", () => {
    assert.equal(inViewRestWords(882, 882), null);
  });
});
