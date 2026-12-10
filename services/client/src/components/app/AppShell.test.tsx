/**
 * Where the phone's tab bar shows (F-170, FR-2 / H-65): the Search boards
 * draw the tab bar on /search, so the shell keeps it there. It still steps
 * aside for capture and the full-screen routes.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  HEADER_SEARCH_SCOPES,
  withRecent,
} from "@/components/shell/DesktopHeader";
import { contentLayout, hasDesktopHeader } from "./AppShell";

describe("the tab bar", () => {
  test("shows on /search (the board wins)", () => {
    assert.equal(contentLayout("/search").tabBar, true);
    assert.equal(contentLayout("/").tabBar, true);
  });
  test("steps aside for capture and full-screen routes", () => {
    assert.equal(contentLayout("/add").tabBar, false);
    assert.equal(contentLayout("/recap").tabBar, false);
    assert.equal(contentLayout("/recipes/r1/make").tabBar, false);
  });
});

describe("the desktop header (DSA-5, DSB-1)", () => {
  test("sits over every routed page, the map and search included", () => {
    for (const path of [
      "/",
      "/cellars",
      "/tier-lists",
      "/map",
      "/search",
      "/me",
    ]) {
      assert.equal(hasDesktopHeader(path), true, path);
    }
  });
  test("steps aside for capture and full-screen routes", () => {
    for (const path of ["/add", "/recap", "/recipes/r1/make"]) {
      assert.equal(hasDesktopHeader(path), false, path);
    }
  });
  test("its scopes are A96's kinds in order, All first (F-28, L4)", () => {
    assert.deepEqual(
      HEADER_SEARCH_SCOPES.map((s) => s.scope),
      [null, "items", "places", "lists", "recipes", "brands", "bottles"],
    );
    assert.deepEqual(
      HEADER_SEARCH_SCOPES.map((s) => s.label),
      ["All", "Items", "Places", "Lists", "Recipes", "Makers", "Cellars"],
    );
  });
  test("a search goes to the top of Recent, once, five at most", () => {
    assert.deepEqual(withRecent(["a", "b"], "b"), ["b", "a"]);
    assert.deepEqual(withRecent(["1", "2", "3", "4", "5"], "6"), [
      "6",
      "1",
      "2",
      "3",
      "4",
    ]);
  });
});
