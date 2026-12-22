"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { CellarTile } from "@/components/app/parts/CellarTile";
import { Heart } from "@/components/app/parts/Heart";
import { formatKitScore, Stars } from "@/components/app/parts/Stars";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { useFavorite } from "@/components/cellar/list/useFavorite";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { type OpenBottle, openSeeAllHref } from "./continue";
import { openRail } from "./drink-soon";
import { SEE_ALL_CLASS, SectionHead, SeeAllChevron } from "./HomeLayout";
import { PressLink } from "./PressLink";

/** How many open bottles the rail carries. */
export const RAIL_LIMIT = 20;

/** How many Open tiles a page shows from `lg` (Home-desktop `home`). */
export const DESK_PAGE = 3;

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
  const [page, setPage] = useState(0);
  const rail = openRail(bottles, now).slice(0, RAIL_LIMIT);
  if (rail.length === 0) return null;
  const pages = Math.ceil(rail.length / DESK_PAGE);
  // The rail can shrink under a page (a bottle finished elsewhere).
  const shown = Math.min(page, pages - 1);
  return (
    <section aria-labelledby="open-heading" className="flex flex-col gap-2">
      <SectionHead
        id="open-heading"
        title="Open"
        count={Math.max(total, bottles.length)}
        action={
          <div className="flex items-center gap-2">
            <Link
              href={openSeeAllHref(bottles)}
              underline="none"
              className={SEE_ALL_CLASS}
              aria-label="See all open items"
            >
              See all
              <SeeAllChevron />
            </Link>
            {pages > 1 && (
              <div className="hidden items-center gap-2 lg:flex">
                <PageButton
                  label="Previous"
                  disabled={shown === 0}
                  onClick={() => setPage(shown - 1)}
                >
                  <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
                </PageButton>
                <PageButton
                  label="Next"
                  disabled={shown >= pages - 1}
                  onClick={() => setPage(shown + 1)}
                >
                  <ChevronRight aria-hidden strokeWidth={ICON_STROKE} />
                </PageButton>
              </div>
            )}
          </div>
        }
      />
      <ul className="-mx-4 m-0 flex list-none snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 -mt-1 py-1 [scrollbar-width:none] md:mx-0 md:scroll-px-0 md:px-0 lg:overflow-visible [&::-webkit-scrollbar]:hidden">
        {rail.map(({ bottle, badge }, index) => (
          <li
            key={bottle.id}
            data-slot="open-bottle"
            data-past={badge.past || undefined}
            className={cn(
              "w-[150px] shrink-0 snap-start md:w-[calc((100%-36px)/4)] lg:w-[calc((100%-24px)/3)]",
              // Home-desktop `home`: three at a time, paged with ‹ ›.
              Math.floor(index / DESK_PAGE) !== shown && "lg:hidden",
            )}
          >
            <CellarTile
              className="@container h-full"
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
              verdict={<OpenVerdict rating={bottle.rating} />}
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
 * Open's ‹ and › from `lg` (Home-desktop `home`): a 36 box with a 44 target,
 * outlined at 3:1 (FR-1); disabled, a `raised` box with an `ink-3` glyph
 * (D15), not a faded one.
 */
function PageButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        feedback("press");
        onClick();
      }}
      className="relative flex size-9 items-center justify-center rounded-md border border-edge-2 text-ink outline-none after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-sel disabled:border-transparent disabled:bg-raised disabled:text-ink-3 [@media(hover:hover)]:enabled:hover:bg-raised [&_svg]:size-5"
    >
      {children}
    </button>
  );
}

/**
 * The foot's stars and score, as the tile draws them, except that a tile
 * under the board's 171 (three across the right column at 1280, or the
 * phone's 150) drops the score so the 44 heart stays inside it (F-62,
 * W-a-10). The stars carry the rating on their own.
 */
function OpenVerdict({ rating }: { rating: number | null }) {
  if (rating === null) return null;
  return (
    <>
      <Stars value={rating} tone="owner" size="sm" />
      <span className="t-head tabular @max-[10.5rem]:hidden">
        {formatKitScore(rating)}
      </span>
    </>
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
