"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { useQuery } from "urql";
import {
  Cellar,
  Check,
  Home,
  ICON_STROKE,
  Place,
  Search,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { nearPlacesFromNodes, nearRowWords } from "@/components/home/near";
import { HomeNearbyPlacesQuery } from "@/components/home/queries";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  cellarCountLine,
  cellarsAtoZ,
  type WhereCellar,
  type WherePlace,
} from "./where-pick";

/** How many places the popover lists (Home-desktop `home-where`). */
export const WHERE_POPOVER_PLACES = 5;

/**
 * A cellar's line in the popover: "Your cellar" for the home cellar (the
 * board's words), else its count line.
 */
export const whereCellarLine = (cellar: WhereCellar): string =>
  cellar.home ? "Your cellar" : cellarCountLine(cellar);

const ROW =
  "flex min-h-13 w-full min-w-0 items-center gap-3 px-2 py-1.5 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-act-ink active:bg-sel [@media(hover:hover)]:hover:bg-raised";

/** The radio: an ink-3 ring, or the teal disc with a check (as the sheet). */
function Radio({ on }: { on: boolean }) {
  return on ? (
    <span
      aria-hidden
      className="flex size-5 shrink-0 items-center justify-center rounded-full bg-act text-on-act"
    >
      <Check className="size-3.5" strokeWidth={2.5} />
    </span>
  ) : (
    <span
      aria-hidden
      className="size-5 shrink-0 rounded-full border-2 border-ink-3"
    />
  );
}

function Well({ icon: Icon }: { icon: typeof Place }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-sm bg-raised">
      <Icon
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 text-ink-2"
      />
    </span>
  );
}

/** ↑ and ↓ move between the options (a listbox's own keys). */
const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>("[role=option]"),
  );
  const at = options.indexOf(document.activeElement as HTMLElement);
  const next =
    event.key === "ArrowDown"
      ? Math.min(options.length - 1, at + 1)
      : Math.max(0, at - 1);
  options[next]?.focus();
  event.preventDefault();
};

/**
 * Home-desktop `home-where` (DSA-14): from `md` "You're at" opens a 340
 * popover under the block, not the phone's sheet. "Where are you?", then
 * one listbox: your cellars A to Z, then the places nearest you with their
 * kind, distance and standing ("Cocktail bar · 35 m · Outstanding"), from
 * the location the map already holds (this never asks for it); Search
 * places at the foot. Picking a row closes it; Esc closes it and focus goes
 * back to the block.
 */
export function WherePopover({
  open,
  onOpenChange,
  anchor,
  cellars,
  selected,
  location,
  onPickCellar,
  onPickPlace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The block the popover hangs under. */
  anchor: ReactNode;
  cellars: readonly WhereCellar[];
  selected: string | null;
  location: { latitude: number; longitude: number } | null;
  onPickCellar: (cellar: WhereCellar) => void;
  onPickPlace: (place: WherePlace) => void;
}) {
  // The same read as Near, so a Home with Near drawn already holds it.
  const [{ data }] = useQuery({
    query: HomeNearbyPlacesQuery,
    variables: {
      location: {
        lat: location?.latitude ?? 0,
        lng: location?.longitude ?? 0,
      },
      categories: null,
      limit: 20,
      first: 20,
    },
    pause: !open || location === null,
  });
  const places =
    location === null || data?.me == null
      ? []
      : nearPlacesFromNodes(
          data.me.nearbyPlaces.edges.map((edge) => edge.node),
        ).slice(0, WHERE_POPOVER_PLACES);
  const pick = (run: () => void) => {
    feedback("tick");
    run();
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>{anchor}</PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={6}
        aria-label="Where are you?"
        role="dialog"
        data-slot="where-popover"
        className="flex w-[340px] flex-col gap-2 rounded-md border-edge bg-card p-3"
      >
        <p id="where-popover-title" className="t-cap m-0 px-1 text-ink-2">
          Where are you?
        </p>
        <div
          role="listbox"
          tabIndex={-1}
          aria-labelledby="where-popover-title"
          onKeyDown={moveFocus}
          className="flex flex-col divide-y divide-rule"
        >
          {cellarsAtoZ(cellars).map((cellar) => {
            const on = cellar.id === selected;
            return (
              <button
                key={cellar.id}
                type="button"
                role="option"
                aria-selected={on}
                className={ROW}
                onClick={() => pick(() => onPickCellar(cellar))}
              >
                <Well icon={cellar.home ? Home : Cellar} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body truncate text-ink">
                    {cellar.name}
                  </span>
                  <span className="t-cap tabular truncate text-ink-2">
                    {whereCellarLine(cellar)}
                  </span>
                </span>
                <Radio on={on} />
              </button>
            );
          })}
          {places.map((place) => {
            const on = place.id === selected;
            return (
              <button
                key={place.id}
                type="button"
                role="option"
                aria-selected={on}
                className={ROW}
                onClick={() =>
                  pick(() => onPickPlace({ id: place.id, name: place.name }))
                }
              >
                <Well icon={Place} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body truncate text-ink">{place.name}</span>
                  <span className="t-cap tabular truncate text-ink-2">
                    {nearRowWords(place).meta}
                  </span>
                </span>
                <Radio on={on} />
              </button>
            );
          })}
        </div>
        <Link
          href="/search?in=places"
          underline="none"
          className={cn(
            "t-body flex h-11 items-center gap-3 rounded-md border border-edge-2 px-3 text-ink-3 outline-none focus-visible:outline-2 focus-visible:outline-act-ink [@media(hover:hover)]:hover:bg-raised",
          )}
        >
          <Search
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-5 shrink-0 text-glyph"
          />
          Search places
        </Link>
      </PopoverContent>
    </Popover>
  );
}
