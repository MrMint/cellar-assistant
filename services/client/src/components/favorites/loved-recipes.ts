/**
 * Me › Lists › Loved, the recipes half (X18, D9). `/favorites` was items only
 * while D9 made Love the recipe verb too, so a loved recipe had no list to
 * land on; `lovedRecipes` (newest Love first) is that list. The segment is
 * `?kind=recipes`; no `kind` is drinks, so every old link still lands where
 * it did.
 */
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql, type ResultOf } from "@/lib/api/graphql";
import { type ApiResult, unwrapResult } from "@/lib/api/result";
import { type Page, toPage } from "@/lib/paging/paged-connection";

/** Rows per page. The API caps any `first` at 100. */
export const LOVED_RECIPES_PAGE_SIZE = 30;

export const LovedRecipesQuery = graphql(
  `
  query LovedRecipes($first: Int!, $after: String) {
    lovedRecipes(first: $first, after: $after) {
      __typename
      ... on RecipeConnection {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          cursor
          node {
            __typename
            id
            name
            type
            imageUrl
            isLoved
            prepTimeMinutes
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * Which part of Favorites: `?kind=recipes` or `?kind=places` (the strip's
 * Recipe and Place cells), or drinks.
 */
export type LovedKind = "drinks" | "recipes" | "places";

export const lovedKindFromParam = (
  value: string | string[] | null | undefined,
): LovedKind => {
  const one = Array.isArray(value) ? value[0] : value;
  return one === "recipes" || one === "places" ? one : "drinks";
};

export type LovedRecipeRow = {
  readonly id: string;
  readonly name: string;
  readonly href: string;
  /** "Recipe · 4 min". */
  readonly description: string;
  readonly imageUrl: string | null;
  readonly loved: boolean;
};

/** "4 min", or nothing when the recipe gives no time. */
export const prepTime = (minutes: number | null | undefined): string | null =>
  minutes === null || minutes === undefined || minutes <= 0
    ? null
    : `${minutes} min`;

type Answer = ResultOf<typeof LovedRecipesQuery>["lovedRecipes"];

/** The query's answer → one page of rows, or the refusal it carried. */
export const lovedRecipesPage = (
  answer: Answer | undefined,
): ApiResult<Page<LovedRecipeRow>> => {
  const result = unwrapResult(answer, "RecipeConnection");
  if (!result.ok) return result;
  return {
    ok: true,
    data: toPage(result.data, (edge) => ({
      id: edge.node.id,
      name: edge.node.name,
      href: `/recipes/${edge.node.id}`,
      // The boards call every recipe a Recipe, a cocktail too (pin-want).
      description: ["Recipe", prepTime(edge.node.prepTimeMinutes)]
        .filter((part) => part !== null)
        .join(" · "),
      imageUrl: edge.node.imageUrl ?? null,
      loved: edge.node.isLoved,
    })),
  };
};
