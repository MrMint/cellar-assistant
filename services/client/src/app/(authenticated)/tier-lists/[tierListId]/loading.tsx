import { LoadingShell, ShellBlocks } from "@/components/app/LoadingShell";
import { TierListShell } from "@/components/app/RouteShells";
import { Skeleton } from "@/components/ui/skeleton";

/** The five ranked bands' names, which need no server (Lists-desktop `loading`). */
const BANDS = ["Outstanding", "Very good", "Good", "Mediocre", "Bad"] as const;

/**
 * One list. On a phone: Back, its name, tabs and ranked rows. From `md`
 * (Lists-desktop `loading`): the band index without counts, the toolbar
 * with Edit order and Add off ("Waits for the list to load", D15), skeleton
 * rows and the Insights column's skeleton, each in its place.
 */
export default function Loading() {
  return (
    <>
      <div className="md:hidden">
        <TierListShell />
      </div>
      <div className="hidden md:block">
        <LoadingShell
          label="the list"
          className="flex items-start gap-6 md:px-4"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <div className="ml-48 flex max-w-180 items-center gap-2 border-rule border-b pb-3">
              <Skeleton className="h-11 w-28" />
              <Skeleton className="h-11 w-24" />
              <div className="flex-1" />
              <span
                aria-disabled
                className="t-body flex h-11 items-center rounded-md bg-raised px-4 text-ink-3"
              >
                Edit order
              </span>
              <span
                aria-disabled
                className="t-body flex h-11 items-center rounded-md bg-raised px-4 text-ink-3"
              >
                Add
              </span>
            </div>
            <p className="t-cap m-0 ml-48 max-w-180 text-right text-ink-3">
              Waits for the list to load
            </p>
            <div className="flex gap-6">
              <div className="flex w-42 shrink-0 flex-col gap-1">
                <p className="t-cap m-0 px-3 pb-1 text-ink-2">Bands</p>
                {BANDS.map((band) => (
                  <p
                    key={band}
                    className="t-body m-0 flex min-h-13 items-center px-3 font-medium text-ink-3"
                  >
                    {band}
                  </p>
                ))}
              </div>
              <ShellBlocks className="flex min-w-0 max-w-180 flex-1 flex-col gap-2">
                <Skeleton className="h-8 w-48" />
                {Array.from({ length: 8 }, (_, i) => (
                  <Skeleton
                    // biome-ignore lint/suspicious/noArrayIndexKey: fixed skeleton rows
                    key={i}
                    className="h-16 w-full rounded-md"
                  />
                ))}
              </ShellBlocks>
            </div>
          </div>
          <ShellBlocks className="flex w-90 shrink-0 flex-col gap-3">
            <p className="t-title m-0 text-ink-3">Insights</p>
            <Skeleton className="h-32 w-full rounded-md" />
            <Skeleton className="h-40 w-full rounded-md" />
            <Skeleton className="h-24 w-full rounded-md" />
          </ShellBlocks>
        </LoadingShell>
      </div>
    </>
  );
}
