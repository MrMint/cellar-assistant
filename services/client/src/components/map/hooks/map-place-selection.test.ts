import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { urlClosedPlace } from "./useMapPlaceSelection";

describe("the URL closing the open place (F-190)", () => {
  test("a pick whose ?placeId= has not landed yet does not close it", () => {
    // Desktop: the pane opened on the pick, and the URL's placeId was still
    // null for a render; closing on that closed the pane at once.
    assert.equal(urlClosedPlace(null, null, null), false);
  });

  test("Back, taking ?placeId= away, closes it", () => {
    assert.equal(urlClosedPlace("p1", null, null), true);
  });

  test("a placeId arriving or changing never closes it", () => {
    assert.equal(urlClosedPlace(null, "p1", "p1"), false);
    assert.equal(urlClosedPlace("p1", "p2", "p2"), false);
    assert.equal(urlClosedPlace("p1", "p1", "p1"), false);
  });

  test("F-139: a stale read of none, while the address bar still holds the place, does not close it", () => {
    // First open from closed: nuqs has written ?placeId=p1, and one render
    // reads Next's not-yet-updated search params (none).
    assert.equal(urlClosedPlace("p1", null, "p1"), false);
  });
});
