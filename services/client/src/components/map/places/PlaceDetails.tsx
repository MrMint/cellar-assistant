"use client";

import { useUnits } from "@/components/user/units";

/**
 * The place page (Places-Place, J-36) and, at pane width, its body in the
 * map's desktop pane (`PlacePane`).
 *
 * One scrolling page, in the board's order (Places-Place R8 and the (c)
 * round): the hero (a map snippet at the pin, or the photo), the whole name
 * and one meta line of kinds ("Wine bar · Closed"), the summary, the review
 * card on a place you added, Your rank (naming its list, O-2), the address
 * with Directions trailing, the four action tiles, Suggested kinds, On your
 * lists, the Menu section (O-7), Info, "Added by you", Google's credit.
 *
 * Data: `PlaceDetailsQuery` through `usePlaceDetails`; Your rank from
 * `placeCard.yourRank` (the list you came from, `?list=`, else your biggest
 * place list), so the page and the map's card report the same rank; the
 * Menu section's scan from the viewer's newest scan of this place.
 * - The one solid button follows D10 (`placePrimary`).
 * - Love / Visited flip on the tap (X24) through `usePlaceToggles`; a
 *   refusal puts them back.
 * - A failed read is the shared LoadError (STATES-3, MC-error); no raw
 *   transport text.
 */

import { useSearchParams } from "next/navigation";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery } from "urql";
import { AppBar, type AppBarOverflowItem } from "@/components/app/AppBar";
import { EmptyState } from "@/components/app/EmptyState";
import {
  Camera,
  Delete,
  Directions,
  Edit,
  ICON_STROKE,
  Lists,
  MapIcon,
  Ranked,
  RemoveFromList,
} from "@/components/app/icons";
import { OfflineStrip } from "@/components/app/overlays/OfflineStrip";
import { ShareSheet } from "@/components/app/overlays/ShareSheet";
import { Page } from "@/components/app/Page";
import type { Band } from "@/components/app/parts/Rank";
import { useNavigate } from "@/components/app/useNavigate";
import { useCookieLocation } from "@/components/capture/where";
import { PhotoViewer } from "@/components/item/parts/PhotoViewer";
import { LoadError } from "@/components/shell/ShellMessage";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { unwrapResult } from "@/lib/api/result";
import { formatDistance } from "@/lib/capture/menu-place";
import { cn } from "@/lib/utils";
import { AddToTierListModal } from "../../tier-list/AddToTierListModal";
import { CLOSED_FOR_GOOD } from "../core/map-places";
import { PaneMore } from "../desktop/pane-more";
import { usePlaceDetails } from "../hooks/usePlaceDetails";
import { usePlaceToggles } from "../hooks/usePlaceToggles";
import { useRereadPlace } from "../hooks/useRereadPlace";
import { PlaceCardQuery } from "../queries";
import { GoogleAttribution } from "./GoogleAttribution";
import { reportedFirst, useOwnListEntries } from "./own-list-entries";
import { PlaceAppBar, placeOverflowLabel } from "./PlaceAppBar";
import {
  PLACE_HEAD_ID,
  PlaceDesktopHeader,
  PlaceOverflowMenu,
} from "./PlaceDesktopHeader";
import {
  PlaceDetailsShell,
  type PlaceHero as PlaceHeroData,
} from "./PlaceDetailsShell";
import {
  PlaceEntryEdit,
  type PlaceEntryEditMode,
  useRemovePlaceEntry,
} from "./PlaceEntryEdit";
import { PlaceHero } from "./PlaceHero";
import { PlaceMenuSection } from "./PlaceMenuItems";
import { PlacePageKeys } from "./PlacePageKeys";
import {
  PlaceAddPhotoDialog,
  PlacePhotoStrip,
  placeHeroPhoto,
  placeShownPhotos,
  usePlacePhotos,
} from "./PlacePhotos";
import {
  PlaceDeleteSheet,
  PlaceReviewPanel,
  PlaceSuggestions,
} from "./PlaceReviewPanel";
import {
  actionSlotOne,
  directionsTarget,
  PlaceActionsRow,
  PlaceInfoCard,
  type PlaceListEntry,
  PlaceListsCard,
  PlaceRankBlock,
  type PlaceRankView,
  PlaceWhereCard,
  placePrimary,
  visitedTile,
} from "./PlaceSections";
import { formatCategoryName, metersBetween } from "./place-utils";

const asBand = (band: number | null | undefined): Band | null =>
  band != null && band >= 1 && band <= 5 ? (band as Band) : null;

/** Your rank as the page shows it, from `placeCard.yourRank` (O-2). */
function usePlaceRank(
  placeId: string,
  fromListId: string | null,
  own: readonly PlaceListEntry[],
): { rank: PlaceRankView | null; loading: boolean } {
  const [{ data, fetching }] = useQuery({
    query: PlaceCardQuery,
    variables: { id: placeId, fromListId },
    requestPolicy: "cache-and-network",
  });
  const card = unwrapResult(data?.placeCard, "PlaceCard");
  if (!card.ok) return { rank: null, loading: fetching && data === undefined };
  const reported = card.data.yourRank ?? null;
  if (reported === null) return { rank: null, loading: false };
  const entry = own.find((row) => row.tier_list?.id === reported.listId);
  const band = asBand(entry?.band) ?? asBand(card.data.myBand);
  if (band === null) return { rank: null, loading: false };
  return {
    rank: {
      rank: reported.rank,
      of: reported.of,
      band,
      listId: reported.listId,
      listName: reported.listName,
    },
    loading: false,
  };
}

/** How far the place is from the viewer's last known position, in metres. */
function useDistanceMeters(lat: number, lng: number): number | null {
  const here = useCookieLocation();
  return useMemo(() => {
    if (here === null) return null;
    return metersBetween(here, { latitude: lat, longitude: lng });
  }, [here, lat, lng]);
}

/**
 * F-191 (FR-8): the place's name and kinds under the map pane's slim head,
 * with no image (the board draws none there).
 */
export function PlacePaneTitle({
  name,
  meta,
  children,
}: {
  name: string;
  meta: string;
  children?: ReactNode;
}) {
  return (
    <div data-slot="place-pane-title" className="flex flex-col gap-1 pt-2">
      <h2 className="t-title m-0 text-ink">{name}</h2>
      {meta !== "" && <p className="t-cap m-0 text-ink-2">{meta}</p>}
      {children}
    </div>
  );
}

interface PlaceDetailsProps {
  placeId: string;
  /**
   * The name and category the server already read (X24): drawn in the
   * loading shell while the full read is on its way.
   */
  hero?: PlaceHeroData;
  /** The old `getServerUserId()`; unused — the API knows the viewer. */
  userId?: string;
  /**
   * `page`: the route, with its bar and, from `md`, two columns. `pane`: the
   * same sections in one column inside the map's pane, which has its own
   * chrome.
   */
  variant?: "page" | "pane";
  /** The viewer's rank for it may have changed: the map around it reads again. */
  onRankChanged?: () => void;
}

export function PlaceDetails({
  placeId,
  hero,
  userId = "",
  variant = "page",
  onRankChanged,
}: PlaceDetailsProps) {
  const [units] = useUnits();
  const pane = variant === "pane";
  // From md the page is two columns; the pane stays one at any width.
  const desktop = useMediaQuery(breakpointUp("md")) && !pane;
  // N07/D25: menu scanning is hidden, not refused, where no AI can read one.
  const menuScanOffered = isOffered(useAiCapabilities(), "menuScan");
  const [listModalOpen, setListModalOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [entryMode, setEntryMode] = useState<PlaceEntryEditMode>(null);
  const navigate = useNavigate();

  const {
    place: placeData,
    userInteraction,
    menuItems,
    menuItemCount,
    hasMoreMenuItems,
    loadingMoreMenuItems,
    menuLoadMoreError,
    loadMoreMenuItems,
    enrichment,
    googlePhotos,
    userPhotos,
    tierListEntries: visibleListEntries,
    fetching,
    failure,
    refetch,
    setInteraction,
  } = usePlaceDetails(placeId);
  // CC-3: the visible lists include friends' and public ones; Your rank and
  // On your lists are the viewer's own.
  const ownEntries = useOwnListEntries(placeId, visibleListEntries);
  const fromListId = useSearchParams()?.get("list") ?? null;
  const { rank, loading: rankLoading } = usePlaceRank(
    placeId,
    fromListId,
    ownEntries,
  );
  const reread = useRereadPlace(placeId, fromListId);
  // MAP-4: the page, Your rank and the map around the pane, after a change
  // to the viewer's lists.
  const listsChanged = () => {
    refetch();
    reread();
    onRankChanged?.();
  };
  // F-201: the band sheet edits the entry Your rank reports.
  const tierListEntries = reportedFirst(ownEntries, rank?.listId ?? null);
  const removeFromList = useRemovePlaceEntry({
    placeName: placeData?.name ?? "This place",
    own: tierListEntries,
    onChanged: listsChanged,
  });
  const { love, visit } = usePlaceToggles({
    placeId: placeData?.id,
    loved: !!userInteraction?.is_favorite,
    visited: !!userInteraction?.is_visited,
    wantToTry: userInteraction?.want_to_visit === true,
    setInteraction,
  });
  const photos = usePlacePhotos({ placeId, onChanged: refetch });
  // H5-164: a list's "Add a photo" link (`?photo=1`) opens the camera once,
  // on arrival; the person asked for it with that tap.
  const askedForPhoto = useSearchParams()?.get("photo") === "1";
  const photoAsked = useRef(false);
  const { openAdd } = photos;
  useEffect(() => {
    if (!askedForPhoto || photoAsked.current) return;
    photoAsked.current = true;
    openAdd();
  }, [askedForPhoto, openAdd]);
  const distanceMeters = useDistanceMeters(
    placeData?.location.coordinates[1] ?? 0,
    placeData?.location.coordinates[0] ?? 0,
  );

  if (fetching) {
    // The route's shell, now with the real hero (X24) — not a spinner.
    return <PlaceDetailsShell hero={hero} />;
  }

  // "Not found" and "not yours to see" are one state (§1.6); any other
  // failure is the shared load error, with no transport text (STATES-3).
  if (failure && failure.code !== "NOT_FOUND") {
    return (
      <Page>
        {!pane && <AppBar parent="/map" />}
        <LoadError what="this place" onRetry={refetch} />
      </Page>
    );
  }

  if (!placeData) {
    return (
      <Page>
        <EmptyState
          title="That place isn’t on the map anymore"
          action={
            <Button variant="outline" onClick={() => navigate.push("/map")}>
              Back to the map
            </Button>
          }
        />
      </Page>
    );
  }

  // ── Derived ────────────────────────────────────────────────────────

  const phone = enrichment?.phone ?? placeData.phone;
  const website = enrichment?.website ?? placeData.website;
  const hours = enrichment?.openingHours ?? placeData.hours;
  const summary = placeData.description ?? enrichment?.editorialSummary ?? null;
  const closedForGood = enrichment?.businessStatus === "CLOSED_PERMANENTLY";
  const closedForNow = enrichment?.businessStatus === "CLOSED_TEMPORARILY";
  const review = placeData.review_status;
  const mine = review !== "APPROVED";

  const heroCategory: string | undefined =
    placeData.primary_category ?? placeData.categories[0];
  // One meta line of kinds, through label() (RA-5). Closed for now ends it
  // (PLC-39); closed for good has its own line, no box (MAP-3).
  const meta = [
    ...placeData.categories.slice(0, 2).map(formatCategoryName),
    ...(closedForNow ? ["Closed for now"] : []),
  ].join(" · ");
  const closedLine = closedForGood && (
    <p data-slot="place-closed" className="t-body m-0 font-semibold text-ink">
      {CLOSED_FOR_GOOD}
    </p>
  );

  const primary = placePrimary({
    ranked: rank !== null,
    closed: closedForGood,
    distanceMeters,
    review,
  });
  const distance =
    distanceMeters === null ? null : formatDistance(distanceMeters, units);

  const placeUrl =
    typeof window === "undefined"
      ? `/places/${placeData.id}`
      : `${window.location.origin}/places/${placeData.id}`;

  const openList = () => setListModalOpen(true);
  const openEdit = () => navigate.push(`/places/${placeData.id}/edit`);
  // F-75: the hero is the viewer's own photo, else Google's, else another's.
  const heroPhoto = placeHeroPhoto({ googlePhotos, userPhotos });
  const ownHeroPhoto = heroPhoto?.own ?? null;
  const shownPhotos = placeShownPhotos({ googlePhotos, userPhotos });
  const overflow: AppBarOverflowItem[] = [
    { label: "Add a photo", icon: Camera, onSelect: photos.openAdd },
    ...(ownHeroPhoto
      ? [
          {
            label: "Remove your photo",
            icon: Delete,
            onSelect: () => void photos.remove(ownHeroPhoto),
            destructive: true,
          },
        ]
      : []),
    ...(mine
      ? [
          {
            label: "Edit place",
            icon: Edit,
            onSelect: openEdit,
          },
        ]
      : [{ label: "Add to a list", icon: Lists, onSelect: openList }]),
    {
      label: "Show on the map",
      icon: MapIcon,
      onSelect: () => navigate.push(`/map?placeId=${placeData.id}`),
    },
    // F-201: the entry Your rank shows, on one of the viewer's own lists.
    ...(tierListEntries.length > 0
      ? [
          {
            label: "Change the band",
            icon: Ranked,
            onSelect: () => setEntryMode("band"),
          },
          {
            label: "Remove from list",
            icon: RemoveFromList,
            onSelect: () => void removeFromList(),
            destructive: true,
          },
        ]
      : []),
    // L1-10: Delete lives here, behind its ConfirmSheet; only the creator
    // ever reads an unshared place, and the server refuses anyone else.
    ...(mine
      ? [
          {
            label: "Delete place",
            icon: Delete,
            onSelect: () => setDeleteOpen(true),
            destructive: true,
          },
        ]
      : []),
  ];

  // ── Sections ───────────────────────────────────────────────────────

  // F-191 (FR-8): the map's pane has its own slim head; the place follows
  // with no photo, map strip or discs. The page keeps its hero.
  const heroBlock = pane ? (
    <PlacePaneTitle name={placeData.name} meta={meta}>
      {closedLine}
    </PlacePaneTitle>
  ) : (
    <div
      className={cn("relative", !pane && !desktop && "-mt-4")}
      data-slot="place-hero-block"
    >
      <PlaceHero
        name={placeData.name}
        category={heroCategory}
        categoryLabel={meta}
        photoUrl={heroPhoto?.url}
        onOpenPhoto={
          heroPhoto === null ? undefined : () => setPhotoOpen(heroPhoto.url)
        }
        location={{
          lat: placeData.location.coordinates[1],
          lng: placeData.location.coordinates[0],
        }}
        mapHref={`/map?placeId=${encodeURIComponent(placeData.id)}`}
        rank={rank === null ? null : { rank: rank.rank, band: rank.band }}
        className={cn(
          // Map-desktop `page`: the hero is a 184 map strip across the column.
          desktop &&
            "mx-0 [&>div:first-child]:h-46 [&>div:first-child]:rounded-lg [&>div:first-child>div[aria-hidden]:not([data-slot])]:hidden [&>div:last-child]:px-0",
        )}
      />
      {closedLine}
      <PlacePhotoStrip photos={shownPhotos} onOpen={setPhotoOpen} />
    </div>
  );

  const intro = summary !== null && (
    <p className="t-body m-0 text-ink-2">{summary}</p>
  );

  const reviewCard = (
    // X27 / D28: the creator's review state (PLC-43).
    <PlaceReviewPanel
      placeId={placeData.id}
      status={review}
      rejectionReason={placeData.rejection_reason}
      refetch={refetch}
    />
  );

  const suggestions = (
    <PlaceSuggestions
      placeId={placeData.id}
      categories={placeData.categories}
      description={placeData.description}
      suggestedCategories={placeData.suggested_categories}
      suggestedDescription={placeData.suggested_description}
      refetch={refetch}
    />
  );

  const rankBlock = (
    <PlaceRankBlock
      rank={rank}
      loading={rankLoading}
      addSolid={primary === "add"}
      onAddToList={openList}
      onOpenBand={
        tierListEntries.length > 0 ? () => setEntryMode("band") : undefined
      }
    />
  );

  const where = (
    <PlaceWhereCard
      label={desktop ? "Address" : undefined}
      place={placeData}
      distance={distance}
      directions={
        closedForGood ? "none" : primary === "directions" ? "solid" : "ghost"
      }
    />
  );

  const onAddPhoto = desktop ? undefined : photos.openAdd;
  const actionsRow = (
    <PlaceActionsRow
      placeId={placeData.id}
      placeName={placeData.name}
      visited={visit}
      ranked={rank !== null}
      loved={love}
      wantToTry={userInteraction?.want_to_visit ?? false}
      onShare={() => setShareOpen(true)}
      closed={closedForGood}
      shareable={!mine}
      mine={mine}
      // Map-desktop `page`: Want to try keeps slot one; Add a photo is in "…".
      onAddPhoto={onAddPhoto}
    />
  );

  const menuSection = (
    <PlaceMenuSection
      placeId={placeData.id}
      placeName={placeData.name}
      userId={userId}
      menuItems={menuItems}
      menuItemCount={menuItemCount}
      hasMore={hasMoreMenuItems}
      loadingMore={loadingMoreMenuItems}
      loadMoreError={menuLoadMoreError}
      onLoadMore={loadMoreMenuItems}
      onChanged={refetch}
      // A closed place takes no new menu (Places-Place `closed`).
      scanOffered={menuScanOffered && !closedForGood}
      bySection={desktop}
    />
  );

  const info = <PlaceInfoCard hours={hours} phone={phone} website={website} />;

  const addedByYou = mine && (
    <p className="t-cap m-0 text-center text-ink-2">Added by you</p>
  );

  const footer = (
    // The Places terms require Google's blocks wherever its data shows.
    <GoogleAttribution
      enrichment={enrichment}
      // The pane draws no photo (F-191); the page draws all of them.
      photos={
        pane
          ? []
          : shownPhotos.flatMap((photo) =>
              photo.google === null ? [] : [photo.google],
            )
      }
      className="mb-0 text-center"
    />
  );

  const overlays = (
    // Keyed: the phone's page and the desktop's both hold it, so one that is
    // open keeps what is typed as the width crosses md (VQ-5).
    <Fragment key="overlays">
      <PlacePageKeys
        url={placeUrl}
        offered={{
          directions: !closedForGood,
          wantToTry:
            actionSlotOne({
              mine,
              visited: visitedTile({ visited: visit.on, ranked: rank !== null })
                .on,
              canAddPhoto: onAddPhoto !== undefined,
            }) === "want-to-try",
          copyLink: !mine,
          edit: mine,
        }}
        onAddToList={openList}
        onEdit={openEdit}
      />
      {photoOpen !== null && (
        <PhotoViewer
          url={photoOpen}
          label={placeData.name}
          open
          onOpenChange={(open) => {
            if (!open) setPhotoOpen(null);
          }}
        />
      )}
      <ShareSheet
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={placeData.name}
        url={placeUrl}
      />
      <AddToTierListModal
        open={listModalOpen}
        onClose={() => {
          setListModalOpen(false);
          listsChanged();
        }}
        onUndone={listsChanged}
        entityId={placeData.id}
        entityType="place"
        entityName={placeData.name}
        userId={userId}
      />
      <PlaceEntryEdit
        placeName={placeData.name}
        own={tierListEntries}
        mode={entryMode}
        onModeChange={setEntryMode}
        onChanged={listsChanged}
        onRemove={() => void removeFromList()}
      />
      <PlaceAddPhotoDialog
        open={photos.adding}
        onClose={photos.closeAdd}
        onCapture={photos.add}
      />
      {mine && (
        <PlaceDeleteSheet
          placeId={placeData.id}
          placeName={placeData.name}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
        />
      )}
    </Fragment>
  );

  if (pane) {
    // F-246 (Map-desktop `place`): the board's order under the slim head:
    // the name, Your rank, Directions full width, the action tiles, the
    // description, the address, then the lists, the menu and the rest. The
    // "…" menu goes up into the pane's head.
    const directionsShown = closedForGood ? null : directionsTarget(placeData);
    return (
      <Page>
        <PaneMore>
          <PlaceOverflowMenu
            items={overflow}
            label={placeOverflowLabel(placeData.name)}
            glyph
          />
        </PaneMore>
        <div data-slot="place-head" className="flex flex-col">
          {heroBlock}
        </div>
        {reviewCard}
        {rankBlock}
        {directionsShown !== null && (
          <Button
            asChild
            // The page's one primary: solid when Directions is it.
            variant={primary === "directions" ? "default" : "outline"}
            data-slot="place-pane-directions"
            className="w-full"
          >
            <a
              href={directionsShown.url}
              data-place-key="d"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Directions aria-hidden strokeWidth={ICON_STROKE} />
              {directionsShown.label}
            </a>
          </Button>
        )}
        {actionsRow}
        {intro}
        <PlaceWhereCard
          place={placeData}
          distance={distance}
          directions="none"
        />
        {suggestions}
        <PlaceListsCard entries={tierListEntries} />
        {menuSection}
        {info}
        {addedByYou}
        {footer}
        {overlays}
      </Page>
    );
  }

  if (!desktop) {
    // A phone: one column.
    return (
      <Page>
        {/* FI3-9: pinned, so Back and ⋯ never scroll away with the hero. */}
        {!pane && <PlaceAppBar name={placeData.name} overflow={overflow} />}
        <div data-slot="place-head" className="flex flex-col">
          {heroBlock}
          {/* R-481: under the name, clear of the hero, which is pulled up
              over the shell's own strip. */}
          {!pane && <OfflineStrip placed className="pt-3" />}
          {intro}
        </div>
        {reviewCard}
        {rankBlock}
        {where}
        {actionsRow}
        {suggestions}
        <PlaceListsCard entries={tierListEntries} />
        {menuSection}
        {info}
        {addedByYou}
        {footer}
        {overlays}
      </Page>
    );
  }

  // Map-desktop `page` (DSB-31): one 720 column under the desktop header —
  // the map strip, the name, the summary, Your rank beside the address, the
  // action tiles, On your lists, then the menu (`page-more`).
  return (
    <Page>
      <PlaceDesktopHeader
        name={placeData.name}
        backHref="/map"
        backLabel="Map"
        overflow={overflow}
        overflowLabel={placeOverflowLabel(placeData.name)}
      />
      <div
        data-slot="place-column"
        className="mx-auto flex w-full max-w-180 flex-col gap-6"
      >
        <div
          id={PLACE_HEAD_ID}
          data-slot="place-head"
          className="flex flex-col"
        >
          {heroBlock}
          {intro}
        </div>
        {reviewCard}
        <div className="grid grid-cols-2 items-stretch gap-4 [&>*]:m-0">
          {rankBlock}
          {where}
        </div>
        {actionsRow}
        {suggestions}
        <PlaceListsCard entries={tierListEntries} />
        {menuSection}
        {info}
        {addedByYou}
        {footer}
      </div>
      {overlays}
    </Page>
  );
}
