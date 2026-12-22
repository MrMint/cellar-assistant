"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useMemo, useOptimistic } from "react";
import { ChevronRight, Love, Place } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Page } from "@/components/app/Page";
import { CountFilters } from "@/components/app/parts/CountStrip";
import { TumblerGlyph } from "@/components/app/parts/glyphs";
import { ShowMore } from "@/components/app/ShowMore";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { ApiError } from "@/components/cellar-api/ApiError";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { failureFromTransport } from "@/lib/api/result";
import { type Page as ListPage, toPage } from "@/lib/paging/paged-connection";
import { usePagedConnection } from "@/lib/paging/use-paged-connection";
import { parseTypesParam } from "@/utilities/types-param";
import {
  type FavoriteGridRow,
  type FavoritePlaceRow,
  favoritePlaceRow,
  favoriteRowFromNode,
  favoritesVariables,
} from "./adapter";
import {
  FAVORITES_PAGE_SIZE,
  FavoritePlacesQuery,
  FavoritesQuery,
} from "./fragments";
import { type LovedCounts, lovedTotal } from "./loved-counts";
import {
  LOVED_RECIPES_PAGE_SIZE,
  type LovedKind,
  type LovedRecipeRow,
  LovedRecipesQuery,
  lovedKindFromParam,
  lovedRecipesPage,
} from "./loved-recipes";
import { PinnedEmpty, PinnedHeader, PinnedList } from "./pinned";
import {
  counted,
  itemPinnedRow,
  kindCells,
  type PinnedRowModel,
} from "./pinned-rows";

/** The strip's value: a drink kind, the recipes, the places, or All (`null`). */
export type FavoritesFilter = ApiItemType | "RECIPE" | "PLACE" | null;

/** The URL's filter: `?kind=recipes` or `places`, one `?types=` kind, or All. */
export const favoritesFilterOf = (
  kind: LovedKind,
  types: readonly ApiItemType[],
): FavoritesFilter =>
  kind === "recipes"
    ? "RECIPE"
    : kind === "places"
      ? "PLACE"
      : types.length === 1
        ? (types[0] ?? null)
        : null;

/** The URL a strip cell goes to. */
export const favoritesHref = (filter: FavoritesFilter): string =>
  filter === null
    ? "/favorites"
    : filter === "RECIPE"
      ? "/favorites?kind=recipes"
      : filter === "PLACE"
        ? "/favorites?kind=places"
        : `/favorites?types=${encodeURIComponent(JSON.stringify([filter]))}`;

const COUNT_FIELD = {
  BEER: "beer",
  WINE: "wine",
  SPIRIT: "spirit",
  COFFEE: "coffee",
  TEA: "tea",
  SAKE: "sake",
} as const satisfies Record<ApiItemType, keyof NonNullable<LovedCounts>>;

/** A loved recipe → a row: "Recipe · 4 min", its photo or the recipe glyph. */
export const recipePinnedRow = (row: LovedRecipeRow): PinnedRowModel => ({
  key: `recipe:${row.id}`,
  href: row.href,
  name: row.name,
  meta: row.description,
  photoUrl: row.imageUrl,
  // The boards draw a recipe as the tumbler (pin-want).
  glyph: TumblerGlyph,
});

/** A favourite drink → a row led by the owner's own stars (pin-favorites). */
export const favoritePinnedRow = (row: FavoriteGridRow): PinnedRowModel =>
  itemPinnedRow(row, row.item.myScore ?? null);

const SESSION_ENDED = {
  ok: false as const,
  error: failureFromTransport({
    message: "Your session has ended. Sign in again to see more.",
  }),
};

type FavoritesClientProps = {
  initialPage: ListPage<FavoriteGridRow> | null;
  initialTypes: ApiItemType[];
  /** The first page of loved recipes, or null when it could not be read. */
  initialRecipes: ListPage<LovedRecipeRow> | null;
  /** The first page of favorite places, or null when it could not be read. */
  initialPlaces?: ListPage<FavoritePlaceRow> | null;
  /** F-135: `me.lovedCounts`, or null when it could not be read. */
  counts?: LovedCounts | null;
};

/**
 * `/favorites` — Social-Lists `pin-favorites` (D12, A133): Back, the title
 * with "n items", Cellars-Shelves' type strip (All, a cell per kind loved, and
 * Recipe or Place when one is loved), and one inset list, newest first. A drink's
 * row leads its meta with the owner's stars ("4.5 ★ · Coffee · Maker"); a
 * recipe's says "Recipe · 4 min". All lists the drinks, then the recipes, then the places (LISTS-3).
 * Nothing loved at all is `pin-empty`: the heart in the 96 disc, "No
 * favorites yet" and "Go to Cellars ›", with no strip.
 *
 * The kinds filter on the server (`favorites(types:)`, G25), so paging stays
 * honest; the strip's counts are `me.lovedCounts`, never counted rows.
 */
export function FavoritesClient({
  initialPage,
  initialTypes,
  initialRecipes,
  initialPlaces = null,
  counts = null,
}: FavoritesClientProps) {
  const navigate = useNavigate();
  const pathname = usePathname() ?? "/favorites";
  const searchParams = useSearchParams();
  const fromUrl = favoritesFilterOf(
    lovedKindFromParam(searchParams?.get("kind")),
    parseTypesParam(searchParams?.get("types") ?? null),
  );
  const [filter, setOptimistic] = useOptimistic<FavoritesFilter>(fromUrl);
  const pick = (next: FavoritesFilter) =>
    startTransition(() => {
      setOptimistic(next);
      navigate.replace(favoritesHref(next).replace("/favorites", pathname));
    });

  const drinks = usePagedConnection({
    query: FavoritesQuery,
    variables: (args: string, after) =>
      favoritesVariables(
        args === "" ? [] : (args.split(",") as ApiItemType[]),
        after,
      ),
    select: (data) => {
      const connection = data?.me?.favorites;
      return connection === undefined
        ? SESSION_ENDED
        : {
            ok: true,
            data: toPage(connection, (edge) => favoriteRowFromNode(edge.node)),
          };
    },
    initial: initialPage,
    followInitial: true,
    initialArgs: initialTypes.join(","),
  });

  const recipes = usePagedConnection({
    query: LovedRecipesQuery,
    variables: (_args: "recipes", after) => ({
      first: LOVED_RECIPES_PAGE_SIZE,
      after,
    }),
    select: (data) => lovedRecipesPage(data?.lovedRecipes),
    initial: initialRecipes,
    followInitial: true,
    initialArgs: "recipes",
  });

  const places = usePagedConnection({
    query: FavoritePlacesQuery,
    variables: (_args: "places", after) => ({
      first: FAVORITES_PAGE_SIZE,
      after,
    }),
    select: (data) => {
      const connection = data?.me?.favoritePlaces;
      return connection === undefined
        ? SESSION_ENDED
        : {
            ok: true,
            data: toPage(connection, (edge) => favoritePlaceRow(edge.node)),
          };
    },
    initial: initialPlaces,
    followInitial: true,
    initialArgs: "places",
  });

  // The URL's kind is the drinks' filter; follow it.
  const noDrinks = filter === "RECIPE" || filter === "PLACE";
  const drinkKey = filter === null || noDrinks ? "" : filter;
  const { reset, args } = drinks;
  useEffect(() => {
    if (fromUrl === "RECIPE" || fromUrl === "PLACE") return;
    if (drinkKey !== args) void reset(drinkKey);
  }, [fromUrl, drinkKey, args, reset]);

  // `hasNextPage`, not `canLoadMore`: the sections below must not come and go
  // while a page is being read.
  const showDrinks = !noDrinks;
  const showRecipes =
    filter === "RECIPE" || (filter === null && !drinks.hasNextPage);
  const showPlaces =
    filter === "PLACE" ||
    (filter === null && !drinks.hasNextPage && !recipes.hasNextPage);
  const rows = useMemo(
    () => [
      ...(showDrinks ? drinks.rows.map(favoritePinnedRow) : []),
      ...(showRecipes ? recipes.rows.map(recipePinnedRow) : []),
      ...(showPlaces
        ? places.rows.map((row): PinnedRowModel => ({ ...row, glyph: Place }))
        : []),
    ],
    [
      showDrinks,
      showRecipes,
      showPlaces,
      drinks.rows,
      recipes.rows,
      places.rows,
    ],
  );
  const failure =
    (showDrinks ? drinks.failure : null) ??
    (showRecipes ? recipes.failure : null) ??
    (showPlaces ? places.failure : null);
  // `hasMore`: a refresh that failed is finished from here too (R-29).
  const more =
    showDrinks && drinks.hasMore
      ? drinks
      : showRecipes && recipes.hasMore
        ? recipes
        : showPlaces && places.hasMore
          ? places
          : null;

  const total = lovedTotal(counts);
  const nothingLoved =
    total === 0 ||
    (total === null &&
      filter === null &&
      drinks.rows.length === 0 &&
      recipes.rows.length === 0 &&
      places.rows.length === 0 &&
      !drinks.hasNextPage &&
      !recipes.hasNextPage &&
      !places.hasNextPage &&
      failure === null);
  const resetting =
    showDrinks && drinks.status === "resetting" && drinks.rows.length === 0;

  return (
    <Page className="gap-4">
      <PinnedHeader
        title="Favorites"
        count={
          nothingLoved || total === null
            ? null
            : counted(total, "item", "items")
        }
      />
      {nothingLoved ? (
        <PinnedEmpty
          glyph={Love}
          title="No favorites yet"
          action={
            <Button asChild variant="outline" className="text-act-ink">
              <Link href="/cellars" underline="none">
                Go to Cellars
                <ChevronRight aria-hidden className="size-4" />
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          {counts !== null && total !== null && (
            <CountFilters<ApiItemType | "RECIPE" | "PLACE">
              aria-label="Kinds"
              all={{ label: "All", count: total }}
              cells={[
                ...kindCells((kind) => counts[COUNT_FIELD[kind]]),
                {
                  value: "RECIPE",
                  label: "Recipe",
                  count: counts.recipes ?? 0,
                },
                { value: "PLACE", label: "Place", count: counts.places ?? 0 },
              ]}
              value={filter}
              onValueChange={pick}
            />
          )}
          {failure !== null && <ApiError error={failure} title="Favorites" />}
          {rows.length > 0 ? (
            <PinnedList label="Favorites" rows={rows} />
          ) : (
            failure === null &&
            !resetting && (
              <PinnedEmpty
                glyph={Love}
                title={
                  filter === "RECIPE"
                    ? "No favorite recipes yet"
                    : filter === "PLACE"
                      ? "No favorite places yet"
                      : filter === null
                        ? "No favorites yet"
                        : `No favorite ${itemTypeTokens[filter].label.toLowerCase()} yet`
                }
                action={
                  filter === null ? undefined : (
                    <Button variant="outline" onClick={() => pick(null)}>
                      Show all
                    </Button>
                  )
                }
              />
            )
          )}
          {more !== null &&
            (more.failure !== null ? (
              <Button
                variant="outline"
                className="self-center"
                onClick={() => void more.loadMore()}
              >
                Try again
              </Button>
            ) : (
              <ShowMore
                pending={more.status !== "idle"}
                onClick={() => void more.loadMore()}
              />
            ))}
        </>
      )}
    </Page>
  );
}
