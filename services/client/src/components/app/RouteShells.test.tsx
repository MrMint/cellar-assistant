/**
 * F-49 (WALK-A-11, WALK-B-15): a loading shell draws Back as AppBar does,
 * a chevron at the left edge, not an arrow, so the swap to the real page
 * does not change the Back control's look.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RecipeDetailShell } from "@/components/recipe/RecipeShells";
import { ShellBar, TierListShell, TierListsShell } from "./RouteShells";

const html = (node: ReactNode) => renderToStaticMarkup(node);

describe("the shells' Back is AppBar's chevron (F-49)", () => {
  const shells = [
    ["shell bar", <ShellBar key="b" title="Friends" />],
    ["tier list", <TierListShell key="t" />],
    ["recipe", <RecipeDetailShell key="r" />],
  ] as const;

  for (const [name, node] of shells) {
    test(`${name}: a chevron, never an arrow`, () => {
      const markup = html(node);
      assert.match(markup, /lucide-chevron-left/);
      assert.doesNotMatch(markup, /lucide-arrow-left/);
    });
  }

  test("the recipe shell's Back sits where AppBar's does (-ml-3)", () => {
    assert.match(
      html(<RecipeDetailShell />),
      /<span class="-ml-3 [^"]*"><svg[^>]*lucide-chevron-left/,
    );
  });
});

describe("the Lists shell keeps its shape (H-27)", () => {
  const markup = html(<TierListsShell />);

  test("the title is the page's large one", () => {
    assert.match(markup, /<p class="t-large[^"]*">Lists<\/p>/);
  });

  test("only the divider between pins is inset, not the row", () => {
    const pins = markup.slice(markup.indexOf("shell-pins"));
    assert.doesNotMatch(pins, /ml-\[52px\]/);
    assert.equal(pins.match(/left-13 h-px/g)?.length, 2);
  });

  test("every placeholder is inside ShellBlocks, so none outlives the wait", () => {
    // What LoadingShell hides once the load has failed.
    const template = markup.split(
      /(?=<div aria-hidden="true" data-slot="shell-blocks")/,
    );
    assert.doesNotMatch(template[0] ?? "", /data-slot="skeleton"/);
    for (const part of template.slice(1)) {
      let depth = 0;
      let end = part.length;
      for (const tag of part.matchAll(/<(\/?)div\b[^>]*>/g)) {
        depth += tag[1] === "/" ? -1 : 1;
        if (depth === 0) {
          end = tag.index;
          break;
        }
      }
      assert.doesNotMatch(part.slice(end), /data-slot="skeleton"/);
    }
  });
});
