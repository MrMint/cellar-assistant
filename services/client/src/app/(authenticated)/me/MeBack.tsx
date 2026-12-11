"use client";

import { AppBar } from "@/components/app/AppBar";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { useScrolledPast } from "@/components/shell/scrolled-past";
import { ME_HEAD_ID } from "@/components/user/MeLinks";
import { cn } from "@/lib/utils";

/**
 * `/me` is a pushed page on a phone (RA-18 (1), W-2): Back goes to the page it
 * was opened from, or Home on a cold open. From `md` up Me is a rail tab, a
 * root, and draws no Back: the desktop header says "Me" instead.
 *
 * The bar sticks, and once the header (avatar and name) has scrolled away it
 * names the page, "< Me" (Shell-Home "Me, scrolled"; FI1-11). The name is
 * the header's `h1`, so the bar's word is not a second heading.
 */
export function MeBack() {
  const scrolled = useScrolledPast(ME_HEAD_ID);
  return (
    <>
      {/* From `md` the desktop header names the page (Home-desktop `me`). */}
      <DesktopHeaderContent title="Me" />
      <AppBar
        parent="/"
        sticky
        className="md:hidden"
        title={
          <span
            aria-hidden
            data-slot="me-compact-title"
            data-show={scrolled ? "" : undefined}
            className={cn(
              "t-head block truncate text-ink transition-opacity duration-(--ca-dur-short) ease-standard",
              scrolled ? "opacity-100" : "opacity-0",
            )}
          >
            Me
          </span>
        }
      />
    </>
  );
}
