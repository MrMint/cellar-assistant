import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { Page } from "@/lib/paging/paged-connection";
import type { FavoriteGridRow } from "./adapter";
import { FavoritesClient } from "./FavoritesClient";
import type { LovedCounts } from "./loved-counts";
import type { LovedRecipeRow } from "./loved-recipes";
import type { PinnedRowModel } from "./pinned-rows";

interface FavoritesProps {
  /** The drinks' first page; null on `?kind=recipes` and `?kind=places`. */
  initialPage: Page<FavoriteGridRow> | null;
  initialTypes: ApiItemType[];
  /** The loved recipes' first page, or null when it could not be read. */
  initialRecipes: Page<LovedRecipeRow> | null;
  /** The favorite places' first page, or null when it could not be read. */
  initialPlaces?: Page<PinnedRowModel> | null;
  /** F-135: `me.lovedCounts`, or null when it could not be read. */
  counts?: LovedCounts | null;
}

/**
 * `82450ad1:src/components/favorites/Favorites.tsx`, restored as the same
 * server → client hand-off — except the server's rows now reach the client
 * (the old one read them and passed only `userId`).
 */
export function Favorites({
  initialPage,
  initialTypes,
  initialRecipes,
  initialPlaces = null,
  counts = null,
}: FavoritesProps) {
  return (
    <FavoritesClient
      initialPage={initialPage}
      initialTypes={initialTypes}
      initialRecipes={initialRecipes}
      initialPlaces={initialPlaces}
      counts={counts}
    />
  );
}
