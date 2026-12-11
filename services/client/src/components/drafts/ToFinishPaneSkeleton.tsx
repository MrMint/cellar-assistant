import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Add-desktop `to-finish-loading`: the 440 pane's skeleton beside the list's
 * skeleton rows. No client code, so the route's `loading.tsx` can draw it.
 */
export function ToFinishPaneSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      data-slot="to-finish-pane-skeleton"
      className={cn(
        "flex w-110 shrink-0 flex-col gap-6 border-hair border-l bg-card p-6",
        className,
      )}
    >
      <div className="flex items-start gap-4">
        <Skeleton className="size-24 rounded-sm" />
        <div className="flex flex-1 flex-col gap-3 pt-6">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-2.5 w-24" />
        </div>
      </div>
      <Skeleton className="h-3 w-56" />
      <Skeleton className="h-3 w-56" />
    </div>
  );
}
