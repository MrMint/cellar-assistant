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
import { ShellBar, TierListShell } from "./RouteShells";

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
