"use client";

import { type RefObject, useEffect, useState } from "react";
import { MeAvatar } from "@/components/app/TabBar";
import { cn } from "@/lib/utils";

/**
 * Whether `ref`'s element has scrolled out of view: the index's large title
 * has gone, so the compact bar takes its place.
 */
export function useScrolledAway(ref: RefObject<HTMLElement | null>): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (element === null || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(([entry]) =>
      setAway(entry !== undefined && !entry.isIntersecting),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return away;
}

/**
 * Lists' compact bar (Social-Lists lists-more, FI3-25): once the large
 * "Lists" has scrolled away, a 44 px opaque bar with "Lists" centred
 * (17/22 medium) and the Me avatar at the right, over a hairline. The page's
 * `h1` stays the heading, so the bar's title is hidden from screen readers,
 * and the bar is inert while hidden. A phone bar: from `md` the rail and the
 * desktop header hold the title.
 *
 * Zero height in the page's flow (`-mt-4` reaches the scroller's padding,
 * `-mb-2` gives back the page's 24 px gap less that 16), so showing it never
 * moves the content.
 */
export function CompactListsBar({ show }: { show: boolean }) {
  return (
    <div className="sticky -top-4 z-20 -mx-4 -mt-4 -mb-2 h-0 md:hidden">
      <div
        data-slot="lists-compact"
        data-show={show ? "" : undefined}
        inert={!show}
        className={cn(
          "relative flex h-11 items-center justify-center border-hair border-b bg-background px-4 transition-opacity duration-(--ca-dur-short) ease-standard",
          show ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <span
          aria-hidden
          className="text-[17px] leading-[22px] font-medium text-ink"
        >
          Lists
        </span>
        {/* Only while shown: the header's Me has scrolled away then, so the
            page never holds two Me links at once. */}
        {show && <MeAvatar className="absolute top-0 right-2" />}
      </div>
    </div>
  );
}
