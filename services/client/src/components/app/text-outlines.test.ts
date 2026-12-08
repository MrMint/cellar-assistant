/**
 * The text-control outline sweep (FR-1, FR-21; F-163..F-166), on source.
 *
 * Owner rule: every control keeps a 3:1 fill or outline. The kit's text
 * variants carry it (interactive.test.tsx, F-163..F-166); this file holds the
 * two things outside `buttonVariants`: the glass surface's edge-2 swap and
 * the hand-rolled worded controls the walks and the sweep found bare.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("the glass takes the raised surfaces' edge-2 swap (W3-5, F-165)", () => {
  test("`.surface-glass` redefines edge-2 and dash as ink-3", () => {
    const css = read("../../app/globals.css");
    const glass = /\n\.surface-glass\s*\{([^}]*)\}/.exec(css);
    assert.ok(glass, "no `.surface-glass { … }` rule");
    assert.match(glass[1] ?? "", /--ca-edge-2:\s*var\(--ca-ink-3\);/);
    assert.match(glass[1] ?? "", /--ca-dash:\s*var\(--ca-ink-3\);/);
  });
});

describe("hand-rolled text controls keep a 3:1 outline (FR-1, FR-21)", () => {
  // Each worded control the walks found bare (W2-6, W3-5, W3-6, FI2-18), or
  // the sweep found beside them, that is not a kit `Button`: the element
  // around the anchor's last use must carry `border border-edge-2`.
  const cases: [file: string, anchor: string][] = [
    ["../cellar/list/CellarList.tsx", 'data-slot="cellar-edit"'],
    ["../../app/(authenticated)/cellars/(list)/DrinkSoonPanel.tsx", "See all"],
    ["../tier-list/TierListViewPage.tsx", 'data-slot="arrange-edit-order"'],
    ["../brand/BrandPicker.tsx", "Clear search"],
    ["../capture/which-one/CaptureStrip.tsx", '"Undo" : "Finish"'],
    ["../search/SearchRecents.tsx", "Clear\n"],
    ["../search/SearchPageLayout.tsx", "Cancel\n"],
    ["../search/ReadLabelInstead.tsx", "{label}\n      </Link>"],
    ["../drink-log/YourLog.tsx", "All {total} check-ins"],
    ["../../app/(authenticated)/(home)/WhereBlock.tsx", "Not here?"],
    ["../item/ItemHero.tsx", '"Less" : "More"'],
    ["../item/ItemPane.tsx", "Open the full page"],
    ["../bar/Availability.tsx", "Make now"],
  ];
  for (const [file, anchor] of cases)
    test(`${file.split("/").pop()}: ${anchor.trim()}`, () => {
      const text = read(file);
      const at = text.lastIndexOf(anchor);
      assert.ok(at > 0, `anchor not found: ${anchor}`);
      const open = Math.max(
        ...["<button", "<Link", "<PressLink", "<a "].map((t) =>
          text.lastIndexOf(t, at),
        ),
      );
      const element = text.slice(open, text.indexOf("</", at));
      assert.match(element, /\bborder border-edge-2\b/, element);
    });
});
