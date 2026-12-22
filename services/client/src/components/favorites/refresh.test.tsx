/**
 * R-14: Favorites stays mounted behind the item page. A heart turned off there
 * refreshes the pages, and the rows follow the refreshed props with the count,
 * for drinks, recipes and places alike.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { FavoriteGridRow, FavoritePlaceRow } from "./adapter";
import type { LovedRecipeRow } from "./loved-recipes";

GlobalRegistrator.register({ url: "http://localhost/favorites" });
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
mock.module("next/image", () => ({ default: () => <span /> }));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/favorites",
  useSearchParams: () => new URLSearchParams(),
}));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { Client, fetchExchange, Provider } = await import("urql");
const { FavoritesClient } = await import("./FavoritesClient");

const client = new Client({
  url: "http://test.invalid",
  exchanges: [fetchExchange],
  preferGetMethod: false,
  fetch: (async () => {
    reads += 1;
    return Response.json({ errors: [{ message: "down" }] });
  }) as unknown as typeof fetch,
});
let reads = 0;
const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(async () => act(async () => root.unmount()));

const page = <T,>(rows: T[]) => ({
  rows,
  endCursor: null,
  hasNextPage: false,
  totalCount: rows.length,
});
const drink = (id: string): FavoriteGridRow => ({
  type: "WINE",
  item: { id, itemId: id, name: `Drink ${id}`, myScore: null },
});
const recipe = (id: string): LovedRecipeRow => ({
  id,
  name: id,
  href: `/recipes/${id}`,
  description: "Recipe",
  imageUrl: null,
  loved: true,
});
const place = (id: string): FavoritePlaceRow => ({
  key: `place:${id}`,
  href: `/places/${id}`,
  name: id,
  meta: "Place",
  photoUrl: null,
});
const draw = (drinks: string[], recipes: string[], places: string[]) =>
  act(async () =>
    root.render(
      <Provider value={client}>
        <FavoritesClient
          initialPage={page(drinks.map(drink))}
          initialTypes={[]}
          initialRecipes={page(recipes.map(recipe))}
          initialPlaces={page(places.map(place))}
          counts={{
            drinks: drinks.length,
            recipes: recipes.length,
            places: places.length,
            beer: 0,
            wine: drinks.length,
            spirit: 0,
            coffee: 0,
            sake: 0,
            tea: 0,
          }}
        />
      </Provider>,
    ),
  );
const keys = () =>
  [...host.querySelectorAll("[data-key]")].map((el) =>
    el.getAttribute("data-key"),
  );

test("the rows follow a refresh, with the count", async () => {
  await draw(["a", "b"], ["r1"], []);
  assert.deepEqual(keys(), ["a", "b", "recipe:r1"]);
  await draw(["b"], ["r2", "r1"], ["p1"]);
  assert.deepEqual(keys(), ["b", "recipe:r2", "recipe:r1", "place:p1"]);
  assert.match(host.textContent ?? "", /4 items/);
});

test("no heart is on this page, so a refresh never takes a row for a tap here", async () => {
  const own = createRoot(host);
  await act(async () =>
    own.render(
      <Provider value={client}>
        <FavoritesClient
          initialPage={page([drink("a")])}
          initialTypes={[]}
          initialRecipes={page([recipe("r1")])}
          initialPlaces={page([place("p1")])}
        />
      </Provider>,
    ),
  );
  assert.equal(keys().length, 3);
  // A row only opens its page. If a heart is ever added here, its row must
  // stay, unhearted, until the next visit.
  assert.equal(host.querySelector("[data-key] button"), null);
  await act(async () => own.unmount());
});

test("a refresh that can't be finished offers Try again, with every page held (R-29)", async () => {
  const own = createRoot(host);
  const drawPage = (initialPage: ReturnType<typeof page<FavoriteGridRow>>) =>
    act(async () => {
      own.render(
        <Provider value={client}>
          <FavoritesClient
            initialPage={initialPage}
            initialTypes={[]}
            initialRecipes={page([recipe("r1")])}
            initialPlaces={page([])}
          />
        </Provider>,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  const again = () =>
    [...host.querySelectorAll("button")].find(
      (el) => el.textContent === "Try again",
    );
  await drawPage(page(["a", "b", "c"].map(drink)));
  assert.equal(again(), undefined);
  reads = 0;
  await drawPage({
    ...page([drink("b")]),
    endCursor: "b",
    hasNextPage: true,
  } as never);
  assert.equal(reads, 1);
  // The rows stay, the recipes under them too, and the read can be finished.
  assert.deepEqual(keys(), ["a", "b", "c", "recipe:r1"]);
  assert.ok(again(), "no way to finish the read");
  await act(async () => {
    again()?.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.equal(reads, 2);
  assert.ok(again());
  await act(async () => own.unmount());
});
