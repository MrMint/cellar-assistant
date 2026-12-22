/**
 * Where the phone's tab bar shows (F-170, FR-2 / H-65): the Search boards
 * draw the tab bar on /search, so the shell keeps it there. It still steps
 * aside for capture and the full-screen routes.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as desktopHeader from "@/components/shell/DesktopHeader";
import { HEADER_SEARCH_SCOPES } from "@/components/shell/DesktopHeader";
import {
  addModeOf,
  contentLayout,
  hasDesktopHeader,
  isAddIndexRoute,
} from "./AppShell";

describe("L22: a cold /add at desktop width is the Add dialog", () => {
  test("only /add itself, not its children", () => {
    assert.equal(isAddIndexRoute("/add"), true);
    assert.equal(isAddIndexRoute("/add/"), true);
    assert.equal(isAddIndexRoute("/add/import"), false);
    assert.equal(isAddIndexRoute("/add/wine"), false);
    assert.equal(isAddIndexRoute("/cellars/a/items/add"), false);
  });
  test("?mode= carries Type it and Import, nothing else", () => {
    assert.equal(addModeOf("type"), "type");
    assert.equal(addModeOf("import"), "import");
    assert.equal(addModeOf("menu"), undefined);
    assert.equal(addModeOf(null), undefined);
  });
});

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

describe("the phone gutter on the map's pages (F-9, WALK-A-4)", () => {
  test("a scan's page gets the shell's gutter", () => {
    assert.equal(contentLayout("/map/scans/s1").padded, true);
  });
  test("the canvas and create-place (which pads itself) stay edge to edge", () => {
    assert.equal(contentLayout("/map").padded, false);
    assert.equal(contentLayout("/map/create-place").padded, false);
  });
});

describe("the desktop header (DSA-5, DSB-1)", () => {
  test("sits over every routed page, search and the map's pages included", () => {
    for (const path of [
      "/",
      "/cellars",
      "/tier-lists",
      "/map/scans",
      "/search",
      "/me",
    ]) {
      assert.equal(hasDesktopHeader(path), true, path);
    }
  });
  test("steps aside for capture and full-screen routes", () => {
    for (const path of ["/add", "/recipes/r1/make"]) {
      assert.equal(hasDesktopHeader(path), false, path);
    }
  });
  test("DESK-29: stays over the recap, which fills only a phone's screen", () => {
    assert.equal(hasDesktopHeader("/recap"), true);
    assert.equal(contentLayout("/recap").tabBar, false);
  });
  test("is not over the map canvas, whose search is its panel's (H5C-mapa-4)", () => {
    // Map-desktop.design.md: "Map has no 76 header across the content".
    assert.equal(hasDesktopHeader("/map"), false);
  });
  test("its scopes are A96's kinds in order, All first (F-28, L4)", () => {
    assert.deepEqual(
      HEADER_SEARCH_SCOPES.map((s) => s.scope),
      [null, "items", "places", "lists", "recipes", "brands", "cellars"],
    );
    assert.deepEqual(
      HEADER_SEARCH_SCOPES.map((s) => s.label),
      ["All", "Items", "Places", "Lists", "Recipes", "Makers", "Cellars"],
    );
  });
  test("the header keeps no query-string recents (F-149, C-core-9)", () => {
    // Recents live in search/search-recents.ts (entries, per viewer); the
    // header's deprecated string list is gone.
    assert.equal("withRecent" in desktopHeader, false);
  });
});
