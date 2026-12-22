/**
 * F-162 (A113, L5): desktop shows Back, not a breadcrumb trail, and AppBar
 * ignores `breadcrumbs`; the recipe page no longer passes one.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { RecipeTitle } from "./RecipePageParts";

const source = readFileSync(
  new URL("./RecipeDetails.tsx", import.meta.url),
  "utf8",
);

describe("RecipeDetails' app bar (F-162)", () => {
  test("passes no retired breadcrumbs", () => {
    assert.doesNotMatch(source, /breadcrumbs=/);
  });
});

describe("RecipeTitle (R-56)", () => {
  test("is as wide as its longest word before its actions share the line", () => {
    const html = renderToStaticMarkup(
      <RecipeTitle title="Old Fashioned" actions={<button type="button" />} />,
    );
    const heading = /<h1 class="([^"]*)"/.exec(html)?.[1]?.split(" ") ?? [];
    // A basis of the longest word: the row wraps when it doesn't fit.
    assert.ok(heading.includes("w-min") && heading.includes("grow"));
    // `flex-1` is a basis of 0, which squeezed the name instead.
    assert.ok(!heading.includes("flex-1"));
    // One word wider than the whole line still breaks.
    assert.ok(heading.includes("min-w-0") && heading.includes("break-words"));
  });
});
