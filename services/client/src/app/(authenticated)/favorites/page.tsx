import type { Metadata } from "next";
import {
  favoriteRowFromNode,
  favoritesVariables,
} from "@/components/favorites/adapter";
import { Favorites } from "@/components/favorites/Favorites";
import { FavoritesQuery } from "@/components/favorites/fragments";
import { LovedCountsQuery } from "@/components/favorites/loved-counts";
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
 * kind, and the loved recipes (D9), which the strip's Recipe cell
 * (`?kind=recipes`) shows alone and All lists after the drinks.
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
  const recipesOnly = lovedKindFromParam(params.kind) === "recipes";
  const raw = params.types;
  const types = recipesOnly
    ? []
    : parseTypesParam(typeof raw === "string" ? raw : null);
  // F-135: the count and the strip's counts, read once (a failed read shows none).
  const [counts, recipes, data] = await Promise.all([
    apiServerQuery(LovedCountsQuery, {}).then(
      (answer) => answer.me?.lovedCounts ?? null,
      () => null,
    ),
    apiServerQuery(LovedRecipesQuery, {
      first: LOVED_RECIPES_PAGE_SIZE,
      after: null,
    }).then(
      (answer) => lovedRecipesPage(answer.lovedRecipes),
      () => null,
    ),
    recipesOnly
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
      counts={counts}
    />
  );
}
