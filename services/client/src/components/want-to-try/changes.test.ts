/**
 * The in-page change bus (X08): a confirmed Save reaches every listener, and
 * the want-to-go set follows the server's list with the changes since
 * applied on top. The map's badge on those places is tested with its layer
 * (`map/maplibre/places-layers.test.ts`).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  announceWantToTry,
  onWantToTryChange,
  withPlaceOverrides,
} from "./changes";

describe("announceWantToTry / onWantToTryChange", () => {
  test("every listener hears a change, keyed like the API, until it unsubscribes", () => {
    const heard: string[] = [];
    const off = onWantToTryChange((change) =>
      heard.push(`${change.key}=${String(change.saved)}`),
    );
    announceWantToTry({ kind: "PLACE", placeId: "p1" }, true);
    announceWantToTry({ kind: "ITEM", itemType: "TEA", itemId: "t1" }, false);
    off();
    announceWantToTry({ kind: "RECIPE", recipeId: "r1" }, true);
    assert.deepEqual(heard, ["place:p1=true", "tea:t1=false"]);
  });
});

describe("withPlaceOverrides", () => {
  test("adds and removes place ids; ignores other kinds", () => {
    const ids = withPlaceOverrides(
      ["a", "b"],
      new Map([
        ["place:b", false],
        ["place:c", true],
        ["wine:a", false],
      ]),
    );
    assert.deepEqual([...ids].sort(), ["a", "c"]);
  });
});
