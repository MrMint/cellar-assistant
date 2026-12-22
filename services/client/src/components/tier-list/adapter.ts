/**
 * From the new API's shapes to the old tier-list props (`types.ts`), plus the
 * one rule the old board did not need: a reorder names a band's **full**
 * membership.
 *
 * Everything the old `[tierListId]/page.tsx` resolved inline — six id buckets,
 * a review-score map, a seven-branch `getItemHref`, the per-type subtitle —
 * lives here as plain functions so it can be tested without a server.
 */

import {
  type ApiItemType,
  ITEM_TYPES,
} from "@/components/cellar-api/itemTypes";
import { categoryWords, metersBetween } from "@/components/map/core/map-places";
import type { UserLocation } from "@/components/map/types";
import type { ActorErrorReason } from "@/lib/api/errors";
import { formatItemVintage } from "@/utilities";
import {
  formatBeerStyle,
  formatCountry,
  formatSakeCategory,
  formatSpiritType,
  formatTeaCategory,
  formatWineVariety,
} from "@/utilities/formatters";
import { displayItemName } from "@/utilities/smart-title-case";
import { BAND_LABELS, BANDS, type TierListEntityType } from "./constants";
import type { TierListHistoryView } from "./history";
import type { InsightsStatus } from "./insights/insights-view";
import type {
  EntryFacets,
  TierListAIInsights,
  TierListAlsoOnList,
  TierListData,
  TierListInsightsData,
  TierListInsightsItem,
  TierListItemDisplay,
} from "./types";

/** The unmasked `TierListItem` fragment, as the page reads it. */
export type TierListItemNode = {
  id: string;
  /** The list it is on: its href carries it (`?list=`, H5-152). */
  tierListId?: string | null;
  /** When it joined the list (H5-104, Added by month). */
  createdAt?: string | null;
  /** F-156: the owner's note on the entry, for compare's "Your note". */
  notes?: string | null;
  /** F-156: the owner's other lists holding it, for compare's "Also on". */
  alsoOn?: {
    edges: { node: TierListAlsoOnList }[];
  } | null;
  band: number;
  position: number;
  entryType: string;
  /** X23: the list owner's review of an item entry; null for places. */
  ownerReview?: { score: number } | null;
  place: {
    id: string;
    name: string;
    displayName: string | null;
    primaryCategory: string | null;
    locality: string | null;
    region: string | null;
    countryCode: string | null;
    /** The filter's Near me (J-27); optional for the pickers' nodes. */
    location?: { lat: number; lng: number } | null;
    myInteraction: { rating: number | null } | null;
    enrichment: {
      googleRating: number | null;
      googleUserRatingsTotal: number | null;
    } | null;
    /** F-15: the row's thumb (optional: the pairwise board reads no photo). */
    photos?: FirstPhoto;
  } | null;
  item: {
    __typename?: string;
    id: string;
    type: string;
    name: string;
    country: string | null;
    myReview: { score: number } | null;
    /** F-15: the crowd's rating, "4.2 (37)" at the row's right. */
    score?: { average: number | null; count: number } | null;
    images?: FirstPhoto;
    /** The filter's Maker group (LST-87): the primary brand first. */
    brands?: {
      edges: { node: { isPrimary: boolean; brand: { name: string } } }[];
    } | null;
    wineVariety?: string | null;
    wineVintage?: string | null;
    wineRegion?: string | null;
    beerStyle?: string | null;
    spiritKind?: string | null;
    sakeCategory?: string | null;
    sakeRegion?: string | null;
    teaCategory?: string | null;
    teaRegion?: string | null;
  } | null;
};

/** `photos(first: 1)` / `images(first: 1)`: only the file's URL is read. */
type FirstPhoto =
  | { edges: { node: { file: { url: string | null } | null } }[] }
  | null
  | undefined;

const firstPhotoUrl = (photos: FirstPhoto): string | null =>
  photos?.edges[0]?.node.file?.url ?? null;

export type TierListCoreNode = {
  id: string;
  name: string;
  description: string | null;
  createdById: string;
  /** LISTS-4: null for an anonymous viewer. */
  createdBy?: {
    id: string;
    displayName?: string | null;
    avatarUrl?: string | null;
  } | null;
  privacy: string;
  listType: string;
  aiInsights: unknown;
  contentUpdatedAt: string | null;
  /** F-138: when the list itself last changed (name, privacy, description). */
  updatedAt?: string | null;
  /** N07; optional so a fixture written before it still adapts. */
  insightsStatus?: InsightsStatus | null;
  insightsFailureReason?: ActorErrorReason | null;
  insightsRetryAt?: string | null;
};

const joinParts = (parts: ReadonlyArray<string | number | null | undefined>) =>
  parts
    .filter(
      (part): part is string | number =>
        part !== null && part !== undefined && part !== "",
    )
    .join(" · ");

/** The place fields a board row or a picker row describes a place with. */
export type EntryPlaceFields = {
  primaryCategory: string | null;
  locality: string | null;
  countryCode: string | null;
};

/** The item fields a board row or a picker row describes an item with. */
export type EntryItemFields = Pick<
  NonNullable<TierListItemNode["item"]>,
  | "type"
  | "country"
  | "brands"
  | "wineVariety"
  | "wineVintage"
  | "beerStyle"
  | "spiritKind"
  | "sakeCategory"
  | "sakeRegion"
  | "teaCategory"
  | "teaRegion"
>;

/** The kind in sentence case, "Coffee shop" (LST-2); null when unknown. */
const placeKindWords = (category: string | null): string | null =>
  category === null || category === "" || category === "unknown"
    ? null
    : categoryWords(category);

/**
 * `Wine bar · Austin` (LST-2): the kind in sentence case and the city. The
 * country is not drawn; the quick look and the place page carry it.
 */
export function placeEntrySubtitle(place: EntryPlaceFields): string {
  return joinParts([placeKindWords(place.primaryCategory), place.locality]);
}

/** The drink's maker: its primary brand, else the first one. */
const makerOf = (item: Pick<EntryItemFields, "brands">): string | null => {
  const edges = item.brands?.edges ?? [];
  return (
    (edges.find((edge) => edge.node.isPrimary) ?? edges[0])?.node.brand.name ??
    null
  );
};

/**
 * The line under an item's name: its maker first (LISTS-23, so two drinks
 * called "Pilsner" can be told apart), then the per-type fields — formatted
 * through `utilities/formatters.ts` (N17), so `PINOT_NOIR` reads `Pinot Noir`
 * and `UNITED_STATES` reads `United States`, as on the item page. The board
 * and the Add entry picker both call this, so they cannot disagree.
 */
export function itemEntrySubtitle(item: EntryItemFields): string {
  return joinParts([makerOf(item), itemTypeLine(item)]);
}

function itemTypeLine(item: EntryItemFields): string {
  switch (item.type) {
    case "WINE":
      return joinParts([
        formatWineVariety(item.wineVariety),
        formatItemVintage("WINE", item.wineVintage) ?? null,
        formatCountry(item.country),
      ]);
    case "BEER":
      return formatBeerStyle(item.beerStyle) ?? "";
    case "SPIRIT":
      return formatSpiritType(item.spiritKind) ?? "";
    case "COFFEE":
      return formatCountry(item.country) ?? "";
    case "SAKE":
      return joinParts([
        formatSakeCategory(item.sakeCategory),
        item.sakeRegion,
      ]);
    case "TEA":
      return joinParts([formatTeaCategory(item.teaCategory), item.teaRegion]);
    default:
      return "";
  }
}

/**
 * `/wines/<id>?list=<tierListId>`, `/places/<id>?list=…` — the old
 * `getItemHref`. The `?list=` tells the page which list it was opened from
 * (H5-152); {@link hrefPath} drops it where only the entry matters.
 */
export function entryHref(node: TierListItemNode): string {
  const list =
    node.tierListId === undefined ||
    node.tierListId === null ||
    node.tierListId === ""
      ? ""
      : `?list=${encodeURIComponent(node.tierListId)}`;
  if (node.place !== null) return `/places/${node.place.id}${list}`;
  if (node.item !== null)
    return `/${node.item.type.toLowerCase()}s/${node.item.id}${list}`;
  return "#";
}

/** An href without its query or hash: the entry's page alone. */
export const hrefPath = (href: string): string => href.replace(/[?#].*$/, "");

const NO_FACETS: EntryFacets = {
  kind: null,
  city: null,
  state: null,
  style: null,
  country: null,
  maker: null,
};

/** An item's Style, Country and Maker, as the filter sheet groups them. */
function itemFacets(
  item: NonNullable<TierListItemNode["item"]>,
): Pick<EntryFacets, "style" | "country" | "maker"> {
  const style = (() => {
    switch (item.type) {
      case "WINE":
        return formatWineVariety(item.wineVariety);
      case "BEER":
        return formatBeerStyle(item.beerStyle);
      case "SPIRIT":
        return formatSpiritType(item.spiritKind);
      case "SAKE":
        return formatSakeCategory(item.sakeCategory);
      case "TEA":
        return formatTeaCategory(item.teaCategory);
      default:
        return null;
    }
  })();
  return {
    style: style || null,
    country: formatCountry(item.country) || null,
    maker: makerOf(item),
  };
}

/**
 * One board row: the **owner's** score (X23 — the old board showed the
 * viewer's own, so a friend's list carried the friend's verdicts under the
 * owner's ranking), the viewer's own beside it, and for places Google's
 * rating and count. A place rating is private to whoever gave it, so on
 * someone else's place list the owner's score is absent rather than guessed.
 * The old page showed a vintage as the stored date; it is the year here.
 */
export function itemDisplayFromNode(
  node: TierListItemNode,
  viewerIsOwner = true,
): TierListItemDisplay & {
  addedAt: string | null;
  notes: string | null;
  alsoOn: TierListAlsoOnList[];
} {
  let name = "Unknown item";
  let subtitle = "";
  let ownerScore: number | null = null;
  let viewerScore: number | null = null;
  let publicRating: number | null = null;
  let publicRatingCount: number | null = null;
  let photoUrl: string | null = null;
  let facets: EntryFacets = NO_FACETS;
  let location: UserLocation | null = null;

  const { place, item } = node;
  if (place !== null) {
    name = place.displayName ?? place.name;
    subtitle = placeEntrySubtitle(place);
    viewerScore = place.myInteraction?.rating ?? null;
    ownerScore = viewerIsOwner ? viewerScore : null;
    publicRating = place.enrichment?.googleRating ?? null;
    publicRatingCount = place.enrichment?.googleUserRatingsTotal ?? null;
    photoUrl = firstPhotoUrl(place.photos);
    facets = {
      ...NO_FACETS,
      kind: placeKindWords(place.primaryCategory),
      city: place.locality,
      state: place.region,
    };
    location =
      place.location === null || place.location === undefined
        ? null
        : { latitude: place.location.lat, longitude: place.location.lng };
  } else if (item !== null) {
    name = displayItemName(item.name);
    viewerScore = item.myReview?.score ?? null;
    ownerScore =
      node.ownerReview?.score ?? (viewerIsOwner ? viewerScore : null);
    subtitle = itemEntrySubtitle(item);
    // F-15: the crowd's average, with its count; nobody yet is no rating.
    if (item.score?.average != null && item.score.count > 0) {
      publicRating = item.score.average;
      publicRatingCount = item.score.count;
    }
    photoUrl = firstPhotoUrl(item.images);
    facets = { ...NO_FACETS, ...itemFacets(item) };
  }

  return {
    id: node.id,
    band: node.band,
    position: node.position,
    name,
    subtitle,
    href: entryHref(node),
    ownerScore,
    viewerScore,
    publicRating,
    publicRatingCount,
    photoUrl,
    facets,
    location,
    // H5-104: when the entry joined the list, for Insights' Added by month
    // (`insights-facts.ts` reads it off the row).
    addedAt: node.createdAt ?? null,
    // F-156: compare's "Your note" and "Also on" rows.
    notes: node.notes ?? null,
    alsoOn: node.alsoOn?.edges.map((edge) => edge.node) ?? [],
  };
}

/**
 * The insights panel's rows. The old page built them from **places only**, so
 * a wine list read "Add items to your tier list to see insights" even with AI
 * insights generated for it — a data bug, not the design. Items count here
 * for the band chart and the AI text; their `country` is free text, not an
 * ISO code, so they carry no country/region/category and the place-only
 * cards (passport, heatmap, category donut) stay hidden for item lists.
 */
export function insightsItemsFromNodes(
  nodes: readonly TierListItemNode[],
): TierListInsightsItem[] {
  return nodes.map((node) =>
    node.place !== null
      ? {
          id: node.id,
          band: node.band,
          name: node.place.displayName ?? node.place.name,
          countryCode: node.place.countryCode,
          region: node.place.region,
          primaryCategory: node.place.primaryCategory,
        }
      : {
          id: node.id,
          band: node.band,
          name: displayItemName(node.item?.name) ?? "Unknown",
          countryCode: null,
          region: null,
          primaryCategory: null,
        },
  );
}

const asString = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/**
 * `aiInsights` is JSON, null until generated. The old gate required
 * `palateProfile` **and** `blindSpots`; `blindSpots` is optional in the
 * current prompt (`services/actors/src/lib/ai/prompts.ts`), so the gate is
 * `palateProfile` alone and the Blind Spots card hides when it is absent.
 */
export function aiInsightsFromJson(raw: unknown): TierListAIInsights | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const palateProfile = asString(record.palateProfile);
  if (palateProfile === undefined) return null;
  return {
    palateProfile,
    blindSpots: asString(record.blindSpots),
    hotTake: asString(record.hotTake),
    archetype: asString(record.archetype),
    archetypeDescription: asString(record.archetypeDescription),
    recommendation: asString(record.recommendation),
    generatedAt: asString(record.generatedAt) ?? "",
  };
}

export function tierListDataFrom(
  core: TierListCoreNode,
  nodes: readonly TierListItemNode[],
  viewerId: string | null,
  history: TierListHistoryView | null = null,
): {
  data: TierListData;
  insightsData: TierListInsightsData;
  /** F-138: `TierList.updatedAt`, for the meta line's "Updated". */
  updatedAt: string | null;
} {
  const isOwner = viewerId !== null && core.createdById === viewerId;
  const items = nodes.map((node) => itemDisplayFromNode(node, isOwner));
  return {
    data: {
      id: core.id,
      name: core.name,
      description: core.description ?? null,
      privacy: core.privacy,
      listType: core.listType,
      isOwner,
      createdById: core.createdById,
      owner:
        isOwner || !core.createdBy
          ? null
          : {
              id: core.createdBy.id,
              name: core.createdBy.displayName ?? "Someone",
              avatarUrl: core.createdBy.avatarUrl ?? null,
            },
      itemCount: items.length,
      items,
      history: isOwner ? history : null,
    },
    insightsData: {
      items: insightsItemsFromNodes(nodes),
      aiInsights: aiInsightsFromJson(core.aiInsights),
      contentUpdatedAt: core.contentUpdatedAt ?? null,
      status: core.insightsStatus ?? null,
      failureReason: core.insightsFailureReason ?? null,
      retryAt: core.insightsRetryAt ?? null,
      showPlaceStats: core.listType === "place",
    },
    updatedAt: core.updatedAt ?? null,
  };
}

// ---------------------------------------------------------------------------
// Reorder
// ---------------------------------------------------------------------------

export type BandMap = Record<number, string[]>;

/**
 * The single `reorderTierListBand` call a finished drag needs, or null when
 * nothing moved.
 *
 * The old board sent a per-row diff of `(id, band, position)` for both bands
 * (`reorderBandAction`, non-atomic `allSettled`). The API takes one band's
 * **complete** order and refuses an omission; a cross-band arrival is named in
 * the destination band, and the server renumbers the band it left in the same
 * transaction — so the destination band alone is sent. (Sending the source
 * band too would be redundant, and an emptied band cannot be sent at all.)
 */
export function reorderCallFor(
  before: BandMap,
  after: BandMap,
  sourceBand: number,
  destBand: number,
): { band: number; orderedIds: string[] } | null {
  const bandsToCheck =
    sourceBand === destBand ? [destBand] : [sourceBand, destBand];
  const changed = bandsToCheck.some((band) => {
    const a = before[band] ?? [];
    const b = after[band] ?? [];
    return a.length !== b.length || a.some((id, i) => b[i] !== id);
  });
  if (!changed) return null;
  const orderedIds = after[destBand] ?? [];
  if (orderedIds.length === 0) return null;
  return { band: destBand, orderedIds: [...orderedIds] };
}

/** An entry's rank on the board: 1-based, best band first; null if absent. */
export function rankOf(map: BandMap, id: string): number | null {
  let seen = 0;
  for (const band of BANDS) {
    const ids = map[band] ?? [];
    const at = ids.indexOf(id);
    if (at >= 0) return seen + at + 1;
    seen += ids.length;
  }
  return null;
}

/** The five ranked bands, best first: where a move may land (no Unrated). */
const MOVE_BANDS = [5, 4, 3, 2, 1] as const;

export type EntryMove =
  { kind: "up" } | { kind: "down" } | { kind: "band"; band: number };

/**
 * One Arrange move (SPEC 16) as the board it leaves and the one call it
 * needs. Up and down step one place, crossing into the neighbouring band at
 * a band's edge (to its end going up, its top going down, an empty band
 * included); "Move to band" lands last in that band. `rank` is computed once,
 * here, from `after` — the toast and the row read this one number
 * (CROSS-LOT "One placement, one rank"). Null when nothing would move.
 */
export function moveEntry(
  before: BandMap,
  id: string,
  move: EntryMove,
): {
  after: BandMap;
  /** `movedId` names the moved row for the history's Undo (H5-131/165). */
  call: { band: number; orderedIds: string[]; movedId: string };
  band: number;
  rank: number;
} | null {
  const from = BANDS.find((band) => (before[band] ?? []).includes(id));
  if (from === undefined) return null;
  const after: BandMap = {};
  for (const band of BANDS) after[band] = [...(before[band] ?? [])];
  const source = after[from] ?? [];
  const index = source.indexOf(id);
  let to: number = from;

  if (move.kind === "band") {
    if (move.band === from) return null;
    to = move.band;
    source.splice(index, 1);
    after[to] = [...(after[to] ?? []), id];
  } else {
    const step = move.kind === "up" ? -1 : 1;
    const next = index + step;
    if (next >= 0 && next < source.length) {
      source.splice(index, 1);
      source.splice(next, 0, id);
    } else {
      const at = MOVE_BANDS.indexOf(from as (typeof MOVE_BANDS)[number]);
      const neighbour = at < 0 ? undefined : MOVE_BANDS[at + step];
      if (neighbour === undefined) return null;
      to = neighbour;
      source.splice(index, 1);
      const dest = after[to] ?? [];
      after[to] = move.kind === "up" ? [...dest, id] : [id, ...dest];
    }
  }

  const call = reorderCallFor(before, after, from, to);
  const rank = rankOf(after, id);
  if (call === null || rank === null) return null;
  // Every caller (the board, the item and place planners) sends the row it
  // moved, so the list's Undo names it, not a neighbour a swap moved too.
  return { after, call: { ...call, movedId: id }, band: to, rank };
}

export function bandMapOf(
  items: readonly { id: string; band: number }[],
): BandMap {
  const bands: BandMap = {};
  for (const band of BANDS) bands[band] = [];
  for (const item of items) bands[item.band]?.push(item.id);
  return bands;
}

// ---------------------------------------------------------------------------
// "Add to Tier List" modal
// ---------------------------------------------------------------------------

export type TierListOption = {
  id: string;
  name: string;
  /** The entity's band on this list, or null when it is not on it. */
  alreadyInBand: number | null;
};

/**
 * The old `GetTierListsForItem`: the viewer's **own** lists of the entity's
 * type, each marked with the entity's band if it is already there. The API
 * returns every visible list (`myTierLists` takes no filter), so ownership and
 * type are narrowed here; membership comes from the entity's
 * `tierListEntries`, which only ever names lists the viewer may see.
 */
export function tierListOptionsFor(
  lists: readonly {
    id: string;
    name: string;
    listType: string;
    createdById: string;
  }[],
  entries: readonly { band: number; tierListId: string }[],
  viewerId: string | null,
  entityType: TierListEntityType,
): TierListOption[] {
  if (viewerId === null) return [];
  const bandByList = new Map<string, number>();
  for (const entry of entries) {
    if (!bandByList.has(entry.tierListId)) {
      bandByList.set(entry.tierListId, entry.band);
    }
  }
  return lists
    .filter(
      (list) => list.listType === entityType && list.createdById === viewerId,
    )
    .map((list) => ({
      id: list.id,
      name: list.name,
      alreadyInBand: bandByList.get(list.id) ?? null,
    }));
}

/** `place` → `PLACE`, `wine` → `WINE` — the API's `TierListEntryType`. */
export const entryTypeOf = (
  entityType: TierListEntityType,
): "BEER" | "COFFEE" | "PLACE" | "SAKE" | "SPIRIT" | "TEA" | "WINE" =>
  entityType.toUpperCase() as
    "BEER" | "COFFEE" | "PLACE" | "SAKE" | "SPIRIT" | "TEA" | "WINE";

/**
 * The board href a picker candidate would get once added — `entryHref`'s
 * rule, from the candidate's side, without the `?list=` — so the picker can tell what is already
 * on the list without a second query.
 */
export const candidateHref = (candidate: {
  id: string;
  entityType: TierListEntityType;
}): string =>
  candidate.entityType === "place"
    ? `/places/${candidate.id}`
    : `/${candidate.entityType}s/${candidate.id}`;

/** The hrefs of everything on the board, for {@link candidateHref}. */
export const onListHrefs = (
  items: readonly Pick<TierListItemDisplay, "href">[],
): ReadonlySet<string> => new Set(items.map((item) => hrefPath(item.href)));

/**
 * What the in-page add says when `addTierListItem` refuses. Never the actor's
 * `message`: that is written for a log ("WINE <uuid> is already in tier list
 * <uuid>"), not for a person. The one `CONFLICT` `addItem` can raise for a
 * caller is the entry already being on the list (the others are invariant
 * breaches its own comments call unreachable).
 */
export function addEntryFailureMessage(failure: {
  code: string;
  message: string;
}): string {
  switch (failure.code) {
    case "CONFLICT":
      return "That's already on this list.";
    case "FORBIDDEN":
      return "Only the list's owner can add to it.";
    case "NOT_FOUND":
      return "That list or entry isn't available any more.";
    case "TRANSPORT":
      // `lib/api/result.ts`'s own words for no answer, already for a person.
      return failure.message;
    default:
      return "Couldn't add that. Try again.";
  }
}

/**
 * A list's item type, for what only an item list offers (X08's "Try This
 * Next" catalog lookup); `null` for a place list or an unknown type.
 */
export const itemTypeOfList = (listType: string): ApiItemType | null => {
  const upper = listType.toUpperCase();
  return (ITEM_TYPES as readonly string[]).includes(upper)
    ? (upper as ApiItemType)
    : null;
};

// =============================================================================
// The list's Filter sheet (J-27: LST-16, LST-87, RSH-20..23)
// =============================================================================

/** A Filter sheet group; `band` is the entry's own band. */
export type FacetKey =
  "kind" | "city" | "state" | "style" | "country" | "maker" | "band";

export const FACET_TITLES: Readonly<Record<FacetKey, string>> = {
  kind: "Place type",
  city: "City",
  state: "State",
  style: "Style",
  country: "Country",
  maker: "Maker",
  band: "Band",
};

/** A place list filters by kind, city and state; an item list by style, country and maker. */
export const facetKeysFor = (listType: string): readonly FacetKey[] =>
  listType === "place"
    ? ["kind", "city", "state", "band"]
    : ["style", "country", "maker", "band"];

/** Near me's two radii, in metres (the board's "Within 2 km", "Within 10 km"). */
export const NEAR_RADII = [2000, 10000] as const;

const METRES_PER_MILE = 1609.344;

/** F-176 (FR-13): in miles, clean thresholds of their own: 1 mi and 5 mi. */
export const NEAR_RADII_MI = [METRES_PER_MILE, 5 * METRES_PER_MILE] as const;

/**
 * Near me's radii, in metres, for the device's units: "Within 2 km" and
 * "Within 10 km", or "Within 1 mi" and "Within 5 mi". Each filters at the
 * distance its label names, never at a kilometre radius read in miles.
 */
export const nearRadiiFor = (units: "km" | "mi"): readonly NearRadius[] =>
  units === "mi" ? NEAR_RADII_MI : NEAR_RADII;

/** A radius in metres: one of `NEAR_RADII` or `NEAR_RADII_MI`. */
export type NearRadius = number;

export type ListFilter = {
  near: NearRadius | null;
  picked: Partial<Record<FacetKey, readonly string[]>>;
};

export const NO_FILTER: ListFilter = { near: null, picked: {} };

/**
 * How a distance in metres reads in the device's units (F-158): the client
 * passes `formatDistanceIn` from `user/units.ts` bound to `useUnits()`.
 * Taken as a function because `units.ts` is a client module and this one is
 * read on the server too (`client-boundary.test.ts`).
 */
export type DistanceWords = (metres: number) => string;

/**
 * F-158: the radius in the device's units (Settings, FR-1). A mile radius
 * (`NEAR_RADII_MI`) reads as its round "Within 1 mi" (F-176, FR-13);
 * otherwise, without `inUnits` (kilometres), the board's round "Within 2 km".
 */
export const nearLabel = (
  radius: NearRadius,
  inUnits?: DistanceWords,
): string => {
  const miles = radius / METRES_PER_MILE;
  if ((NEAR_RADII_MI as readonly number[]).includes(radius))
    return `Within ${Math.round(miles)} mi`;
  return inUnits === undefined
    ? `Within ${radius / 1000} km`
    : `Within ${inUnits(radius)}`;
};

/** The entry's value in a group, or null when it has none there. */
export function facetValueOf(
  item: TierListItemDisplay,
  key: FacetKey,
): string | null {
  if (key === "band") return String(item.band);
  const value = item.facets?.[key] ?? null;
  return value === "" ? null : value;
}

/** How a chip names a value: a band by its label, anything else as it is. */
export const facetLabel = (key: FacetKey, value: string): string =>
  key === "band" ? (BAND_LABELS[Number(value)] ?? value) : value;

export type FacetOption = { value: string; label: string; count: number };

/**
 * One group's chips with their counts: by count, most first, then A to Z
 * (A134); Band in band order, best first, an empty band included.
 */
export function facetOptions(
  items: readonly TierListItemDisplay[],
  key: FacetKey,
): FacetOption[] {
  const counts = new Map<string, number>();
  if (key === "band") {
    for (const band of BANDS) if (band > 0) counts.set(String(band), 0);
  }
  for (const item of items) {
    const value = facetValueOf(item, key);
    if (value === null) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const options = Array.from(counts, ([value, count]) => ({
    value,
    label: facetLabel(key, value),
    count,
  }));
  if (key === "band") {
    return options
      .filter((o) => o.value !== "0" || o.count > 0)
      .sort((a, b) => Number(b.value) - Number(a.value));
  }
  return options.sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
}

/** Metres from `origin` to the entry, or null for an entry with no point. */
export function distanceFrom(
  item: TierListItemDisplay,
  origin: UserLocation | null,
): number | null {
  if (origin === null || item.location === null || item.location === undefined)
    return null;
  return metersBetween(origin, item.location);
}

/**
 * Within a group any picked value matches; across groups every group must.
 * Near me needs a place's point and yours: without yours it does not narrow.
 */
export function matchesFilter(
  item: TierListItemDisplay,
  filter: ListFilter,
  origin: UserLocation | null,
): boolean {
  if (filter.near !== null && origin !== null) {
    const meters = distanceFrom(item, origin);
    if (meters === null || meters > filter.near) return false;
  }
  for (const [key, values] of Object.entries(filter.picked) as [
    FacetKey,
    readonly string[] | undefined,
  ][]) {
    if (values === undefined || values.length === 0) continue;
    const value = facetValueOf(item, key);
    if (value === null || !values.includes(value)) return false;
  }
  return true;
}

/** How many choices are set: the dock's "Filter 3". */
export function filterCount(filter: ListFilter): number {
  return (
    (filter.near === null ? 0 : 1) +
    Object.values(filter.picked).reduce((n, v) => n + (v?.length ?? 0), 0)
  );
}

export function toggleFacet(
  filter: ListFilter,
  key: FacetKey,
  value: string,
): ListFilter {
  const current = filter.picked[key] ?? [];
  const next = current.includes(value)
    ? current.filter((v) => v !== value)
    : [...current, value];
  return { ...filter, picked: { ...filter.picked, [key]: next } };
}

/** The strip's chips, in the sheet's order: Near me first, then each group. */
export function filterChips(
  filter: ListFilter,
  inUnits?: DistanceWords,
): { key: FacetKey | "near"; value: string; label: string }[] {
  const chips: { key: FacetKey | "near"; value: string; label: string }[] =
    filter.near === null
      ? []
      : [
          {
            key: "near",
            value: String(filter.near),
            label: nearLabel(filter.near, inUnits),
          },
        ];
  for (const [key, values] of Object.entries(filter.picked) as [
    FacetKey,
    readonly string[] | undefined,
  ][]) {
    for (const value of values ?? [])
      chips.push({ key, value, label: facetLabel(key, value) });
  }
  return chips;
}

/** Removes one strip chip. */
export function withoutChip(
  filter: ListFilter,
  key: FacetKey | "near",
  value: string,
): ListFilter {
  if (key === "near") return { ...filter, near: null };
  return {
    ...filter,
    picked: {
      ...filter.picked,
      [key]: (filter.picked[key] ?? []).filter((v) => v !== value),
    },
  };
}
