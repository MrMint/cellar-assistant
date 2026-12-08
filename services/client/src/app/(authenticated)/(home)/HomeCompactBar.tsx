"use client";

import { MeAvatar } from "@/components/app/TabBar";
import { useScrolledPast } from "@/components/shell/scrolled-past";
import { cn } from "@/lib/utils";

/**
 * Home's compact bar (FI1-11, H5-117; Landing `near`, `end`): once the
 * greeting and its avatar have scrolled away, a bar pinned to the top names
 * the page, "Home", with the Me avatar at its right end, on the page's
 * background blurred behind it. Phones only: from `md` the rail carries Me.
 *
 * Until then it is drawn but unseen and `inert`, so the header's own avatar
 * is the one Me link a keyboard or a screen reader meets. "Home" is not a
 * heading: the greeting is the page's `h1`.
 */
export function HomeCompactBar({
  headId,
}: {
  /** The id on Home's header, which the bar watches (the page owns it). */
  headId: string;
}) {
  const scrolled = useScrolledPast(headId);
  return (
    <div
      data-slot="home-compact-bar"
      data-show={scrolled ? "" : undefined}
      inert={!scrolled}
      className={cn(
        "fixed inset-x-0 top-0 z-30 flex items-center gap-2 bg-background/92 pt-[env(safe-area-inset-top)] pr-2 pl-4 backdrop-blur-xl transition-opacity duration-(--ca-dur-short) ease-standard md:hidden",
        scrolled ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <span
        aria-hidden
        className="t-head flex h-11 min-w-0 flex-1 items-center truncate text-ink"
      >
        Home
      </span>
      <MeAvatar />
    </div>
  );
}
