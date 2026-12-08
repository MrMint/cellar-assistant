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

export type LovedCounts = NonNullable<
  ResultOf<typeof LovedCountsQuery>["me"]
>["lovedCounts"];

/**
 * Everything loved, drinks and recipes ("4 items", pin-favorites), or null
 * when the counts could not be read.
 */
export const lovedTotal = (
  counts: LovedCounts | null | undefined,
): number | null =>
  counts === null || counts === undefined
    ? null
    : (counts.drinks ?? 0) + (counts.recipes ?? 0);
