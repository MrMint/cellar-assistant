/**
 * Which tab is lit (RA-18, RA-19 (8)): the routes each tab owns, and the
 * pages that moved there from More.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  activeTab,
  BAR_TABS,
  barTabFor,
  isListMap,
  isTabRoot,
  LEADING_TABS,
  litTab,
  TRAILING_TABS,
} from "./nav";

describe("the five-slot bar (RA-18 (1))", () => {
  test("Home · Cellars · ＋ · Lists · Map: no Search, More or Me slot", () => {
    assert.deepEqual(
      [...LEADING_TABS, ...TRAILING_TABS].map((t) => t.label),
      ["Home", "Cellars", "Lists", "Map"],
    );
    assert.equal(BAR_TABS.length, 4);
  });

  test("Home is `/`; the search page lights Home, not a tab of its own", () => {
    assert.equal(litTab("/"), "home");
    assert.equal(litTab("/search"), "home");
    assert.equal(isTabRoot("/"), true);
    assert.equal(isTabRoot("/search"), false);
  });

  test("RA-20's keys: G H, G C, G L, G M (Map)", () => {
    assert.deepEqual(
      BAR_TABS.map((t) => t.keys),
      ["G H", "G C", "G L", "G M"],
    );
  });
});

describe("the new pages light the right tab", () => {
  test("/to-finish and /activity light Home; /makers lights Cellars", () => {
    assert.equal(litTab("/to-finish"), "home");
    assert.equal(litTab("/needs-details"), "home");
    assert.equal(litTab("/activity"), "home");
    assert.equal(litTab("/makers"), "cellars");
    assert.equal(litTab("/makers/m1"), "cellars");
  });
});

describe("an item's page lights Cellars (FI2-27)", () => {
  test("every kind's item route belongs to Cellars", () => {
    for (const kind of [
      "beers",
      "wines",
      "spirits",
      "coffees",
      "teas",
      "sakes",
    ]) {
      assert.equal(litTab(`/${kind}/i1`), "cellars", kind);
    }
  });
});

describe("More's rows go to their areas (RA-18 (2), (3))", () => {
  test("Recipes under Cellars, Rankings and the pinned lists under Lists", () => {
    assert.equal(litTab("/recipes"), "cellars");
    assert.equal(litTab("/recipes/r1"), "cellars");
    assert.equal(litTab("/rankings"), "lists");
    assert.equal(litTab("/favorites"), "lists");
    assert.equal(litTab("/want-to-try"), "lists");
  });

  test("Friends, Taste profile and Your recap are Me's", () => {
    assert.equal(activeTab("/friends"), "me");
    assert.equal(activeTab("/taste-profile/anything"), "me");
    assert.equal(activeTab("/recap"), "me");
  });
});

describe("the Me badge (kit-rules me-avatar)", () => {
  test("spells out one to nine, then reads 9+", async () => {
    const { badgeCount, meLabel } = await import("./overlays/ShellViewer");
    assert.equal(badgeCount(1), "1");
    assert.equal(badgeCount(9), "9");
    assert.equal(badgeCount(10), "9+");
    assert.equal(badgeCount(140), "9+");
    assert.equal(meLabel(0), "Me");
    assert.equal(meLabel(1), "Me, 1 friend request");
  });
});

describe("the phone bar's lit tab (FI-3)", () => {
  test("Me opened cold lights Home on the bar; any other tab is itself", () => {
    assert.equal(barTabFor("me"), "home");
    assert.equal(barTabFor("lists"), "lists");
    assert.equal(barTabFor(undefined), undefined);
  });
});

describe("DSB-21: a list's map lights Lists (the rail's half)", () => {
  test("/map?list= is the list's page; /map and an empty list= are Map", () => {
    assert.equal(litTab("/map", "?list=l1"), "lists");
    assert.equal(litTab("/map", "list=l1&sort=near"), "lists");
    assert.equal(litTab("/map", ""), "map");
    assert.equal(litTab("/map", "?list="), "map");
    assert.equal(litTab("/map"), "map");
    assert.equal(litTab("/places/p1", "?list=l1"), "map");
    assert.equal(isListMap("/map", "?list=l1"), true);
  });
});
