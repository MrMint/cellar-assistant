"use client";

import { useMemo, useState } from "react";
import { useQuery } from "urql";
import {
  Cellar,
  Check,
  ChevronDown,
  ChevronRight,
  Home,
  ICON_STROKE,
  Lists,
  LocationOff,
  Place,
  Scan,
  Star,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import {
  ResponsiveDialog,
  useHeldDesktop,
} from "@/components/app/ResponsiveDialog";
import { foundLine, noMatchLine } from "@/components/capture/place/place-words";
import { WhereNearbyPlacesQuery } from "@/components/capture/place/queries";
import { CapturePlaceSearchQuery } from "@/components/capture/queries";
import {
  rememberWherePick,
  useCookieLocation,
  useWhere,
  useWhereCellars,
  useWherePick,
  WherePlaceFactsQuery,
} from "@/components/capture/where";
import { formatCategoryName } from "@/components/map/places/place-utils";
import { useHasMounted } from "@/components/search/useHasMounted";
import { SearchField } from "@/components/shell/SearchField";
import { AddToTierListModal } from "@/components/tier-list/AddToTierListModal";
import { Button } from "@/components/ui/button";
import {
  formatDistanceIn,
  type Units,
  useUnits,
} from "@/components/user/units";
import { unwrapResult } from "@/lib/api/result";
import { now } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { WhereWaiting } from "./WhereBlockFallback";
import { WherePopover } from "./WherePopover";
import {
  cellarCountLine,
  cellarsAtoZ,
  placeAddHref,
  placeFactsLine,
  type WhereCellar,
  type WherePlace,
  whereState,
} from "./where-pick";

/** "Cocktail bar · Madison · Not ranked" under the place's name. */
function PlaceFacts({ id }: { id: string }) {
  const [{ data, fetching }] = useQuery({
    query: WherePlaceFactsQuery,
    variables: { id },
  });
  const place = data?.place.__typename === "Place" ? data.place : null;
  const card =
    data?.placeCard.__typename === "PlaceCard" ? data.placeCard : null;
  if (place === null) {
    // V3-6: the line's height is kept while it is read.
    return fetching ? (
      <span aria-hidden className="t-cap">
        &nbsp;
      </span>
    ) : null;
  }
  const line = placeFactsLine({
    kind:
      place.primaryCategory == null
        ? null
        : formatCategoryName(place.primaryCategory),
    city: place.locality ?? null,
    rank: card?.yourRank?.rank ?? null,
  });
  return (
    <span className="t-cap truncate text-ink-2" data-slot="where-place-facts">
      {line}
    </span>
  );
}

/**
 * A place the app guessed from your location, which may come (or change) when
 * Home is already drawn (VL-2): as tall as "Where are you?", which it takes
 * the place of, so nothing under it moves. On a phone its name is in t-head,
 * so a long one has two lines in that height (VQ-12). The place's page has the
 * rest.
 */
function GuessedPlace({
  place,
  onNotHere,
  onAddToList,
}: {
  place: WherePlace;
  onNotHere: () => void;
  onAddToList: () => void;
}) {
  return (
    <div data-slot="where-guess" className="flex h-22 flex-col justify-between">
      <div className="-mt-1 flex h-10 items-center md:mt-0 md:h-8 justify-between gap-2">
        <Link
          href={`/places/${place.id}`}
          underline="none"
          aria-label={`You're at ${place.name}`}
          onClick={() => feedback("press")}
          className="-mx-1 -my-1.5 flex min-h-11 min-w-0 items-center gap-1 rounded-md px-1 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-sel"
        >
          <span className={cn(GUESS_NAME, "line-clamp-2 md:line-clamp-1")}>
            At {place.name}
          </span>
          <ChevronRight
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-5 shrink-0 text-ink-3"
          />
        </Link>
        <Button
          variant="outline"
          aria-haspopup="dialog"
          className="-my-1.5 shrink-0"
          onClick={onNotHere}
        >
          Not here?
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 md:flex">
        <Button asChild>
          <Link href={placeAddHref(place.id, "bottle")} underline="none">
            <Star
              aria-hidden
              strokeWidth={ICON_STROKE}
              className={NO_ROOM_FOR_ICON}
            />
            Rate a drink here
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={placeAddHref(place.id, "menu")} underline="none">
            <Scan aria-hidden strokeWidth={ICON_STROKE} />
            Scan menu
          </Link>
        </Button>
        <Button
          variant="outline"
          aria-haspopup="dialog"
          className="max-md:hidden"
          onClick={onAddToList}
        >
          <Lists aria-hidden strokeWidth={ICON_STROKE} />
          Add to a list
        </Button>
      </div>
    </div>
  );
}

// --- the block ---------------------------------------------------------------

const EYEBROW = "t-micro m-0 text-ink-2";

/** The 28/32 light name line ("Home Cellar", the place, "Where are you?"). */
const NAME = "t-screen min-w-0 text-ink";

/** A guessed place's: two lines of it fit where one of {@link NAME} does. */
const GUESS_NAME = "t-head min-w-0 text-ink md:t-screen";

/** VQ-11, R-273: under 375 px "Rate a drink here" has room only without its star. */
const NO_ROOM_FOR_ICON = "max-[375px]:hidden";

/**
 * The picked cellar's trigger ("You're at Home Cellar ▾"): a control, so a
 * 1 px edge-2 outline at 3:1 on every width (F-151, W-a-9; the desktop
 * popover's anchor draws the same, F-61).
 */
export const WHERE_TRIGGER =
  "flex min-h-11 max-w-full items-center gap-2 self-start rounded-md border border-edge-2 px-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-sel";

/** A "Near you" row's distance, in this device's units (F-158, FR-1). */
export const whereSheetDistance = (metres: number, units: Units): string =>
  formatDistanceIn(Math.max(0, metres), units);

/**
 * Home's where-block (HOM-3, Landing `home`, `bar`, `off`): "You're at" and
 * where that is, read from MC-where (`useWhere()`) and the sheet's last pick.
 *
 * - **A cellar**: its name and a chevron, one button that opens the where
 *   sheet ("You're at Home Cellar. Change").
 * - **A place**: its name is the door to its page; "Not here?" opens the
 *   sheet; then Rate a drink here (the one solid) and Scan menu (outline).
 *   A place the app only guessed says the same in "Where are you?"'s height
 *   ({@link GuessedPlace}).
 * - **Neither**: "Where are you?" with "At <your biggest cellar>" and
 *   "Pick a place".
 *
 * MC-where settles after mount (it lives in this browser), so the server
 * and the first client render draw the eyebrow over a skeleton line.
 */
export function WhereBlock() {
  const where = useWhere();
  const pick = useWherePick();
  const read = useWhereCellars();
  const position = useCookieLocation();
  const cellars: readonly WhereCellar[] = read ?? [];
  // Settled once mounted and the viewer's cellars have answered.
  const mounted = useHasMounted() && read !== null;
  const [open, setOpen] = useState(false);
  const nowhere = pick?.kind === "none";
  const [listOpen, setListOpen] = useState(false);
  const state = whereState({ where, pick, cellars });
  // Home-desktop `home-where`: from `md` the popover, not the sheet.
  const desktop = useHeldDesktop(open);

  const openSheet = () => {
    feedback("press");
    setOpen(true);
  };
  const openList = () => {
    feedback("press");
    setListOpen(true);
  };
  // Home-desktop § Keys: Y opens the where popover.
  useAppKey("y", () => {
    if (!desktop || !mounted) return false;
    setOpen(true);
  });
  usePageKeys(desktop ? HOME_WHERE_KEYS : null);
  const selected = !mounted
    ? null
    : state.kind === "cellar"
      ? state.cellar.id
      : state.kind === "place"
        ? state.place.id
        : null;
  const onPickCellar = (cellar: WhereCellar) => {
    pickCellar(cellar);
    setOpen(false);
  };
  const onPickPlace = (place: WherePlace) => {
    pickPlace(place);
    setOpen(false);
  };
  const onPickNowhere = () => {
    rememberWherePick({ kind: "none", at: now() });
    setOpen(false);
  };
  // MC-where keeps the pick, so ＋ files where the person said (H5-81).
  const pickCellar = (cellar: WhereCellar) => {
    rememberWherePick({ kind: "cellar", id: cellar.id, at: now() });
  };
  const pickPlace = (place: WherePlace) => {
    rememberWherePick({
      kind: "place",
      id: place.id,
      name: place.name,
      at: now(),
    });
  };

  const block = (
    <div className="flex flex-col gap-1">
      {!mounted ? (
        <WhereWaiting />
      ) : state.kind === "cellar" ? (
        <>
          <p className={EYEBROW}>You're at</p>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`You're at ${state.cellar.name}. Change`}
            onClick={openSheet}
            className={WHERE_TRIGGER}
          >
            {state.cellar.home ? (
              <Home
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 shrink-0 text-ink-2"
              />
            ) : (
              <Cellar
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 shrink-0 text-ink-2"
              />
            )}
            <span className={cn(NAME, "truncate")}>{state.cellar.name}</span>
            <ChevronDown
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-5 shrink-0 text-ink-2"
            />
          </button>
        </>
      ) : state.kind === "place" && pick?.kind !== "place" ? (
        <GuessedPlace
          place={state.place}
          onNotHere={openSheet}
          onAddToList={openList}
        />
      ) : state.kind === "place" ? (
        <>
          {/* XB-6: the button reaches up past this row, never down into the
              name, which can run under it. */}
          <div className="flex items-start justify-between gap-2">
            <p className={cn(EYEBROW, "mt-0.5")}>You're at</p>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={openSheet}
              className="t-body -mt-3 flex min-h-11 items-center rounded-md border border-edge-2 px-3 font-medium text-act-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
            >
              Not here?
            </button>
          </div>
          <Link
            href={`/places/${state.place.id}`}
            underline="none"
            onClick={() => feedback("press")}
            className="-mx-1 flex min-h-11 items-center gap-2 rounded-md px-1 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-sel"
          >
            <Place
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-6 shrink-0 text-ink-2"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={NAME}>{state.place.name}</span>
              <PlaceFacts id={state.place.id} />
            </span>
            <ChevronRight
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-5 shrink-0 text-ink-3"
            />
          </Link>
          {/* Landing `bar`, Home-desktop `home-bar`: Rate a drink here (the
              one solid), Scan menu, Add to a list. */}
          <div className="mt-2 grid grid-cols-2 gap-2 md:flex md:flex-wrap">
            <Button asChild>
              <Link
                href={placeAddHref(state.place.id, "bottle")}
                underline="none"
              >
                <Star
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className={NO_ROOM_FOR_ICON}
                />
                Rate a drink here
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link
                href={placeAddHref(state.place.id, "menu")}
                underline="none"
              >
                <Scan aria-hidden strokeWidth={ICON_STROKE} />
                Scan menu
              </Link>
            </Button>
            <Button
              variant="outline"
              aria-haspopup="dialog"
              className="col-span-2"
              onClick={openList}
            >
              <Lists aria-hidden strokeWidth={ICON_STROKE} />
              Add to a list
            </Button>
          </div>
        </>
      ) : (
        <>
          <h2 className={cn(NAME, "m-0")}>Where are you?</h2>
          <div
            className={cn(
              "mt-2 grid gap-2 md:flex md:flex-wrap",
              state.fallback === null ? "grid-cols-1" : "grid-cols-2",
            )}
          >
            {state.fallback !== null && (
              <Button
                variant="outline"
                onClick={() => {
                  if (state.fallback !== null) pickCellar(state.fallback);
                }}
              >
                <Home
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="max-md:hidden"
                />
                <span className="truncate">At {state.fallback.name}</span>
              </Button>
            )}
            <Button
              variant="outline"
              aria-haspopup="dialog"
              onClick={openSheet}
            >
              <Place
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="max-md:hidden"
              />
              Pick a place
            </Button>
          </div>
        </>
      )}
      {mounted && state.kind === "place" && (
        <AddToTierListModal
          open={listOpen}
          onClose={() => setListOpen(false)}
          entityId={state.place.id}
          entityType="place"
          entityName={state.place.name}
        />
      )}
    </div>
  );

  return (
    <section
      aria-label="Where you are"
      data-slot="home-where"
      className="flex flex-col gap-1"
    >
      {desktop ? (
        <WherePopover
          open={open}
          onOpenChange={setOpen}
          anchor={block}
          cellars={cellars}
          selected={selected}
          nowhere={nowhere}
          onPickNowhere={onPickNowhere}
          location={open ? position : null}
          onPickCellar={onPickCellar}
          onPickPlace={onPickPlace}
        />
      ) : (
        <>
          {block}
          <WhereSheet
            open={open}
            onOpenChange={setOpen}
            cellars={cellars}
            selected={selected}
            nowhere={nowhere}
            onPickNowhere={onPickNowhere}
            onPickCellar={onPickCellar}
            onPickPlace={onPickPlace}
          />
        </>
      )}
    </section>
  );
}

/** Home's own key beside Activity's (Home-desktop § Keys). */
export const HOME_WHERE_KEYS: KeyGroup = {
  title: "On Home",
  rows: [{ keys: "Y", does: "Where you are" }],
};

// --- the where sheet -------------------------------------------------------

const ROW =
  "flex min-h-16 w-full min-w-0 items-center gap-3 px-3 py-2 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-act-ink active:bg-sel";

/** The radio: an ink-3 ring, or the teal disc with a check (as MakerSheet). */
function Radio({ on }: { on: boolean }) {
  return on ? (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-act text-on-act"
    >
      <Check className="size-4" strokeWidth={2.5} />
    </span>
  ) : (
    <span
      aria-hidden
      className="size-6 shrink-0 rounded-full border-2 border-ink-3"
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

/** How many places "Near you" lists. */
const NEAR_YOU_LIMIT = 8;

/**
 * Landing `where-sheet`: "Where are you?", "Not at a place" (V3-5), every cellar of yours A to Z,
 * then the places near you by distance (from the location the map already
 * holds; this never asks for it), and the Search places field pinned at the
 * foot. What it finds takes the lists' place, as in the desktop popover, so a
 * place by name is picked here too (HOME-3). Each part is a listbox: a row is
 * an option, and picking one closes the sheet.
 */
export function WhereSheet({
  open,
  onOpenChange,
  cellars,
  selected,
  nowhere,
  onPickNowhere,
  onPickCellar,
  onPickPlace,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cellars: readonly WhereCellar[];
  selected: string | null;
  /** "Not at a place" is the pick that counts. */
  nowhere: boolean;
  onPickNowhere: () => void;
  onPickCellar: (cellar: WhereCellar) => void;
  onPickPlace: (place: WherePlace) => void;
}) {
  const position = useCookieLocation();
  const location = open ? position : null;
  const [units] = useUnits();
  const [{ data }] = useQuery({
    query: WhereNearbyPlacesQuery,
    variables: {
      location: {
        lat: location?.latitude ?? 0,
        lng: location?.longitude ?? 0,
      },
      limit: NEAR_YOU_LIMIT,
    },
    pause: location === null,
  });
  const [query, setQuery] = useState("");
  // The field unmounts with the sheet, so its words go with it.
  if (!open && query !== "") setQuery("");
  const searching = query.length >= 2;
  const [search] = useQuery({
    query: CapturePlaceSearchQuery,
    variables: { query, first: NEAR_YOU_LIMIT },
    pause: !open || !searching,
  });
  const found = useMemo(() => {
    const result = unwrapResult(
      search.data?.placeSearch,
      "PlaceSearchConnection",
    );
    return result.ok
      ? result.data.edges.map(({ node }) => ({
          id: node.id,
          name: node.name,
          line: foundLine(
            node.primaryCategory,
            node.locality,
            node.closedPermanently,
          ),
        }))
      : [];
  }, [search.data]);
  const near =
    location === null
      ? []
      : (data?.me?.nearbyPlaces.edges.map(({ node }) => ({
          id: node.place.id,
          name: node.place.name,
          line: whereSheetDistance(node.distanceMeters, units),
        })) ?? []);
  const places = searching ? found : near;
  const pick = (run: () => void) => {
    feedback("tick");
    run();
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Where are you?"
      hideTitle
      footer={
        <SearchField
          onDebounced={(value) => setQuery(value.trim())}
          debounceTimeout={300}
          placeholder="Search places"
          searching={searching && search.fetching}
          className="w-full"
        />
      }
    >
      <div className="flex flex-col gap-4 pb-2">
        {/* Landing where-sheet's h-m title (22/26 light), not the kit's
            large sheet title; the dialog keeps it as its accessible name. */}
        <p
          aria-hidden
          // Clear of the sheet's handle, which a hidden title leaves bare.
          className="m-0 pt-3 font-light text-[22px] text-ink leading-[26px]"
        >
          Where are you?
        </p>
        {!searching && (
          <div
            role="listbox"
            aria-label="No place"
            className="overflow-hidden rounded-md bg-card"
          >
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
          </div>
        )}
        {!searching && cellars.length > 0 && (
          <div>
            <p id="where-cellars" className="t-micro m-0 mb-2 text-ink-2">
              Your cellars
            </p>
            <div
              role="listbox"
              aria-labelledby="where-cellars"
              className="flex flex-col divide-y divide-rule overflow-hidden rounded-md bg-card"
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
                      <span className="t-cap tabular text-ink-2">
                        {cellarCountLine(cellar)}
                      </span>
                    </span>
                    <Radio on={on} />
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {places.length > 0 && (
          <div>
            <p id="where-near" className="t-micro m-0 mb-2 text-ink-2">
              {searching ? "Places" : "Near you"}
            </p>
            <div
              role="listbox"
              aria-labelledby="where-near"
              className="flex flex-col divide-y divide-rule overflow-hidden rounded-md bg-card"
            >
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
                      <span className="t-cap tabular text-ink-2">
                        {place.line}
                      </span>
                    </span>
                    <Radio on={on} />
                  </button>
                );
              })}
            </div>
            {searching && (
              <p className="t-cap m-0 mt-2 text-ink-3">
                Place details from Google
              </p>
            )}
          </div>
        )}
        {searching && !search.fetching && found.length === 0 && (
          <p role="status" className="t-body m-0 py-2 text-ink-2">
            {noMatchLine(query)}
          </p>
        )}
      </div>
    </ResponsiveDialog>
  );
}
