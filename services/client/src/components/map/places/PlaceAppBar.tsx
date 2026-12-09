"use client";

import { useEffect, useState } from "react";
import { AppBar, type AppBarOverflowItem } from "@/components/app/AppBar";
import { cn } from "@/lib/utils";

/** The hero's name, which the compact bar takes over once it scrolls away. */
const HERO_TITLE = '[data-slot="place-hero"] h1';

/**
 * The ⋯ trigger's name on the place page: the board's "More for {name}"
 * (Places-Place § Accessibility; H5-86 asked for the place to be named).
 */
export const placeOverflowLabel = (name: string) => `More for ${name}`;

/**
 * True once the hero's name has scrolled up under the bar: the name is
 * watched against the viewport's top 56 px, so no scroll handler runs.
 */
function useHeroTitleGone(): boolean {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const title = document.querySelector(HERO_TITLE);
    if (title === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry === undefined) return;
        setGone(
          !entry.isIntersecting &&
            entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + 56,
        );
      },
      { rootMargin: "-56px 0px 0px 0px" },
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, []);
  return gone;
}

/**
 * The phone place page's bar (FI3-9, Places-Place `mine-more`): pinned to
 * the top of the scroller. Over the hero it is two glass discs, Back and ⋯;
 * once the hero's name scrolls away it becomes the compact 44 px bar — the
 * page colour at 92 % with a blur, the discs' fills gone, and the place's
 * name centred between them — so Back and ⋯ never scroll away.
 *
 * Back reads "Back" and ⋯ "More for {name}" (H5-86).
 */
export function PlaceAppBar({
  name,
  overflow,
}: {
  name: string;
  overflow: readonly AppBarOverflowItem[];
}) {
  const compact = useHeroTitleGone();
  return (
    <div
      data-slot="place-bar"
      data-compact={compact ? "" : undefined}
      className={cn(
        // h-0 in the column: -mt-4 lifts it into the scroller's padding and
        // -top-4 sticks it there; -mb-2 hands back part of the column's gap
        // so the hero keeps its place.
        "sticky -top-4 z-20 -mx-4 -mt-4 -mb-2 h-0",
        "data-[compact]:[&_[data-slot=app-bar]]:pt-[env(safe-area-inset-top)] data-[compact]:[&_[data-slot=glass-disc]]:bg-transparent data-[compact]:[&_[data-slot=glass-disc]]:text-ink data-[compact]:[&_[data-slot=glass-disc]]:shadow-none data-[compact]:[&_[data-slot=glass-disc]]:backdrop-blur-none",
      )}
    >
      <div
        aria-hidden
        data-slot="place-bar-surface"
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top)+44px)] bg-background/92 backdrop-blur-[20px] transition-opacity duration-(--ca-dur-short) ease-standard",
          compact ? "opacity-100" : "opacity-0",
        )}
      />
      <AppBar
        tone="photo"
        parent="/map"
        overflow={overflow}
        overflowLabel={placeOverflowLabel(name)}
        className="px-2 pt-[calc(env(safe-area-inset-top)+6px)] transition-[padding] duration-(--ca-dur-short) ease-standard"
      />
      <p
        aria-hidden
        data-slot="place-bar-title"
        className={cn(
          "pointer-events-none absolute top-[env(safe-area-inset-top)] right-14 left-14 z-10 flex h-11 items-center justify-center truncate font-medium text-[17px] text-ink leading-[22px] transition-[opacity,translate] duration-(--ca-dur-short) ease-standard",
          compact ? "opacity-100" : "translate-y-1.5 opacity-0",
        )}
      >
        <span className="truncate">{name}</span>
      </p>
    </div>
  );
}
