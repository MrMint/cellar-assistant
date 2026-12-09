/**
 * W2-12: Recipes is a Cellars segment (RA-18 (3), IA §7). Cellars' segment
 * opens `/recipes`, so `/recipes` draws the same Cellars · Recipes pair,
 * Recipes lit, or the segment only works one way. (Here because the app
 * directory's tests are not in the package's test run.)
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactElement, ReactNode } from "react";

mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async () => ({}),
}));

const { CellarSegments } = await import("@/components/cellar/CellarSegments");
const { default: RecipesPage } = await import(
  "@/app/(authenticated)/recipes/(index)/page"
);

/** Every element in a (not yet rendered) server tree. */
function* elements(node: ReactNode): Generator<ReactElement> {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child);
    return;
  }
  if (node === null || typeof node !== "object" || !("props" in node)) return;
  const element = node as ReactElement<{ children?: ReactNode }>;
  yield element;
  yield* elements(element.props.children);
}

describe("/recipes (W2-12)", () => {
  test("draws the Cellars · Recipes segment with Recipes lit", async () => {
    const page = await RecipesPage({ searchParams: Promise.resolve({}) });
    const segments = [...elements(page)].filter(
      (element) => element.type === CellarSegments,
    );
    assert.deepEqual(
      segments.map(
        (element) => (element.props as { current?: string }).current,
      ),
      ["bar"],
    );
  });

  test("its loading shell draws the same pair, Recipes lit (H5-119)", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { RecipesShell } = await import("@/components/recipe/RecipeShells");
    const html = renderToStaticMarkup(<RecipesShell />);
    assert.match(html, /data-slot="cellar-segments"/);
    assert.match(html, /aria-current="page"[^>]*>Recipes</);
  });
});
