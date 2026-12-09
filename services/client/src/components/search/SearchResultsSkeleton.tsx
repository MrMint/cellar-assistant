import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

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
const ROWS = [1, 2, 3, 4, 5];

/**
 * Universal search's skeleton (Shell-Home "Search, loading"): shown while a
 * typed search navigates (N01) and as its Suspense fallback — All lit, the
 * kind chips still to come, and one grouped card of rows in the results' own
 * shape, so the page does not jump when the answer lands.
 */
export function SearchSectionsSkeleton() {
  return (
    <div data-testid="search-results-skeleton" className="flex flex-col gap-5">
      <div className="-mx-4 flex gap-2 overflow-hidden px-4">
        <span className="t-head inline-flex min-h-11 shrink-0 items-center rounded-md border border-edge-2 bg-sel px-3.5 text-ink">
          All
        </span>
        {CHIPS.map((chip) => (
          <Skeleton key={chip} className="h-11 w-24 shrink-0 rounded-md" />
        ))}
      </div>
      <div className="flex flex-col overflow-hidden rounded-md bg-card">
        {ROWS.map((row) => (
          <div key={row} className="flex items-center gap-3 pl-3">
            <Skeleton className="size-10 shrink-0 rounded-sm" />
            <div
              className={cn(
                "flex flex-1 flex-col gap-2 border-rule py-2.5 pr-3",
                row > 1 && "border-t",
              )}
            >
              <Skeleton className="h-3 w-[55%]" />
              <Skeleton className="h-4 w-[75%]" />
              <Skeleton className="h-3 w-[35%]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
