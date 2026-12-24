"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMutation, useQuery } from "urql";
import {
  ChevronLeft,
  ChevronRight,
  Close,
  Directions,
  ICON_STROKE,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { useOverlayLayer } from "@/components/app/overlays/layers";
import { counterLabel, stepLabels } from "@/components/app/overlays/QuickLook";
import { BAND_FILL, bandName } from "@/components/app/parts/Rank";
import { Button } from "@/components/ui/button";
import { type Units, useUnits } from "@/components/user/units";
import { useReread } from "@/hooks/useReread";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { AddToTierListModal } from "../../tier-list/AddToTierListModal";
import { useEscapeOnTop } from "../hooks/useEscapeOnTop";
import { usePlaceRanks } from "../hooks/usePlaceRanks";
import {
  type PlaceInteractionPatch,
  usePlaceToggles,
} from "../hooks/usePlaceToggles";
import { PlaceAddPhotoDialog, usePlacePhotos } from "../places/PlacePhotos";
import { PlaceActionsRow, rankLine } from "../places/PlaceSections";
import { PlaceCardQuery, RecordPlaceInteractionMutation } from "../queries";
import type { PlaceResult, UserLocation } from "../types";
import {
  CLOSED_FOR_GOOD,
  categoryWords,
  directionsOf,
  distanceTo,
  distanceWords,
  quickLookIndex,
} from "./map-places";
import type { PlaceRank } from "./place-ranks";

/** "120 m from you", or "Here" within 25 m (CROSS-LOT distance origin). */
export function fromYouWords(
  meters: number | null,
  units: Units = "km",
): string | null {
  if (meters === null) return null;
  const words = distanceWords(meters, units);
  return words === "Here" ? words : `${words} from you`;
}

/**
 * The card's verdict row (Map board `place`, Q-97, W-14): ranked, the rank
 * tile, the band and "of 113 · <list>" (O-2), the list being the one the map
 * came from when it holds the place (H-29, H-30: read per place and list,
 * never from a card cached for another list); not ranked, "Not ranked" and
 * a solid "Add to a list" that opens the list picker over the map (F-180).
 */
function Verdict({
  rank,
  onAddToList,
}: {
  rank: PlaceRank | null;
  onAddToList: () => void;
}) {
  if (rank?.band) {
    return (
      <div
        data-slot="quick-verdict"
        className="flex min-h-14 items-center gap-3"
      >
        <span
          data-band={rank.band}
          className={cn(
            "t-head tabular flex size-10 shrink-0 items-center justify-center rounded-sm text-on-band ring-1 ring-band-edge ring-inset",
            BAND_FILL[rank.band],
          )}
        >
          #{rank.rank}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-head text-ink">{bandName(rank.band)}</span>
          <span className="t-cap truncate text-ink-2">{rankLine(rank)}</span>
        </span>
      </div>
    );
  }
  return (
    <div
      data-slot="quick-verdict"
      className="flex min-h-11 items-center justify-between gap-3"
    >
      <span className="t-body text-ink-2">Not ranked</span>
      <Button
        type="button"
        aria-haspopup="dialog"
        className="px-5"
        onClick={onAddToList}
      >
        Add to a list
      </Button>
    </div>
  );
}

/**
 * The card's one solid (Map board `place`, D10): "Add to a list" on a place
 * not ranked yet, else Directions, unless you are at the door (under 50 m).
 */
export function quickCardDirectionsSolid({
  ranked,
  distanceMeters,
}: {
  ranked: boolean;
  distanceMeters: number | null;
}): boolean {
  return ranked && !(distanceMeters !== null && distanceMeters < 50);
}

/** The viewer's half of the card the four tiles read (F-149). */
export type PlaceCardViewer = {
  readonly isFavorite: boolean;
  readonly isVisited: boolean;
  readonly wantToTry: boolean;
};

/**
 * Map board `place` (F-149 / H5-158): the card's four labelled action tiles
 * in fixed slots, the place page's own row (`PlaceActionsRow`): Want to try
 * (Add photo once visited), Visited, Favorite, Share. Each toggles in place;
 * Visited and Want to try offer Undo. A ranked place shows Visited on.
 */
function PlaceCardActions({
  place,
  viewer,
  ranked,
  onChanged,
}: {
  place: PlaceResult;
  viewer: PlaceCardViewer;
  ranked: boolean;
  onChanged: () => void;
}) {
  const [, record] = useMutation(RecordPlaceInteractionMutation);
  const setInteraction = useCallback(
    async (patch: PlaceInteractionPatch): Promise<string | null> => {
      const response = await record({ input: { placeId: place.id, ...patch } });
      if (response.error) return failureFromTransport(response.error).message;
      const written = unwrapResult(
        response.data?.recordPlaceInteraction,
        "PlaceInteraction",
      );
      if (!written.ok) return written.error.message;
      onChanged();
      return null;
    },
    [record, place.id, onChanged],
  );
  const { love, visit } = usePlaceToggles({
    placeId: place.id,
    loved: viewer.isFavorite,
    visited: viewer.isVisited,
    wantToTry: viewer.wantToTry,
    setInteraction,
  });
  const photos = usePlacePhotos({ placeId: place.id, onChanged });
  const share = () => void sharePlace(place);
  return (
    <>
      <PlaceActionsRow
        placeId={place.id}
        placeName={place.name}
        visited={{ on: visit.on, pending: visit.pending, toggle: visit.toggle }}
        loved={{ on: love.on, pending: love.pending, toggle: love.toggle }}
        wantToTry={viewer.wantToTry}
        ranked={ranked}
        onShare={share}
        closed={place.closed_permanently === true}
        shareable={(place.review_status ?? "APPROVED") === "APPROVED"}
        onAddPhoto={photos.openAdd}
      />
      <PlaceAddPhotoDialog
        open={photos.adding}
        onClose={photos.closeAdd}
        onCapture={photos.add}
      />
    </>
  );
}

/** Share → the phone's share sheet, else the link copied (Map board doors). */
async function sharePlace(place: PlaceResult): Promise<void> {
  const url = `${window.location.origin}/places/${place.id}`;
  const data = { title: place.name, url };
  try {
    if (navigator.share && navigator.canShare?.(data)) {
      await navigator.share(data);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(url);
      notify("Link copied", { tone: "success" });
    }
  } catch (cause) {
    // Closing the share sheet is not a failure.
    if (cause instanceof Error && cause.name === "AbortError") return;
    notify("Couldn’t share", { tone: "error" });
  }
}

export function PlaceLookExtra({
  place,
  origin,
  rank,
  viewer,
  onChanged,
  onAddToList,
}: {
  place: PlaceResult;
  origin: UserLocation | null;
  rank: PlaceRank | null;
  /** The card's viewer half once it has answered for this place. */
  viewer: PlaceCardViewer | null;
  onChanged: () => void;
  onAddToList: () => void;
}) {
  const directions = directionsOf(place);
  const solid = quickCardDirectionsSolid({
    ranked: Boolean(rank?.band),
    distanceMeters: distanceTo(place, origin),
  });
  return (
    <div className="flex flex-col gap-3">
      <Verdict rank={rank} onAddToList={onAddToList} />
      {/* One order on card and page: verdict, then Directions, full width.
          A place that closed for good has none (MAP-3), as on its page. */}
      {place.closed_permanently !== true && (
        <Button
          asChild
          variant={solid ? "default" : "outline"}
          className="w-full"
        >
          <a href={directions.href} target="_blank" rel="noopener noreferrer">
            <Directions aria-hidden strokeWidth={ICON_STROKE} />
            {directions.label}
          </a>
        </Button>
      )}
      {/* One order on card and page: verdict, Directions, actions. */}
      {viewer !== null && (
        <PlaceCardActions
          place={place}
          viewer={viewer}
          ranked={Boolean(rank?.band)}
          onChanged={onChanged}
        />
      )}
    </div>
  );
}

type PlaceCardData = {
  readonly id: string;
  readonly name: string;
  readonly primaryCategory: string | null;
  readonly address: string | null;
  readonly rating: number | null;
};

/**
 * MC-placecard: the card's own read over the list row it was opened from.
 * Same fields as the row, so nothing on screen changes (5B restyles); the
 * row stands until the card answers, and wherever it does not.
 */
function withCard(
  place: PlaceResult,
  card: PlaceCardData | null,
  businessStatus: string | null,
): PlaceResult {
  if (card === null || card.id !== place.id) return place;
  return {
    ...place,
    closed_permanently:
      businessStatus === null
        ? place.closed_permanently
        : businessStatus === "CLOSED_PERMANENTLY",
    name: card.name,
    primary_category: card.primaryCategory ?? place.primary_category,
    street_address: card.address ?? place.street_address,
    rating: card.rating ?? place.rating,
  };
}

/**
 * What the phone's quick look shows (F-12, WALK-B-6): the place peeked from
 * the list, or else the selected place — a `?placeId=` deep link, a place
 * just created, a pin off the list — so every way onto a place opens the
 * same card. A selected place on the list keeps the list's pager; one off it
 * is a card of its own. `null`: nothing to show.
 */
export function quickLookFor(
  places: readonly PlaceResult[],
  peekId: string | null,
  selected: PlaceResult | null,
): { places: readonly PlaceResult[]; index: number } | null {
  const peeked = quickLookIndex(places, peekId);
  if (peeked !== null) return { places, index: peeked };
  if (selected === null) return null;
  const listed = quickLookIndex(places, selected.id);
  return listed !== null
    ? { places, index: listed }
    : { places: [selected], index: 0 };
}

/**
 * The map's quick look (Map board 04–06; KIT § 2 "Quick look"): F2a's card
 * over the places in view, in the list's order, with the counter, swipe for
 * the next, and Open page one tap away. A place adds Directions on its own
 * row. Open page goes to the place's page, `/places/<id>` (FR-14), through
 * `hrefFor`. The verdict or Directions is the card's one solid, so Open page
 * is outlined, and the pager says "Previous place" as the tier list does
 * (W3-7).
 */
export function PlaceQuickLook({
  places,
  origin,
  index,
  open,
  onOpenChange,
  onIndexChange,
  hrefFor,
  fromListId = null,
  onRankChanged,
  onListOpenChange,
}: {
  places: readonly PlaceResult[];
  origin: UserLocation | null;
  index: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIndexChange: (index: number) => void;
  hrefFor: (place: PlaceResult) => string;
  /** The list the map was opened from, for the card's rank (O-2). */
  fromListId?: string | null;
  /** The place's rank may have changed: the map's rows and pins read again. */
  onRankChanged?: () => void;
  /** Its Add to a list opened or closed: it outlives the card (R-253). */
  onListOpenChange?: (open: boolean) => void;
}) {
  const shown = Math.min(index, Math.max(0, places.length - 1));
  const currentId = places[shown]?.id ?? null;
  const variables = { id: currentId ?? "", fromListId };
  const [{ data }] = useQuery({
    query: PlaceCardQuery,
    variables,
    pause: !open || currentId === null,
    requestPolicy: "cache-and-network",
  });
  const card =
    data?.placeCard.__typename === "PlaceCard" ? data.placeCard : null;
  // The card is keyed by place, not by interaction: read it again after a write.
  const rereadCard = useReread(PlaceCardQuery, variables);
  const onChanged = useCallback(() => void rereadCard(), [rereadCard]);
  const placeIds = useMemo(() => places.map((place) => place.id), [places]);
  const { ranks, refetch: refetchRanks } = usePlaceRanks({
    placeIds,
    fromListId,
    active: open,
  });
  // MAP-4: the rank an add to a list gave it, or its Undo took back (H-71).
  const onListed = () => {
    onChanged();
    refetchRanks();
    onRankChanged?.();
  };
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => onListOpenChange?.(listOpen), [listOpen, onListOpenChange]);
  // The place that sheet is for. The card goes at a desktop width and the
  // sheet over it stays (R-253), so it can't follow `places`.
  const [listed, setListed] = useState<{ id: string; name: string } | null>(
    null,
  );
  const row = places[shown];
  const showing = open && row !== undefined;
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  // Escape and Back close the card; a sheet opened from it closes first, and
  // the Escape that closes the list picker leaves the card open (F-211).
  const closeOnEscape = useEscapeOnTop(listOpen, close);
  // Held under an open sheet, or turning back would put the card's on top.
  useOverlayLayer(showing || listOpen, closeOnEscape, { escape: true });
  const cardRef = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Focus moves into the card when it opens and back to the pin's opener
  // when it closes; the map behind stays live (no scrim, no focus trap).
  useEffect(() => {
    if (!showing) return;
    const active = document.activeElement;
    opener.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    cardRef.current?.focus({ preventScroll: true });
    return () => {
      const back = opener.current;
      opener.current = null;
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [showing]);
  const listFor = listed ?? row;
  const listSheet = listFor !== undefined && (
    <AddToTierListModal
      open={listOpen}
      onClose={() => {
        setListOpen(false);
        onListed();
      }}
      onUndone={onListed}
      entityId={listFor.id}
      entityType="place"
      entityName={listFor.name}
    />
  );
  // One shape whatever is drawn, so the sheet keeps its place in the tree.
  if (row === undefined) {
    return (
      <>
        {false}
        {listSheet}
      </>
    );
  }
  const place = withCard(
    row,
    card,
    data?.place?.__typename === "Place"
      ? (data.place.enrichment?.googleBusinessStatus ?? null)
      : null,
  );
  return (
    <>
      {showing && (
        <PlaceQuickCard
          ref={cardRef}
          place={place}
          origin={origin}
          rank={ranks.get(place.id) ?? null}
          viewer={card?.id === place.id ? card : null}
          href={hrefFor(place)}
          position={shown + 1}
          total={places.length}
          onStep={(by) => {
            const next = shown + by;
            if (next < 0 || next >= places.length) return;
            feedback("tick");
            onIndexChange(next);
          }}
          onClose={close}
          onChanged={onChanged}
          onAddToList={() => {
            setListed({ id: place.id, name: place.name });
            setListOpen(true);
          }}
        />
      )}
      {listSheet}
    </>
  );
}

/** The card's pager and Close: 44 px outlined squares (Map board `.qc-a`). */
const STEP_CLASS =
  "relative flex size-11 shrink-0 items-center justify-center rounded-md border border-edge-2 text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 [&_svg]:size-6";

/**
 * Map board `place` (`.qc` in the dock, F-180): the place's card docked at
 * the bottom over the live map, above the tab bar. Top to bottom: the pager
 * ("2 of 14", Previous place / Next place) and Close; the name and its line,
 * the whole row opening the place's page (FR-14); the verdict with its "Add
 * to a list"; Directions; the four action tiles. Not modal: no scrim, the
 * map behind still pans and its pins still answer a tap.
 */
export const PlaceQuickCard = forwardRef<
  HTMLElement,
  {
    place: PlaceResult;
    origin: UserLocation | null;
    rank: PlaceRank | null;
    viewer: PlaceCardViewer | null;
    href: string;
    position: number;
    total: number;
    onStep: (by: -1 | 1) => void;
    onClose: () => void;
    onChanged: () => void;
    onAddToList: () => void;
  }
>(function PlaceQuickCard(
  {
    place,
    origin,
    rank,
    viewer,
    href,
    position,
    total,
    onStep,
    onClose,
    onChanged,
    onAddToList,
  },
  ref,
) {
  const labels = stepLabels("place");
  const [units] = useUnits();
  const away = distanceTo(place, origin);
  // "Cocktail bar · 118 King St · 502 m"
  const meta = [
    categoryWords(place.primary_category),
    place.street_address,
    away === null ? null : distanceWords(away, units),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-label={place.name}
      data-slot="place-quick-card"
      className="fixed inset-x-0 bottom-[calc(var(--ca-tabbar-h)+env(safe-area-inset-bottom))] z-40 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-2xl border-edge border-t bg-surface-1 px-5 pt-3 pb-4 text-ink shadow-dlg outline-none"
    >
      <div className="flex h-11 shrink-0 items-center gap-2">
        <button
          type="button"
          aria-label={labels.previous}
          disabled={position <= 1}
          onClick={() => onStep(-1)}
          className={STEP_CLASS}
        >
          <ChevronLeft aria-hidden />
        </button>
        <span data-slot="quick-counter" className="t-cap tabular text-ink-2">
          {counterLabel(position, total)}
        </span>
        <button
          type="button"
          aria-label={labels.next}
          disabled={position >= total}
          onClick={() => onStep(1)}
          className={STEP_CLASS}
        >
          <ChevronRight aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          // FR-1: the board's bare X keeps its outline here.
          className={cn(STEP_CLASS, "ml-auto")}
        >
          <Close aria-hidden />
        </button>
      </div>
      <Link
        href={href}
        underline="none"
        aria-label={`Open ${place.name}`}
        data-slot="quick-open"
        className="flex min-h-11 items-center gap-2 rounded-md text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="t-title m-0 line-clamp-2">{place.name}</h2>
          {place.closed_permanently === true && (
            <span data-slot="quick-closed" className="t-body font-semibold">
              {CLOSED_FOR_GOOD}
            </span>
          )}
          {meta !== "" && (
            <span className="t-cap truncate text-ink-2">{meta}</span>
          )}
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 text-glyph" />
      </Link>
      <PlaceLookExtra
        place={place}
        origin={origin}
        rank={rank}
        viewer={viewer}
        onChanged={onChanged}
        onAddToList={onAddToList}
      />
    </section>
  );
});
