/**
 * F-135: Favorites' count ("4 items", pin-favorites) and its strip's
 * counts, from `Viewer.lovedCounts` (F-87). A page of `favorites` is capped,
 * so counting its rows would undercount anyone with more than one page.
 */
import { graphql, type ResultOf } from "@/lib/api/graphql";

export const LovedCountsQuery = graphql(`
  query LovedCounts {
    me {
      id
      favoritePlaces(first: 1) {
        totalCount
      }
      lovedCounts {
        drinks
        recipes
        beer
        wine
        spirit
        coffee
        sake
        tea
      }
    }
  }
`);

type Me = NonNullable<ResultOf<typeof LovedCountsQuery>["me"]>;

/** `me.lovedCounts`, and the favorite places beside them (LISTS-3). */
export type LovedCounts = Me["lovedCounts"] & {
  readonly places: number | null;
};

export const lovedCountsOf = <T extends object>(
  me:
    | {
        lovedCounts: T;
        favoritePlaces: { totalCount: number | null };
      }
    | null
    | undefined,
): (T & Pick<LovedCounts, "places">) | null =>
  me === null || me === undefined
    ? null
    : { ...me.lovedCounts, places: me.favoritePlaces.totalCount ?? null };

/**
 * Everything loved, drinks, recipes and places ("4 items", pin-favorites),
 * or null when the counts could not be read.
 */
export const lovedTotal = (
  counts: Pick<LovedCounts, "drinks" | "recipes" | "places"> | null,
): number | null =>
  counts === null
    ? null
    : (counts.drinks ?? 0) + (counts.recipes ?? 0) + (counts.places ?? 0);
