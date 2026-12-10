import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder cards — as many as a phone's first screen of results shows. */
const PLACEHOLDERS = [1, 2, 3, 4, 5, 6];

/**
 * The results skeleton (N01): shown while a search navigation is pending and
 * as the results' Suspense fallback, in the result grid's own columns.
 */
export function SearchResultsSkeleton() {
  return (
    <div
      data-testid="search-results-skeleton"
      className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6"
    >
      {PLACEHOLDERS.map((i) => (
        <div key={i} className="overflow-hidden rounded-md bg-surface-1">
          <Skeleton className="aspect-square rounded-none" />
          <Skeleton className="m-2 h-4" />
        </div>
      ))}
    </div>
  );
}

const CHIPS = [1, 2, 3];
const ROWS = [1, 2, 3];
/** The kinds the skeleton names: the two a search most often fills first. */
const KINDS = ["Items", "Places"] as const;

/**
 * Universal search's skeleton (Shell-Home "Search, loading"; Home-desktop
 * `search-loading`): shown while a typed search navigates (N01) and as its
 * Suspense fallback — All lit, the kind chips still to come, then Items and
 * Places, each a grouped card of three rows in the results' own shape, so
 * the page does not jump when the answer lands.
 */
export function SearchSectionsSkeleton() {
  return (
    <div
      data-testid="search-results-skeleton"
      className="flex flex-col gap-6 md:max-w-180"
    >
      <div className="-mx-4 flex gap-2 overflow-hidden px-4 md:mx-0 md:px-0">
        <span className="t-head inline-flex min-h-11 shrink-0 items-center rounded-md border border-edge-2 bg-sel px-3.5 text-ink">
          All
        </span>
        {CHIPS.map((chip) => (
          <Skeleton key={chip} className="h-11 w-30 shrink-0 rounded-md" />
        ))}
      </div>
      {KINDS.map((kind) => (
        <section key={kind} className="flex flex-col gap-2">
          <h2 className="t-quote m-0 flex min-h-11 items-center font-light text-ink">
            {kind}
          </h2>
          <div className="flex flex-col overflow-hidden rounded-md bg-card">
            {ROWS.map((row) => (
              <div key={row} className="flex min-h-16 items-center gap-3 pl-3">
                <Skeleton className="size-10 shrink-0 rounded-sm" />
                <div className="flex flex-1 flex-col gap-2 py-2.5 pr-3">
                  <Skeleton className="h-3 w-[40%]" />
                  <Skeleton className="h-3 w-[70%]" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
