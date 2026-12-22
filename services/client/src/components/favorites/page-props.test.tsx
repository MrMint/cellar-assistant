/**
 * V3-1: `/favorites` failed for anyone with a favorite place, because the page
 * handed a row's icon, a component, from the server to a client component.
 * What a server page hands over must survive serialising.
 */
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReactElement } from "react";
import { FavoritePlacesQuery, FavoritesQuery } from "./fragments";
import { LovedRecipesQuery } from "./loved-recipes";

const connection = (nodes: readonly object[]) => ({
  totalCount: nodes.length,
  pageInfo: { hasNextPage: false, endCursor: null },
  edges: nodes.map((node, i) => ({ cursor: String(i), node })),
});

const place = {
  id: "p1",
  name: "The Wine Bar",
  displayName: null,
  primaryCategory: "wine_bar",
  locality: "Madison",
  photos: connection([]),
};

mock.module("@/lib/api/urql-server", () => ({
  apiServerQuery: async (query: unknown) => {
    if (query === FavoritePlacesQuery) {
      return {
        me: { id: "u1", favoritePlaces: connection([{ id: "f1", place }]) },
      };
    }
    if (query === FavoritesQuery) {
      return { me: { id: "u1", favorites: connection([]) } };
    }
    if (query === LovedRecipesQuery) return { lovedRecipes: null };
    return { me: null };
  },
}));

const { default: FavoritesPage } = await import(
  "@/app/(authenticated)/favorites/page"
);

test("the props /favorites hands its client component can be serialised", async () => {
  const view = (await FavoritesPage({
    searchParams: Promise.resolve({}),
  })) as ReactElement<{ initialPlaces: { rows: { name: string }[] } | null }>;
  assert.equal(view.props.initialPlaces?.rows[0]?.name, "The Wine Bar");
  // A function or a component throws here, as it does in the server render.
  assert.doesNotThrow(() => structuredClone(view.props));
});
