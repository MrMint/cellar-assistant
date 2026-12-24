import type { ReactNode } from "react";
import { Link } from "@/components/app/Link";
import { cn } from "@/lib/utils";
import {
  ClientSearchInterface,
  type SearchToken,
} from "./ClientSearchInterface";
import { NearbyPlaces } from "./NearbyPlaces";
import {
  SearchNavigationProvider,
  SearchResultsRegion,
} from "./SearchNavigation";
import { SECTION_LABELS, type SearchKind } from "./universal-search";

type SearchPageLayoutProps = {
  /** The `?q=` this render is for (trimmed), or null. */
  urlQuery: string | null;
  /**
   * Drawn above everything in both views (the page's h1, and Close on a
   * phone while the shell hides the tab bar here).
   */
  header?: ReactNode;
  /**
   * The landing view's hero (above the box), or null for the results view.
   */
  landing: { hero: ReactNode } | null;
  /** A barcode or photo search: the field's token. */
  token?: SearchToken;
  /** `?in=`: the section the field looks in. */
  scope?: SearchKind | null;
  /** `?with=`: the scan or photo sheet to open on arrival (F-102). */
  openWith?: "barcode" | "photo" | null;
  /** The landing view's discovery section, or the results. */
  children: ReactNode;
};

/**
 * `/search`'s frame (N01). The old page rendered the box in two different
 * places — inside the landing hero, and at the top of the results — so the
 * first keystroke that turned the landing view into the results view
 * unmounted the input under the user's finger: focus lost, the phone's
 * keyboard dismissed mid-word.
 *
 * Here every slot keeps its position whichever view renders: an absent
 * landing slot is a `null` child, not a different tree, so React keeps the
 * one `ClientSearchInterface` — its text, its focus, its debounce — across
 * every `?q=` the user types. `search-page-layout.test.tsx` holds that in a
 * DOM. The provider gives the box and the results one transition: the
 * results dim while the next page streams, or show a skeleton for a first
 * search (Recipes-Search ruling 3).
 *
 * The field sits in a sticky bar with a hairline under it (Recipes-Search
 * 01, 08): it never scrolls away. Cancel ends it on a phone (HOM-27).
 */
export function SearchPageLayout({
  urlQuery,
  header,
  landing,
  token = null,
  scope = null,
  openWith = null,
  children,
}: SearchPageLayoutProps) {
  return (
    <SearchNavigationProvider>
      <div
        className={cn(
          // From md the bar is only a token or a sheet: no gap for it.
          "flex flex-col gap-4 md:gap-0",
          landing && "pt-4 sm:pt-8",
        )}
      >
        {header ?? null}
        {landing ? landing.hero : null}
        {/* The same element in both views — only its classes change — so
            the box below it is never remounted. */}
        <div
          className={cn(
            "sticky top-0 z-20 -mx-4 border-rule border-b bg-background px-4 py-2",
            // From md the header holds the field (J-41): the bar's box
            // steps aside and only a token or a sheet still draws.
            "md:contents",
            landing && "w-full max-w-150 self-center",
          )}
        >
          <div className="flex items-start gap-3 max-[359px]:gap-2">
            <div className="min-w-0 flex-1">
              <ClientSearchInterface
                urlQuery={urlQuery}
                token={token}
                scope={scope}
                openWith={openWith}
              />
            </div>
            {/* HOM-27: Cancel leaves search for Home, whose tab stays lit
                here. A phone's; the desktop searches from its header. */}
            <Link
              href="/"
              underline="none"
              data-search-cancel
              className="t-body inline-flex min-h-11 shrink-0 items-center rounded-md border border-edge-2 px-3 text-act-ink max-[359px]:px-2 active:opacity-60 md:hidden"
            >
              Cancel
            </Link>
          </div>
        </div>
        <SearchResultsRegion
          showingResults={urlQuery !== null || token !== null}
        >
          {children}
          {/* HOME-16: a chosen section with nothing typed yet. */}
          {scope !== null && urlQuery === null && token === null && (
            <div data-search-hint className="flex flex-col gap-6 pt-4">
              <p className="t-body m-0 text-ink-2">
                Type above to find {SECTION_LABELS[scope].toLowerCase()}.
              </p>
              {scope === "places" && <NearbyPlaces />}
            </div>
          )}
        </SearchResultsRegion>
      </div>
    </SearchNavigationProvider>
  );
}
