/**
 * R-483: from `md` the desktop header's title starts 32 px in and the
 * scroller pads 16, so a page whose column starts at the left adds
 * `md:px-4` and shares the title's edge. Its loading shell does too.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../", import.meta.url));

for (const [page, file] of [
  ["Me", "components/user/MeHub.tsx"],
  ["search", "app/(authenticated)/search/page.tsx"],
  ["search, loading", "components/search/SearchLandingShell.tsx"],
  ["activity", "app/(authenticated)/activity/page.tsx"],
  ["activity, loading", "components/app/RouteShells.tsx"],
  ["the cellars index", "components/cellar/Cellars.tsx"],
  ["the cellars index, loading", "components/cellar/CellarsShell.tsx"],
  ["the lists index", "components/tier-list/TierListsPage.tsx"],
  [
    "the lists index, loading",
    "components/tier-list/lists/ListsIndexLoading.tsx",
  ],
  ["recipes", "app/(authenticated)/recipes/(index)/page.tsx"],
  ["recipes, loading", "components/recipe/RecipeShells.tsx"],
  ["a list", "components/tier-list/TierListViewPage.tsx"],
  [
    "a list, loading",
    "app/(authenticated)/tier-lists/[tierListId]/loading.tsx",
  ],
  [
    "a list that didn't load",
    "app/(authenticated)/tier-lists/[tierListId]/ListLoadError.tsx",
  ],
] as const)
  test(`${page} starts at the header title's edge (R-483)`, () => {
    assert.match(readFileSync(`${SRC}${file}`, "utf8"), /"[^"]*\bmd:px-4\b/);
  });
