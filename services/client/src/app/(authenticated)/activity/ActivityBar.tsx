"use client";

import { AppBar } from "@/components/app/AppBar";
import { ChevronLeft } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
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
        // F-198: the scroller pads 16 and `top-0` pinned the bar 16 below
        // its place, over the large title; `-top-4` pins it where it sits.
        className="-top-4 md:hidden"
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
        className="t-large m-0 -mt-7 text-ink md:hidden"
      >
        Activity
      </h1>
    </>
  );
}

/**
 * `/activity` from `md` up (Home-desktop `activity`): Back to Home and
 * "Activity" in the desktop header; the phone's bar and large title hide.
 */
export function ActivityDesktopHeader() {
  return (
    <DesktopHeaderContent
      back={
        <Link
          href="/"
          aria-label="Back to Home"
          underline="none"
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
      }
      title="Activity"
    />
  );
}
