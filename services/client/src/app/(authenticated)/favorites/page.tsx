import type { Metadata } from "next";
import {
  favoritePlaceRow,
  favoriteRowFromNode,
  favoritesVariables,
} from "@/components/favorites/adapter";
import { Favorites } from "@/components/favorites/Favorites";
import {
  FAVORITES_PAGE_SIZE,
  FavoritePlacesQuery,
  FavoritesQuery,
} from "@/components/favorites/fragments";
import {
  LovedCountsQuery,
  lovedCountsOf,
} from "@/components/favorites/loved-counts";
import {
  LOVED_RECIPES_PAGE_SIZE,
  LovedRecipesQuery,
  lovedKindFromParam,
  lovedRecipesPage,
} from "@/components/favorites/loved-recipes";
import { apiServerQuery } from "@/lib/api/urql-server";
import { toPage } from "@/lib/paging/paged-connection";
import { parseTypesParam } from "@/utilities/types-param";

/**
 * `/favorites` — Lists › Favorites (Social-Lists `pin-favorites`, `pin-empty`
 * on a first-run account). One page: the drinks for the URL's `?types=`
 * kind, the loved recipes (D9) and the favorite places (LISTS-3), which the
 * strip's Recipe and Place cells (`?kind=recipes`, `?kind=places`) show alone
 * and All lists after the drinks.
 *
 * `me` is null for a session that ended between the `(authenticated)`
 * layout's check and this read: that is a message, not a throw (the old page
 * said "User not found").
 */
export const metadata: Metadata = { title: "Favorites" };

export default async function FavoritesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const noDrinks = lovedKindFromParam(params.kind) !== "drinks";
  const raw = params.types;
  const types = noDrinks
    ? []
    : parseTypesParam(typeof raw === "string" ? raw : null);
  // F-135: the count and the strip's counts, read once (a failed read shows none).
  const [counts, recipes, places, data] = await Promise.all([
    apiServerQuery(LovedCountsQuery, {}).then(
      (answer) => lovedCountsOf(answer.me),
      () => null,
    ),
    apiServerQuery(LovedRecipesQuery, {
      first: LOVED_RECIPES_PAGE_SIZE,
      after: null,
    }).then(
      (answer) => lovedRecipesPage(answer.lovedRecipes),
      () => null,
    ),
    apiServerQuery(FavoritePlacesQuery, {
      first: FAVORITES_PAGE_SIZE,
      after: null,
    }).then(
      (answer) =>
        answer.me
          ? toPage(answer.me.favoritePlaces, (edge) =>
              favoritePlaceRow(edge.node),
            )
          : null,
      () => null,
    ),
    noDrinks
      ? null
      : apiServerQuery(FavoritesQuery, favoritesVariables(types, null)),
  ]);

  if (data !== null && (data.me === null || data.me === undefined)) {
    return (
      <p className="t-body text-ink-2">
        Your session has expired for this part of the app. Sign in again to see
        what you love.
      </p>
    );
  }

  return (
    <Favorites
      initialPage={
        data?.me
          ? toPage(data.me.favorites, (edge) => favoriteRowFromNode(edge.node))
          : null
      }
      initialTypes={types}
      initialRecipes={recipes?.ok ? recipes.data : null}
      initialPlaces={places}
      counts={counts}
    />
  );
}
