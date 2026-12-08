"use client";

import { AppBar } from "@/components/app/AppBar";
import { useScrolledPast } from "@/components/shell/scrolled-past";
import { cn } from "@/lib/utils";

/** The id on `/activity`'s large title, which the bar watches. */
export const ACTIVITY_HEAD_ID = "activity-head";

/**
 * `/activity`'s header (Shell-Home "Feed" and "feed-scrolled"; F-134's
 * pattern, F-184): Back on its own row and the large "Activity" title under
 * it; the Back row sticks, and once the large title has scrolled away it
 * names the page, "‹ Activity". The large title is the page's `h1`, so the
 * bar's word is not a second heading.
 */
export function ActivityBar({
  parent,
  backLabel,
}: {
  parent: string;
  backLabel: string;
}) {
  const scrolled = useScrolledPast(ACTIVITY_HEAD_ID);
  return (
    <>
      <AppBar
        parent={parent}
        backLabel={backLabel}
        sticky
        title={
          <span
            aria-hidden
            data-slot="activity-compact-title"
            data-show={scrolled ? "" : undefined}
            className={cn(
              "t-head block truncate text-ink transition-opacity duration-(--ca-dur-short) ease-standard",
              scrolled ? "opacity-100" : "opacity-0",
            )}
          >
            Activity
          </span>
        }
      />
      <h1
        id={ACTIVITY_HEAD_ID}
        data-slot="app-bar-large-title"
        // The sticky bar's pb-2 and the Page's gap-6, less the 4 px the
        // boards draw between Back and the title.
        className="t-large m-0 -mt-7 text-ink"
      >
        Activity
      </h1>
    </>
  );
}
