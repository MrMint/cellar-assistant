import type { Metadata } from "next";
import { type ComponentProps, Suspense } from "react";
import { ErrorState } from "@/components/app/EmptyState";
import { Page } from "@/components/app/Page";
import { MeAvatar } from "@/components/app/TabBar";
import {
  BarEntryCard,
  BarEntryCardFallback,
} from "@/components/bar/BarEntryCard";
import {
  CellarSegments,
  CellarsDesktopHeader,
} from "@/components/cellar/CellarSegments";
import {
  MY_RECIPES_PAGE_SIZE,
  MyRecipesQuery,
} from "@/components/recipe/editor/documents";
import { MyRecipes } from "@/components/recipe/editor/MyRecipes";
import { NewRecipeButton } from "@/components/recipe/editor/NewRecipeButton";
import {
  RECIPE_GROUPS_PAGE_SIZE,
  RecipeGroupsQuery,
  UngroupedRecipesQuery,
} from "@/components/recipe/queries";
import {
  RecipesIndexLayout,
  RecipesMine,
} from "@/components/recipe/RecipesIndexLayout";
import { RecipeGroupSearch } from "@/components/search/RecipeGroupSearch";
import { unwrapResult } from "@/lib/api/result";
import { apiServerQuery } from "@/lib/api/urql-server";

export const metadata: Metadata = { title: "Recipes" };

/**
 * `/recipes` — Recipes (Recipes-Browse 01, desktop 01): the title with an
 * outlined "New recipe" (Photo · Paste · Type; CROSS-LOT "Header create
 * buttons"), the search field, then — while nothing is searched — Your bar
 * (X14) and your drafts and recipes (X15), then every recipe you may see.
 *
 * The first page of the list is server-rendered (`recipeGroups`, with `?q=` —
 * or the old `?semantic=` alias — as its term) and the search pages on from
 * the client. Signed-out viewers never reach this: the authenticated layout
 * redirects.
 */
const firstParam = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? "";

export default async function RecipesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const initialQuery = firstParam(params.q) || firstParam(params.semantic);
  const [data, draftsRead, publishedRead, looseRead] = await Promise.all([
    apiServerQuery(RecipeGroupsQuery, {
      first: RECIPE_GROUPS_PAGE_SIZE,
      after: null,
      term: initialQuery.trim() === "" ? null : initialQuery.trim(),
      category: null,
      baseSpirit: null,
    }),
    // Read apart, so each section's count is its own and drafts never crowd
    // published recipes out of the first page.
    apiServerQuery(MyRecipesQuery, {
      first: MY_RECIPES_PAGE_SIZE,
      drafts: true,
    }),
    apiServerQuery(MyRecipesQuery, {
      first: MY_RECIPES_PAGE_SIZE,
      drafts: false,
    }),
    // The recipes in no group: a typed recipe never has one (RECIPES-4).
    apiServerQuery(UngroupedRecipesQuery, {
      term: initialQuery.trim() === "" ? null : initialQuery.trim(),
      type: null,
    }),
  ]);
  const result = unwrapResult(data.recipeGroups, "RecipeGroupConnection");
  const drafts = unwrapResult(draftsRead.myRecipes, "RecipeConnection");
  const published = unwrapResult(publishedRead.myRecipes, "RecipeConnection");

  const rows = [
    ...(drafts.ok ? drafts.data.edges.map((edge) => edge.node) : []),
    ...(published.ok ? published.data.edges.map((edge) => edge.node) : []),
  ];
  const publishedTotal = published.ok
    ? (published.data.totalCount ?? undefined)
    : undefined;
  const mine = (
    <YourBarAndRecipes
      rows={rows}
      publishedTotal={publishedTotal}
      draftsTotal={
        drafts.ok ? (drafts.data.totalCount ?? undefined) : undefined
      }
      draftsFailure={drafts.ok ? undefined : drafts.error.message}
    />
  );

  return (
    // The Cellars page's header and gap, so switching moves nothing (FRESH-27).
    <Page wide className="gap-4 md:mx-0 md:max-w-none md:px-4">
      {/* DSA-62: from md the title, the Cellars · Recipes pair and New
          recipe are the desktop header's, as on the Cellars index. */}
      <CellarsDesktopHeader
        current="bar"
        actions={<NewRecipeButton className="shrink-0" />}
      />
      <header className="flex min-h-11 items-center gap-3 md:hidden">
        <h1 className="t-large m-0 min-w-0 flex-1 text-ink">Recipes</h1>
        <NewRecipeButton className="shrink-0" />
        <MeAvatar className="-mr-1.5" />
      </header>
      {/* Recipes is a Cellars segment (RA-18 (3), IA §7; W2-12): the same
          Cellars · Recipes pair as on Cellars, so the way back is there. */}
      <CellarSegments current="bar" className="md:hidden" />

      <RecipesIndexLayout>
        {result.ok ? (
          <RecipeGroupSearch
            initialQuery={initialQuery}
            initialEdges={[...result.data.edges]}
            initialEndCursor={result.data.pageInfo.endCursor ?? null}
            initialHasNextPage={result.data.pageInfo.hasNextPage}
            initialTotalCount={result.data.totalCount ?? null}
            initialUngrouped={looseRead}
            between={mine}
          />
        ) : (
          <>
            {mine}
            <ErrorState
              title="Couldn't load recipes"
              reason={result.error.message}
            />
          </>
        )}
      </RecipesIndexLayout>
    </Page>
  );
}

/** Your bar (X14 / G29), then your drafts and recipes (X15). */
function YourBarAndRecipes(props: ComponentProps<typeof MyRecipes>) {
  return (
    <RecipesMine>
      <Suspense fallback={<BarEntryCardFallback />}>
        <BarEntryCard />
      </Suspense>
      <MyRecipes {...props} />
    </RecipesMine>
  );
}
