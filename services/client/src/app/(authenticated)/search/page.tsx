import type { Metadata } from "next";
import { Suspense } from "react";
import {
  type SearchParams,
  searchPageTitle,
  searchStateFromParams,
} from "@/components/search/adapter";
import { SearchDesktopHeader } from "@/components/search/SearchDesktopHeader";
import { SearchPageLayout } from "@/components/search/SearchPageLayout";
import { SearchRecents } from "@/components/search/SearchRecents";
import {
  SearchResultsSkeleton,
  SearchSectionsSkeleton,
} from "@/components/search/SearchResultsSkeleton";
import { SearchHeading } from "@/components/search/SearchSheetHeader";
import { ServerBarcodeResults } from "@/components/search/ServerBarcodeResults";
import {
  ExpiredImageSearch,
  ServerImageResults,
} from "@/components/search/ServerImageResults";
import { scanModeFromParam } from "@/components/search/search-navigation";
import { ScopeRail } from "@/components/search/sections/ScopeRail";
import { UniversalSearchResults } from "@/components/search/UniversalSearchResults";
import {
  sectionFromParam,
  showFromParam,
} from "@/components/search/universal-search";

/**
 * `/search` (Shell-Home "Search", phone and desktop): the field and Cancel
 * in a sticky bar, then Recent (HOM-27: the things you last opened from a
 * search, with Clear), or the results. Home is `/` ("Today").
 * The board keeps the tab bar here, and the shell shows it (FR-2), so the
 * page has no Close: its h1 is for screen readers only (F-103). The URL
 * works on its own — links, `?q=`, `?barcode=`, `?image=`.
 *
 * The landing view's greeting, collection line, Recent Activity and Nearby
 * Places moved to Home with X10 (its Friends and Nearby sections); `?activity=`
 * is no longer read here. Active search (`?q=`, `?barcode=`, `?image=`): the
 * box and the results. Image search (the Photo
 * button, G32) is back: the photo is uploaded and `?image=` carries its file
 * id where the old `?image_results=` carried the rows themselves.
 *
 * A text search is universal search (X12, decisions D9 and D10): sections
 * for your bottles, items, places, recipes, people and brands, three rows
 * each with "See all" (`?in=<section>` opens one in place). It replaced the
 * item grid and the Recipes/Brands tail D1 added.
 *
 * Not restored, each by decision rather than omission:
 *
 * - **The five quick-link chips** (Cellars, Map, Tier Lists, Favorites,
 *   Rankings) — X01 deletes them: every one duplicated a tab (Cellar, Map) or
 *   a row of the Me hub (Tier lists, Loved, Top rated) one thumb-reach away.
 * - **The rewrite's tabs** (brands, people, recipes): D10 restored them as
 *   sections of the one results page instead.
 */
interface SearchPageProps {
  searchParams: Promise<SearchParams>;
}

/** X21: "Search", or what is being searched for. Reads the URL only. */
export async function generateMetadata({
  searchParams,
}: SearchPageProps): Promise<Metadata> {
  return { title: searchPageTitle(searchStateFromParams(await searchParams)) };
}

export default async function Search({ searchParams }: SearchPageProps) {
  const resolvedSearchParams = await searchParams;
  const state = searchStateFromParams(resolvedSearchParams);
  const { query, barcode, imageFileId, legacyImageLink, hasActiveSearch } =
    state;
  const focus = sectionFromParam(resolvedSearchParams.in);
  // Home's Scan and Photo (F-102): the sheet opens over the landing.
  const openWith = scanModeFromParam(resolvedSearchParams.with);
  const token =
    barcode !== null
      ? "barcode"
      : imageFileId !== null || legacyImageLink
        ? "photo"
        : null;

  // One frame for every view, so the search box never remounts (N01).
  return (
    <div className="mx-auto w-full max-w-[1320px] md:mx-0 md:px-4 animate-in fade-in-0 duration-(--ca-dur-medium) ease-enter">
      <SearchPageLayout
        urlQuery={query}
        header={
          <>
            <SearchHeading />
            <SearchDesktopHeader />
          </>
        }
        landing={null}
        token={query === null ? token : null}
        scope={focus}
        openWith={openWith}
      >
        {!hasActiveSearch &&
          (focus === null ? (
            <SearchRecents />
          ) : (
            <ScopeRail query="" focus={focus} />
          ))}

        {hasActiveSearch && (
          <div className="flex flex-col gap-6 pb-6">
            {imageFileId !== null && (
              <Suspense fallback={<SearchResultsSkeleton />}>
                <ServerImageResults imageFileId={imageFileId} />
              </Suspense>
            )}

            {imageFileId === null && legacyImageLink && <ExpiredImageSearch />}

            {barcode !== null && (
              <Suspense fallback={<SearchResultsSkeleton />}>
                <ServerBarcodeResults code={barcode} />
              </Suspense>
            )}

            {/* X12, HOM-40: one page of kinds — Items · Places · Lists ·
                Recipes · People · Makers · Cellars — or the one "See all"
                opened. The box above is the same element throughout (N01). */}
            {/* Unkeyed: a search navigation is a transition, so the results
                on screen stay (dimmed) until the next ones arrive instead of
                falling back to the skeleton (Recipes-Search ruling 3). */}
            {query !== null && (
              <Suspense fallback={<SearchSectionsSkeleton />}>
                <UniversalSearchResults
                  query={query}
                  focus={focus}
                  show={showFromParam(resolvedSearchParams.show, focus)}
                />
              </Suspense>
            )}
          </div>
        )}
      </SearchPageLayout>
    </div>
  );
}
