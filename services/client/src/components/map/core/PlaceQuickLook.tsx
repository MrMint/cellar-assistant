"use client";

import { useCallback, useMemo } from "react";
import { useMutation, useQuery } from "urql";
import { Directions, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import {
  QuickLook,
  type QuickLookItem,
} from "@/components/app/overlays/QuickLook";
import { BAND_FILL, bandName } from "@/components/app/parts/Rank";
import { Button } from "@/components/ui/button";
import { failureFromTransport, unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import { usePlaceRanks } from "../hooks/usePlaceRanks";
import {
  type PlaceInteractionPatch,
  usePlaceToggles,
} from "../hooks/usePlaceToggles";
import { PlaceAddPhotoDialog, usePlacePhotos } from "../places/PlacePhotos";
import {
  PlaceActionsRow,
  placePrimary,
  rankLine,
} from "../places/PlaceSections";
import { PlaceCardQuery, RecordPlaceInteractionMutation } from "../queries";
import type { PlaceResult, UserLocation } from "../types";
import {
  categoryWords,
  directionsOf,
  distanceTo,
  distanceWords,
} from "./map-places";
import type { PlaceRank } from "./place-ranks";

/** "120 m from you", or "Here" within 25 m (CROSS-LOT distance origin). */
export function fromYouWords(meters: number | null): string | null {
  if (meters === null) return null;
  const words = distanceWords(meters);
  return words === "Here" ? words : `${words} from you`;
}

/**
 * The card's verdict row (Map board `place`, Q-97, W-14): ranked, the rank
 * tile, the band and "of 113 · <list>" (O-2), the list being the one the map
 * came from when it holds the place (H-29, H-30: read per place and list,
 * never from a card cached for another list); not ranked, "Not ranked" and
 * "Add to a list", which opens the place's page where the list picker is.
 */
function Verdict({
  rank,
  addHref,
  addSolid,
}: {
  rank: PlaceRank | null;
  addHref: string;
  addSolid: boolean;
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
      className="flex min-h-14 items-center justify-between gap-3"
    >
      <span className="t-body text-ink-2">Not ranked</span>
      <Button asChild variant={addSolid ? "default" : "outline"}>
        <Link href={addHref}>Add to a list</Link>
      </Button>
    </div>
  );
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
  href,
  viewer,
  onChanged,
}: {
  place: PlaceResult;
  origin: UserLocation | null;
  rank: PlaceRank | null;
  href: string;
  /** The card's viewer half once it has answered for this place. */
  viewer: PlaceCardViewer | null;
  onChanged: () => void;
}) {
  const directions = directionsOf(place);
  const primary = placePrimary({
    ranked: Boolean(rank?.band),
    closed: false,
    distanceMeters: distanceTo(place, origin),
    review: place.review_status ?? "APPROVED",
  });
  return (
    <div className="mt-2 flex flex-col gap-3">
      <Verdict rank={rank} addHref={href} addSolid={primary === "add"} />
      {/* One order on card and page: verdict, then Directions, full width. */}
      <Button
        asChild
        variant={primary === "directions" ? "default" : "outline"}
        className="w-full"
      >
        <a href={directions.href} target="_blank" rel="noopener noreferrer">
          <Directions aria-hidden strokeWidth={ICON_STROKE} />
          {directions.label}
        </a>
      </Button>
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
function withCard(place: PlaceResult, card: PlaceCardData | null): PlaceResult {
  if (card === null || card.id !== place.id) return place;
  return {
    ...place,
    name: card.name,
    primary_category: card.primaryCategory ?? place.primary_category,
    street_address: card.address ?? place.street_address,
    rating: card.rating ?? place.rating,
  };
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
}) {
  const shown = Math.min(index, Math.max(0, places.length - 1));
  const currentId = places[shown]?.id ?? null;
  const [{ data }, refetchCard] = useQuery({
    query: PlaceCardQuery,
    variables: { id: currentId ?? "", fromListId },
    pause: !open || currentId === null,
    requestPolicy: "cache-and-network",
  });
  const card =
    data?.placeCard.__typename === "PlaceCard" ? data.placeCard : null;
  // The card is keyed by place, not by interaction: read it again after a write.
  const onChanged = useCallback(
    () => refetchCard({ requestPolicy: "network-only" }),
    [refetchCard],
  );
  const placeIds = useMemo(() => places.map((place) => place.id), [places]);
  const ranks = usePlaceRanks({ placeIds, fromListId, active: open });
  const items: QuickLookItem[] = useMemo(
    () =>
      places
        .map((row) => withCard(row, card))
        .map((place) => {
          const away = distanceTo(place, origin);
          return {
            id: place.id,
            title: place.name,
            // "Cocktail bar · 118 King St · 502 m"
            meta: [
              categoryWords(place.primary_category),
              place.street_address,
              away === null ? null : distanceWords(away),
            ]
              .filter(Boolean)
              .join(" · "),
            extra: (
              <PlaceLookExtra
                place={place}
                origin={origin}
                rank={ranks.get(place.id) ?? null}
                href={hrefFor(place)}
                viewer={card?.id === place.id ? card : null}
                onChanged={onChanged}
              />
            ),
            href: hrefFor(place),
          };
        }),
    [places, card, origin, hrefFor, ranks, onChanged],
  );
  return (
    <QuickLook
      open={open && items.length > 0}
      onOpenChange={onOpenChange}
      items={items}
      index={shown}
      onIndexChange={onIndexChange}
      stepNoun="place"
      openQuiet
    />
  );
}
