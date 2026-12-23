import { Search } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * `/search` while it loads (Shell-Home "Search"), in its own frame: the
 * field and Cancel, drawn, not live — the box takes a tap only once the page
 * has arrived, so the real input is the one that gets focus (N01) — then
 * where Recent's rows will sit.
 */
export function SearchLandingShell() {
  return (
    <LoadingShell
      label="search"
      className="mx-auto flex w-full max-w-[720px] flex-col gap-6 md:mx-0 md:px-4"
    >
      {/* From md the header holds the field (J-41): no second box here. */}
      <div
        data-search-shell-field=""
        className="flex items-center gap-3 md:hidden"
      >
        <div className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-edge bg-card px-3">
          <Search
            aria-hidden
            strokeWidth={1.75}
            className="size-5 text-glyph"
          />
          <span className="t-body flex-1 text-ink-3">Search</span>
        </div>
        <span className="t-body text-act-ink md:hidden">Cancel</span>
      </div>
      <ShellBlocks>
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-48 w-full rounded-md" />
      </ShellBlocks>
    </LoadingShell>
  );
}
