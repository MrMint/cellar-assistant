/**
 * F-12 (WALK-B-6): on a phone, a place opened by a `?placeId=` deep link (or
 * just created, or a pin off the list) gets the same card as a list tap.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PlaceResult } from "../types";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/map",
  useSearchParams: () => new URLSearchParams(),
}));

const { quickLookFor } = await import("./PlaceQuickLook");

const place = (id: string) => ({ id, name: `Place ${id}` }) as PlaceResult;
const list = [place("a"), place("b"), place("c")];

describe("quickLookFor (F-12)", () => {
  test("a list tap shows the list's card at its row", () => {
    assert.deepEqual(quickLookFor(list, "b", null), { places: list, index: 1 });
  });
  test("a deep-linked place on the list opens the same card, with the list's pager", () => {
    assert.deepEqual(quickLookFor(list, null, place("c")), {
      places: list,
      index: 2,
    });
  });
  test("a deep-linked place off the list opens a card of its own", () => {
    const linked = place("z");
    assert.deepEqual(quickLookFor(list, null, linked), {
      places: [linked],
      index: 0,
    });
  });
  test("nothing peeked or selected: no card", () => {
    assert.equal(quickLookFor(list, null, null), null);
  });
});
