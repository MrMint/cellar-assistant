"use client";

import { Slot } from "radix-ui";
import {
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery } from "urql";
import {
  Cellar,
  Check,
  Home,
  ICON_STROKE,
  LocationOff,
  Place,
} from "@/components/app/icons";
import { foundLine, noMatchLine } from "@/components/capture/place/place-words";
import { CapturePlaceSearchQuery } from "@/components/capture/queries";
import { nearPlacesFromNodes, nearRowWords } from "@/components/home/near";
import { HomeNearbyPlacesQuery } from "@/components/home/queries";
import { SearchField } from "@/components/shell/SearchField";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { useUnits } from "@/components/user/units";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import {
  cellarCountLine,
  cellarsAtoZ,
  type WhereCellar,
  type WherePlace,
} from "./where-pick";

/** How many places the popover lists (Home-desktop `home-where`). */
export const WHERE_POPOVER_PLACES = 5;

/** One option in the popover's listbox: a cellar of yours, or a place. */
export type WhereOption<P extends { readonly id: string }> =
  | { readonly kind: "cellar"; readonly cellar: WhereCellar }
  | { readonly kind: "place"; readonly place: P };

/**
 * The popover's options in order (F-199, Home-desktop `home-where`): where
 * you are first (the picked cellar or place, else your home cellar), then
 * the places nearest you, then your other cellars A to Z. The listbox shows
 * six rows and scrolls, so the Search places field stays at its foot.
 */
export const whereOptions = <P extends { readonly id: string }>({
  cellars,
  places,
  selected,
}: {
  cellars: readonly WhereCellar[];
  places: readonly P[];
  selected: string | null;
}): WhereOption<P>[] => {
  const all: WhereOption<P>[] = [
    ...places.map((place) => ({ kind: "place" as const, place })),
    ...cellarsAtoZ(cellars).map((cellar) => ({
      kind: "cellar" as const,
      cellar,
    })),
  ];
  const idOf = (option: WhereOption<P>) =>
    option.kind === "cellar" ? option.cellar.id : option.place.id;
  const lead =
    all.find((option) => idOf(option) === selected) ??
    all.find((option) => option.kind === "cellar" && option.cellar.home);
  return lead === undefined
    ? all
    : [lead, ...all.filter((option) => option !== lead)];
};

const ROW =
  "flex min-h-13 w-full min-w-0 items-center gap-3 px-2 py-1.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-act-ink active:bg-sel [@media(hover:hover)]:hover:bg-raised";

/**
 * The block's own trigger (You're at <cellar> ⌄) is a control, so it keeps
 * an outline at 3:1 like every other (F-61, W-a-9): the anchor dresses its
 * direct button child, which is that trigger and nothing else.
 */
const TRIGGER_OUTLINE =
  "[&>button]:border [&>button]:border-edge-2 [&>button]:mx-0 [&>button]:px-3";

/** What the popover opens from, and where focus goes back to on close: the block's trigger ("Not here?" at a place). */
const TRIGGER = "button[aria-haspopup=dialog]";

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

/** From the field at the foot, ↑ goes to the last option and ↓ to the first. */
const intoList = (event: KeyboardEvent<HTMLDivElement>) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const options = Array.from(
    event.currentTarget
      .closest("[data-slot=where-popover]")
      ?.querySelectorAll<HTMLElement>("[role=option]") ?? [],
  );
  const target = event.key === "ArrowDown" ? options[0] : options.at(-1);
  if (target === undefined) return;
  target.focus();
  event.preventDefault();
};

/**
 * Home-desktop `home-where` (DSA-14): from `md` "You're at" opens a 340
 * popover under the button that opened it, not the phone's sheet. "Where
 * are you?", "Not at a place" (V3-5), then one listbox ({@link whereOptions}): where you are, the places nearest you
 * with their kind, distance and standing ("Cocktail bar · 35 m ·
 * Outstanding"), from the location the map already holds (this never asks
 * for it), then your other cellars; six rows show and the rest scroll. The
 * places field at the foot, whose results take the listbox's place in the
 * popover (FR-6). Picking a row closes it; Esc closes it; either way focus
 * goes back to the block's trigger (F-60).
 */
export function WherePopover({
  open,
  onOpenChange,
  anchor,
  cellars,
  selected,
  nowhere,
  onPickNowhere,
  location,
  onPickCellar,
  onPickPlace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The block whose trigger the popover hangs under. */
  anchor: ReactNode;
  cellars: readonly WhereCellar[];
  selected: string | null;
  /** "Not at a place" is the pick that counts. */
  nowhere: boolean;
  onPickNowhere: () => void;
  location: { latitude: number; longitude: number } | null;
  onPickCellar: (cellar: WhereCellar) => void;
  onPickPlace: (place: WherePlace) => void;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  // V3-30: the block is as wide as its column, so the popover hangs from the
  // trigger in it. Found on each render: a pick redraws the block.
  const triggerRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    triggerRef.current =
      anchorRef.current?.querySelector<HTMLElement>(TRIGGER) ??
      anchorRef.current;
  });
  const [units] = useUnits();
  // An outside click keeps its own focus; Escape and a pick come home.
  const closedOutside = useRef(false);
  const [query, setQuery] = useState("");
  // The field unmounts with the popover, so its words go with it.
  if (!open && query !== "") setQuery("");
  const searching = query.length >= 2;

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
  // FR-6: the place picker's search by name, answered in the popover.
  const [search] = useQuery({
    query: CapturePlaceSearchQuery,
    variables: { query, first: WHERE_POPOVER_PLACES },
    pause: !open || !searching,
  });
  const found = useMemo(() => {
    const result = unwrapResult(
      search.data?.placeSearch,
      "PlaceSearchConnection",
    );
    return result.ok ? result.data.edges.map(({ node }) => node) : [];
  }, [search.data]);
  const pick = (run: () => void) => {
    feedback("tick");
    run();
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor virtualRef={triggerRef} />
      <Slot.Root ref={anchorRef} className={TRIGGER_OUTLINE}>
        {anchor}
      </Slot.Root>
      <PopoverContent
        align="start"
        sideOffset={6}
        aria-label="Where are you?"
        role="dialog"
        data-slot="where-popover"
        className="flex max-h-(--radix-popover-content-available-height) w-[340px] flex-col gap-2 rounded-md border-edge bg-card p-3"
        onOpenAutoFocus={() => {
          closedOutside.current = false;
        }}
        onInteractOutside={() => {
          closedOutside.current = true;
        }}
        onCloseAutoFocus={(event) => {
          if (closedOutside.current) return;
          event.preventDefault();
          // After the pick has redrawn the block: its trigger may be new.
          const block = anchorRef.current;
          requestAnimationFrame(() => {
            block?.querySelector<HTMLElement>(TRIGGER)?.focus();
          });
        }}
      >
        <p id="where-popover-title" className="t-cap m-0 px-1 text-ink-2">
          Where are you?
        </p>
        <div
          role="listbox"
          tabIndex={-1}
          aria-labelledby="where-popover-title"
          onKeyDown={moveFocus}
          // About six rows, as the board draws; the rest scroll, so the
          // Search places field is always in view (F-199).
          className="flex max-h-80 min-h-0 flex-col divide-y divide-rule overflow-y-auto overscroll-contain"
        >
          {searching
            ? found.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  role="option"
                  aria-selected={place.id === selected}
                  className={ROW}
                  onClick={() =>
                    pick(() => onPickPlace({ id: place.id, name: place.name }))
                  }
                >
                  <Well icon={Place} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="t-body truncate text-ink">
                      {place.name}
                    </span>
                    <span className="t-cap truncate text-ink-2">
                      {foundLine(
                        place.primaryCategory,
                        place.locality,
                        place.closedPermanently,
                      )}
                    </span>
                  </span>
                  <Radio on={place.id === selected} />
                </button>
              ))
            : null}
          {!searching && (
            <button
              type="button"
              role="option"
              aria-selected={nowhere}
              className={ROW}
              onClick={() => pick(onPickNowhere)}
            >
              <Well icon={LocationOff} />
              <span className="t-body min-w-0 flex-1 text-ink">
                Not at a place
              </span>
              <Radio on={nowhere} />
            </button>
          )}
          {!searching &&
            whereOptions({ cellars, places, selected }).map((option) => {
              if (option.kind === "place") {
                const { place } = option;
                const on = place.id === selected;
                return (
                  <button
                    key={place.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    className={ROW}
                    onClick={() =>
                      pick(() =>
                        onPickPlace({ id: place.id, name: place.name }),
                      )
                    }
                  >
                    <Well icon={Place} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="t-body truncate text-ink">
                        {place.name}
                      </span>
                      <span className="t-cap tabular truncate text-ink-2">
                        {nearRowWords(place, units).meta}
                      </span>
                    </span>
                    <Radio on={on} />
                  </button>
                );
              }
              const { cellar } = option;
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
                      {cellarCountLine(cellar)}
                    </span>
                  </span>
                  <Radio on={on} />
                </button>
              );
            })}
        </div>
        {searching && !search.fetching && found.length === 0 && (
          <p role="status" className="t-body m-0 px-1 py-2 text-ink-2">
            {noMatchLine(query)}
          </p>
        )}
        {searching && found.length > 0 && (
          <p className="t-cap m-0 px-1 text-ink-3">Place details from Google</p>
        )}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: ↑/↓ from the field into the listbox */}
        <div onKeyDown={intoList}>
          <SearchField
            onDebounced={(value) => setQuery(value.trim())}
            debounceTimeout={300}
            placeholder="Search places"
            searching={searching && search.fetching}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
