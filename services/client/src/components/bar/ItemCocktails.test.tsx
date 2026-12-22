/** VD-10: "What can I make" on an item page is a 44 px target on a phone. */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("urql", () => ({
  useQuery: () => [
    {
      data: {
        item: {
          __typename: "QueryItemSuccess",
          data: {
            cocktails: {
              useItUp: false,
              total: 1,
              recipes: {
                edges: [{ node: { recipeId: "r1", name: "Negroni" } }],
              },
            },
          },
        },
      },
    },
  ],
}));
mock.module("./queries", () => ({ ItemCocktailsQuery: {} }));
mock.module("./BarRecipeRow", () => ({ BarRecipeRow: () => null }));
const { ItemCocktails } = await import("./ItemCocktails");

test("the link's tap area is 44 px tall whatever its line height", () => {
  const link = renderToStaticMarkup(
    <ItemCocktails itemId="i1" type="COFFEE" />,
  ).match(/<a[^>]*href="\/recipes\/bar"[^>]*>/)?.[0];
  assert.ok(link !== undefined);
  assert.match(link, /after:absolute/);
  assert.match(link, /after:h-11/);
  // More below than this and the first recipe row covers it (seen: 40 px).
  assert.match(link, /after:-bottom-2(?![.\d])/);
});
