import { ICON_STROKE, Search } from "@/components/app/icons";
import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { MapShellOffline } from "./MapOfflineEmpty";

function SearchPill() {
  return (
    <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-edge-2 bg-card px-3">
      <Search
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 text-ink-3"
      />
      <span className="t-body truncate text-ink-3">Search places</span>
    </div>
  );
}

function ListBlocks({ rows, chips }: { rows: number; chips: number }) {
  return (
    <ShellBlocks className="flex flex-col gap-3">
      <div className="flex gap-2">
        {["mine", "coffee", "food", "bar", "beer", "wine"]
          .slice(0, chips)
          .map((chip) => (
            <Skeleton key={chip} className="h-11 w-14 shrink-0 rounded-md" />
          ))}
      </div>
      <Skeleton className="h-5 w-24 rounded-xs" />
      {Array.from({ length: rows }, (_, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have no identity.
        <Skeleton key={n} className="h-14 rounded-md" />
      ))}
    </ShellBlocks>
  );
}

/**
 * The map before MapLibre has drawn (X24): the canvas's theme surface edge to
 * edge — never a spinner on a blank page, never a cream flash (N22) — and the
 * list where the map will put it, so the search is already in reach. On a
 * phone that is the dock resting over the lower map (Map board: two and a
 * half rows); from `md` the 400 panel beside the map (Map-desktop
 * `loading`: "Map", the search, the six chips, then skeleton rows).
 *
 * One shell for every stage the map passes through: the route's
 * `loading.tsx`, the page's Suspense fallback, the renderer's lazy chunk and
 * the wait for a location (`status`, a line over the canvas). Each stage
 * swaps the same frame for the same frame, so nothing jumps.
 */
export function MapShell({
  status,
  className,
}: {
  /**
   * A visible line over the canvas ("Getting your location..."), which is
   * also what the shell's status line announces — the wait it names, not
   * "Loading the map…".
   */
  status?: string;
  className?: string;
}) {
  return (
    <LoadingShell
      label="the map"
      announce={status}
      data-slot="map-shell"
      className={cn(
        "relative flex h-full min-h-0 w-full flex-auto overflow-hidden bg-surface-1",
        // F-279: offline (the column says so) or once the wait has failed,
        // "Loading the map…" is no longer true: drop the status line, which
        // display:none takes out of the accessibility tree.
        "[&:has([data-slot=map-shell-offline])>[role=status]]:hidden",
        "[&:has([data-load-stalled])>[role=status]]:hidden",
        // F-280: the failed-load alert sits over the visible map (right of
        // the 400 panel from md; above the dock on a phone), centred, not
        // after the map column in the row.
        "[&>[data-load-stalled]]:pointer-events-none [&>[data-load-stalled]]:absolute [&>[data-load-stalled]]:inset-0 [&>[data-load-stalled]]:flex [&>[data-load-stalled]]:items-center [&>[data-load-stalled]]:justify-center [&>[data-load-stalled]]:pb-[348px] md:[&>[data-load-stalled]]:left-100 md:[&>[data-load-stalled]]:pb-0 [&>[data-load-stalled]>*]:pointer-events-auto",
        className,
      )}
    >
      {/* Desktop: the 400 panel beside the map (MapPanel's frame). */}
      <div
        data-slot="map-shell-panel"
        className="hidden h-full w-100 shrink-0 flex-col gap-4 border-edge border-r bg-background px-4 pt-3 md:flex"
      >
        <div className="flex min-h-11 items-center">
          <span className="t-title flex-1 font-light text-ink">Map</span>
          <ShellBlocks>
            <Skeleton className="h-11 w-32 rounded-md" />
          </ShellBlocks>
        </div>
        {/* A row, so the pill keeps its 44 height in the column. */}
        <div className="flex">
          <SearchPill />
        </div>
        <ListBlocks rows={6} chips={6} />
        {/* F-273: offline, the column says so (the placeholders hide). */}
        <MapShellOffline />
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col">
        {status !== undefined && (
          <div className="flex flex-1 items-center justify-center pb-[348px] md:pb-0">
            <p
              aria-hidden
              className="t-body rounded-md bg-surface-2 px-4 py-3 text-ink"
            >
              {status}
            </p>
          </div>
        )}
        {/* Phone: the dock at rest. */}
        <div className="absolute inset-x-0 bottom-0 flex h-[348px] flex-col gap-3 rounded-t-lg border-edge border-t bg-surface-1 px-4 pt-9 shadow-dock md:hidden">
          <div className="flex gap-2">
            <SearchPill />
            <Skeleton className="size-11 shrink-0 rounded-md" />
          </div>
          <ListBlocks rows={3} chips={4} />
        </div>
      </div>
    </LoadingShell>
  );
}
