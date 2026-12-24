/**
 * F-109, F-129, F-152, F-155 (FR-7, FR-10): the desktop section heads, the
 * lists' 20/24 titles, the item hero and the verdict numeral use the t-*
 * scale, not raw `text-[…]` / `leading-[…]` sizes (AGENTS § Type).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(`${SRC}${path}`, "utf8");

const FILES = {
  lists: "components/tier-list/TierListsPage.tsx",
  listCard: "components/tier-list/lists/ListCard.tsx",
  filter: "components/tier-list/desktop/ListFilterPanel.tsx",
  cellarCard: "components/cellar/list/CellarIndexCard.tsx",
  indexCard: "components/cellar/list/index-card.ts",
  drinkSoon: "app/(authenticated)/cellars/(list)/DrinkSoonPanel.tsx",
  itemPage: "components/item/ItemPageView.tsx",
  itemHero: "components/item/ItemHero.tsx",
} as const;

const RAW_SIZE = /(?:text|leading)-\[\d+px\]/g;

describe("no raw type sizes in the polish files", () => {
  for (const [key, path] of Object.entries(FILES)) {
    test(`${key}: no text-[Npx] / leading-[Npx]`, () => {
      assert.deepEqual(read(path).match(RAW_SIZE) ?? [], [], path);
    });
  }
});

describe("the swaps land on the named utilities", () => {
  test("desktop section heads use t-section (FR-7)", () => {
    assert.match(read(FILES.lists), /md:t-section(?!-)/);
    assert.match(read(FILES.listCard), /md:t-section(?!-)/);
    assert.match(read(FILES.cellarCard), /md:t-section(?!-)/);
    assert.match(read(FILES.indexCard), /CELLARS_SECTION_HEAD =\s*"t-section /);
  });

  test("VA-6: every section head of the cellar page is that one style", () => {
    for (const file of ["Shelves", "ListBody", "AddedToday"]) {
      const source = read(`components/cellar/list/${file}.tsx`);
      assert.match(source, /className=\{(?:cn\()?CELLARS_SECTION_HEAD/, file);
      // `text-xl` is no size here: the head fell back to 16 px.
      assert.doesNotMatch(source, /\btext-xl\b|<h2[^>]*\bt-title\b/, file);
    }
  });

  test("the 20/24 light titles use t-section-sm", () => {
    const lists = read(FILES.lists);
    assert.match(lists, /md:\[&_\[data-slot=empty-title\]\]:t-section-sm/);
    assert.match(lists, /md:t-section-sm/);
    assert.match(read(FILES.filter), /t-section-sm/);
  });

  test("the verdict numeral uses t-display, the hero name t-large (F-152)", () => {
    assert.match(read(FILES.itemPage), /\[&_\.t-score\]:t-display/);
    assert.doesNotMatch(read(FILES.itemPage), /\[&_\.t-score\]:tracking-/);
    assert.match(read(FILES.itemHero), /"t-large /);
  });
});
