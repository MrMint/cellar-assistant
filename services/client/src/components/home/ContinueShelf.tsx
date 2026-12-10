"use client";

import { useEffect, useRef, useState } from "react";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { CellarTile } from "@/components/app/parts/CellarTile";
import { Heart } from "@/components/app/parts/Heart";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { useFavorite } from "@/components/cellar/list/useFavorite";
import { type OpenBottle, openSeeAllHref } from "./continue";
import { openRail } from "./drink-soon";
import { SEE_ALL_CLASS, SectionHead } from "./HomeLayout";
import { PressLink } from "./PressLink";

/** How many open bottles the rail carries. */
export const RAIL_LIMIT = 20;

/**
 * `now` for windows: the server's request instant first, so the hydration
 * pass prints what the server did, then the browser's own.
 */
const useNow = (serverNow: number): number => {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

/**
 * Open (Landing): the rail of open bottles as cellar tiles, the furthest past
 * its best first with a "Past its best" badge, the rest with their level, and
 * "See all" in the head to the open bottles in Cellars. No action in a tile's
 * foot (CROSS-LOT): Pour lives on the item's bottle card. Drink soon and
 * "Rate the n" left Home (F-34, RA-17(8), RA-18(4)): Drink soon lives on the
 * Cellars index, where a row goes to the bottle page and nothing opens a
 * bottle in one tap.
 */
export function ContinueSection({
  bottles,
  total = bottles.length,
  serverNow,
}: {
  /** Every open bottle Home read, newest opened first. */
  bottles: readonly OpenBottle[];
  /** How many are open in all (the connection's count). */
  total?: number;
  serverNow: number;
}) {
  const now = useNow(serverNow);
  const rail = openRail(bottles, now).slice(0, RAIL_LIMIT);
  if (rail.length === 0) return null;
  return (
    <section aria-labelledby="open-heading" className="flex flex-col gap-2">
      <SectionHead
        id="open-heading"
        title="Open"
        count={Math.max(total, bottles.length)}
        action={
          <Link
            href={openSeeAllHref(bottles)}
            underline="none"
            className={SEE_ALL_CLASS}
            aria-label="See all open items"
          >
            See all
          </Link>
        }
      />
      <ul className="-mx-4 m-0 flex list-none snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 -mt-1 py-1 [scrollbar-width:none] md:mx-0 md:scroll-px-0 md:px-0 [&::-webkit-scrollbar]:hidden">
        {rail.map(({ bottle, badge }) => (
          <li
            key={bottle.id}
            data-slot="open-bottle"
            data-past={badge.past || undefined}
            className="w-[150px] shrink-0 snap-start md:w-[calc((100%-36px)/4)]"
          >
            <CellarTile
              className="h-full"
              name={
                <PressLink href={bottle.href} overlay>
                  {bottle.title}
                </PressLink>
              }
              maker={bottle.maker}
              style={bottle.styleName}
              glyph={itemTypeTokens[bottle.type].glyph}
              photoUrl={bottle.photoUrl}
              photoPlaceholder={bottle.placeholder}
              plate={
                <LabelPlate
                  type={bottle.type}
                  plate={bottle.plate}
                  styleFields={bottle.styleFields}
                />
              }
              rating={bottle.rating}
              badge={badge.text}
              heart={<OpenHeart bottle={bottle} />}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * HOM-55 (Landing "home", WALK-15): the Open tile's heart toggles the item's
 * favorite in place, with Undo. Undo sets the value back through the latest
 * toggle, not the one the tap closed over.
 */
function OpenHeart({ bottle }: { bottle: OpenBottle }) {
  const favorite = useFavorite(bottle.itemId, bottle.type, bottle.favorite);
  const latest = useRef(favorite.set);
  latest.current = favorite.set;
  return (
    <Heart
      on={favorite.on}
      label={
        favorite.on
          ? `Remove ${bottle.name} from favorites`
          : `Add ${bottle.name} to favorites`
      }
      onToggle={(next) => {
        favorite.set(next);
        notify(
          next
            ? `${bottle.name} added to favorites`
            : `${bottle.name} removed from favorites`,
          { undo: () => latest.current(!next) },
        );
      }}
    />
  );
}
