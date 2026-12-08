/**
 * Render tests for `/favorites` (Social-Lists `pin-favorites`, F-43, and
 * `pin-empty`, F-45): the title with "n items", the type strip with a Recipe
 * cell, one inset list whose rows lead with the owner's stars; and, with
 * nothing loved, the heart disc, "No favorites yet" and "Go to Cellars" with
 * no strip. No Drinks/Recipes segment, no chips, no photo-card grid.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Client, Provider } from "urql";
import { stripStyleBlocks } from "@/test-support/markup";
import type { FavoriteGridRow } from "./adapter";
import type { LovedRecipeRow } from "./loved-recipes";

mock.module("next/image", () => ({
  default: (props: { alt: string }) => (
    <span data-next-image="art" data-alt={props.alt} />
  ),
}));
let search = "";
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/favorites",
  useSearchParams: () => new URLSearchParams(search),
}));

const { FavoritesClient } = await import("./FavoritesClient");

const client = new Client({
  url: "http://test.invalid/graphql",
  exchanges: [],
});
const render = (node: ReactNode) =>
  stripStyleBlocks(
    renderToStaticMarkup(<Provider value={client}>{node}</Provider>),
  );

const page = <T,>(rows: T[]) => ({
  rows,
  endCursor: null,
  hasNextPage: false,
  totalCount: rows.length,
});

const drink = (
  id: string,
  type: FavoriteGridRow["type"],
  myScore: number | null,
  maker?: string,
): FavoriteGridRow => ({
  type,
  maker,
  item: { id, itemId: id, name: `Drink ${id}`, myScore },
});

const recipe: LovedRecipeRow = {
  id: "r1",
  name: "Recipe r1",
  href: "/recipes/r1",
  description: "Recipe · 4 min",
  imageUrl: null,
  loved: true,
};

const counts = {
  drinks: 2,
  recipes: 1,
  beer: 0,
  wine: 1,
  spirit: 0,
  coffee: 1,
  sake: 0,
  tea: 0,
};

const cellsOf = (html: string) =>
  [
    ...html.matchAll(
      /aria-pressed="(true|false)"[^>]*>(?:<[^>]+>)*([0-9]+)<\/span><\/span><span class="t-micro">([^<]+)</g,
    ),
  ].map((m) => `${m[2]} ${m[3]}${m[1] === "true" ? " *" : ""}`);

describe("FavoritesClient (pin-favorites)", () => {
  test("n items, the strip with Recipe, one inset list led by the owner's stars", () => {
    search = "";
    const html = render(
      <FavoritesClient
        initialPage={page([
          drink("c", "COFFEE", 4.5, "Roaster"),
          drink("w", "WINE", null),
        ])}
        initialTypes={[]}
        initialRecipes={page([recipe])}
        counts={counts}
      />,
    );
    assert.match(html, /<h1[^>]*>Favorites<\/h1>/);
    assert.match(html, /aria-label="Back to Lists"/);
    assert.match(html, />3 items</);
    assert.deepEqual(cellsOf(html), [
      "3 All *",
      "1 Wine",
      "1 Coffee",
      "1 Recipe",
    ]);
    assert.doesNotMatch(html, /role="radiogroup"|data-slot="filter-chip"/);
    assert.equal(html.match(/data-slot="inset-section"/g)?.length, 1);
    // Newest first as the server gave them, then the recipes.
    assert.deepEqual(
      [...html.matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]),
      ["c", "w", "recipe:r1"],
    );
    assert.match(html, /4\.5<\/span>.*?your rating.*?Coffee · Roaster/);
    assert.match(html, />Recipe · 4 min</);
    assert.match(html, /href="\/coffees\/c"/);
    assert.match(html, /href="\/recipes\/r1"/);
  });

  test("?kind=recipes lights Recipe and lists only the recipes", () => {
    search = "kind=recipes";
    const html = render(
      <FavoritesClient
        initialPage={null}
        initialTypes={[]}
        initialRecipes={page([recipe])}
        counts={counts}
      />,
    );
    assert.ok(cellsOf(html).includes("1 Recipe *"));
    assert.deepEqual(
      [...html.matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]),
      ["recipe:r1"],
    );
  });
});

describe("FavoritesClient (pin-empty)", () => {
  test("nothing loved: the heart disc, No favorites yet, Go to Cellars; no strip, no count", () => {
    search = "";
    const html = render(
      <FavoritesClient
        initialPage={page([])}
        initialTypes={[]}
        initialRecipes={page([])}
        counts={{ ...counts, drinks: 0, recipes: 0, wine: 0, coffee: 0 }}
      />,
    );
    assert.match(html, /data-slot="pinned-empty"/);
    assert.match(html, /rounded-full bg-raised/, "the 96 disc");
    assert.match(html, />No favorites yet</);
    assert.match(html, /href="\/cellars"[^>]*>Go to Cellars/);
    assert.doesNotMatch(html, /data-slot="count-filters"/);
    assert.doesNotMatch(html, /items</);
    assert.doesNotMatch(html, /Tap the heart/);
  });
});
