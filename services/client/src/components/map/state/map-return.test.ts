/**
 * MAP-13: Back from a place's page finds the card and the sheet's height on
 * the history entry they were left on, and a fresh map finds nothing.
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) {
  GlobalRegistrator.register({ url: "http://localhost/map" });
}
type DeskReturn = import("./map-return").DeskReturn;
const { readDeskReturn, readMapReturn, writeDeskReturn, writeMapReturn } =
  await import("./map-return");

// happy-dom keeps no history state, so the entry is stood in for.
let state: unknown = null;
Object.defineProperty(window.history, "state", { get: () => state });
window.history.replaceState = (next: unknown) => {
  state = next;
};

beforeEach(() => {
  state = { tree: "next" };
  window.sessionStorage.clear();
});

test("the entry it was left on opens as it was, keeping the router's state", () => {
  writeMapReturn({ peekId: "p1", detent: "full" });
  assert.equal((state as { tree?: string }).tree, "next");
  assert.deepEqual(readMapReturn(), { peekId: "p1", detent: "full" });
});

test("a new entry opens as new", () => {
  writeMapReturn({ peekId: "p1", detent: "full" });
  state = { tree: "next" };
  assert.equal(readMapReturn(), null);
});

test("a desk's picks and list come back on their own entry only (R-528)", () => {
  const left = {
    picks: ["a", "b", "c"],
    places: [
      {
        id: "a",
        name: "Alpha",
        primary_category: "cafe",
        categories: ["cafe"],
        location: { coordinates: [-93.2, 44.9] },
      },
    ],
    pickMode: false,
    planOpen: false,
    view: "list",
    sort: "rank",
    top: 640,
  } satisfies DeskReturn;
  writeDeskReturn(left);
  assert.deepEqual(readDeskReturn(), left);
  // The phone's card is kept beside it, on the same entry.
  writeMapReturn({ peekId: "p1", detent: "rest" });
  assert.deepEqual(readDeskReturn(), left);
  state = { tree: "next" };
  assert.equal(readDeskReturn(), null);
});
