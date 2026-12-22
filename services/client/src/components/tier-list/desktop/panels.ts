/**
 * MC-listpanels' arithmetic (J-48 part B): what the desktop list's panels
 * show, computed from the rows the page passes in (L26: the desktop page
 * loads the whole list, so counts are client-side). No React, no route.
 */
import type { UserLocation } from "@/components/map/types";
import {
  type BandMap,
  candidateHref,
  type DistanceWords,
  distanceFrom,
  FACET_TITLES,
  type FacetKey,
  facetKeysFor,
  facetOptions,
  type ListFilter,
  matchesFilter,
  NEAR_RADII,
  type NearRadius,
  nearLabel,
  reorderCallFor,
} from "../adapter";
import type { AddEntryCandidate } from "../add-entry";
import { BAND_LABELS, BANDS } from "../constants";
import { shortDate } from "../lists/model";
import type { TierListItemDisplay } from "../types";

// -----------------------------------------------------------------------------
// Order (DSB-61, `arrange`)
// -----------------------------------------------------------------------------

/** The orders the popover offers; the same four as the phone's Arrange sheet. */
export type ListOrder = "rank" | "near" | "city" | "crowd";

export const LIST_ORDERS: readonly { value: ListOrder; label: string }[] = [
  { value: "rank", label: "By rank" },
  { value: "near", label: "Nearest" },
  { value: "city", label: "By city" },
  { value: "crowd", label: "Everyone’s rating" },
];

export const listOrderLabel = (order: ListOrder): string =>
  LIST_ORDERS.find((o) => o.value === order)?.label ?? "By rank";

// -----------------------------------------------------------------------------
// Filter (DSB-64, DSB-65: `filter`, `filter-none`)
// -----------------------------------------------------------------------------

export type FilterChipModel = {
  value: string;
  label: string;
  /** Rows with this value; undefined for Near me before your point is known. */
  count: number | undefined;
  on: boolean;
};

export type FilterGroupModel =
  | { key: "near"; title: string; chips: FilterChipModel[] }
  | { key: FacetKey; title: string; chips: FilterChipModel[] };

/**
 * The panel's groups, in the board's order: Near me (a place list, once your
 * point is known), then the list type's facets, Band last. Each chip counts
 * the whole list's rows with that value (the board's "Cocktail bar 12"), not
 * the rows the other groups leave: the count says how big the choice is.
 * Near me's radii read in the device's units through `inUnits` (F-166,
 * F-158: `formatDistanceIn` bound to `useUnits()`); without it, kilometres.
 * `radii` are the Near me chips' radii in metres: kilometres' by default;
 * the caller passes the Units setting's (`nearRadiiFor`, FR-13) once that
 * lands (final-lists-a).
 */
export function filterGroups(
  items: readonly TierListItemDisplay[],
  listType: string,
  filter: ListFilter,
  origin: UserLocation | null,
  inUnits?: DistanceWords,
  radii: readonly NearRadius[] = NEAR_RADII,
): FilterGroupModel[] {
  const groups: FilterGroupModel[] = [];
  // F-266 (FR-22): Near me is drawn on a place list before your point is
  // known, as the board has it; its chips are counted once it is.
  if (listType === "place") {
    groups.push({
      key: "near",
      title: "Near me",
      chips: radii.map((radius) => ({
        value: String(radius),
        label: nearLabel(radius, inUnits),
        count:
          origin === null
            ? undefined
            : items.filter((item) => {
                const meters = distanceFrom(item, origin);
                return meters !== null && meters <= radius;
              }).length,
        on: filter.near === radius,
      })),
    });
  }
  for (const key of facetKeysFor(listType)) {
    const picked = filter.picked[key] ?? [];
    const chips = facetOptions(items, key).map((option) => ({
      ...option,
      on: picked.includes(option.value),
    }));
    if (chips.length === 0) continue;
    groups.push({ key, title: FACET_TITLES[key], chips });
  }
  return groups;
}

/** Near me is one choice: the same radius again turns it off. */
export function toggleNear(filter: ListFilter, radius: NearRadius): ListFilter {
  return { ...filter, near: filter.near === radius ? null : radius };
}

/** The header's "12 of 113": rows the filter keeps, of the list's. */
export function filterTally(
  items: readonly TierListItemDisplay[],
  filter: ListFilter,
  origin: UserLocation | null,
): { kept: number; total: number; label: string } {
  const kept = items.filter((item) =>
    matchesFilter(item, filter, origin),
  ).length;
  return { kept, total: items.length, label: `${kept} of ${items.length}` };
}

/** A group's chips before "N more" (the board shows six place types). */
export const FILTER_GROUP_PREVIEW = 6;

// -----------------------------------------------------------------------------
// Compare (O-10, `compare`)
// -----------------------------------------------------------------------------

export type CompareFact = { label: string; a: string; b: string };

/**
 * A compare row with the entry's own facts (F-103, from #985's fields):
 * when it joined the list (`TierListItem.createdAt`, which the adapter
 * already hands every row as `addedAt`), the owner's note (`notes`) and
 * the owner's other lists holding it (`alsoOn`). Each is optional: a field
 * the page does not pass is a row the pane leaves out, not one drawn empty.
 */
export type CompareItem = TierListItemDisplay & {
  addedAt?: string | null;
  notes?: string | null;
  alsoOn?: readonly { listName: string }[] | null;
};

/** O-10: an empty compare value reads "–", as the app's tables do (F-104). */
export const NO_VALUE = "–";

const where = (item: TierListItemDisplay): string => {
  const f = item.facets;
  const parts = [f?.city ?? null, f?.state ?? f?.country ?? null].filter(
    (p): p is string => p !== null && p !== "",
  );
  return parts.length > 0 ? parts.join(", ") : NO_VALUE;
};

const score = (value: number | null): string =>
  value === null ? NO_VALUE : value.toFixed(1).replace(/\.0$/, "");

const note = (item: CompareItem): string => {
  const text = item.notes?.trim() ?? "";
  return text === "" ? NO_VALUE : text;
};

const lists = (item: CompareItem): string => {
  const names = (item.alsoOn ?? []).map((list) => list.listName);
  return names.length > 0 ? names.join(", ") : NO_VALUE;
};

/**
 * The compare pane's rows (Lists-desktop `compare`): band, kind, where, the
 * scores, then the board's Added, Your note and Also on when the rows carry
 * those fields (`CompareItem`). `now` is the caller's, for the date's year
 * (H-43).
 */
export function compareFacts(
  a: CompareItem,
  b: CompareItem,
  listType: string,
  now: Date = new Date(),
): CompareFact[] {
  const kind = (item: TierListItemDisplay) =>
    (listType === "place" ? item.facets?.kind : item.facets?.style) ?? NO_VALUE;
  const carried = (field: keyof CompareItem) => field in a || field in b;
  const added = (item: CompareItem) => shortDate(item.addedAt, now) ?? NO_VALUE;
  const own: CompareFact[] = [];
  if (carried("addedAt"))
    own.push({ label: "Added", a: added(a), b: added(b) });
  if (carried("notes"))
    own.push({ label: "Your note", a: note(a), b: note(b) });
  if (carried("alsoOn"))
    own.push({ label: "Also on", a: lists(a), b: lists(b) });
  return [
    {
      label: "Band",
      a: BAND_LABELS[a.band] ?? "Unrated",
      b: BAND_LABELS[b.band] ?? "Unrated",
    },
    { label: listType === "place" ? "Kind" : "Style", a: kind(a), b: kind(b) },
    { label: "Where", a: where(a), b: where(b) },
    { label: "Rating", a: score(a.ownerScore), b: score(b.ownerScore) },
    {
      label: "Crowd",
      a: score(a.publicRating),
      b: score(b.publicRating),
    },
    ...own,
  ];
}

export type SwapCall = { band: number; orderedIds: string[]; movedId: string };

/**
 * Swap them (Q-45): the `reorderTierListBand` calls that trade two entries'
 * places. A call moves one entry (RESILIENCE-21), so it takes two: `a` lands
 * where `b` stood, then `b` where `a` stood. Neighbours in one band trade
 * with the first alone. Null when there is
 * nothing to swap: the same entry twice, or either one not on this board.
 */
export function swapCalls(
  before: BandMap,
  aId: string,
  bId: string,
): SwapCall[] | null {
  if (aId === bId) return null;
  const bandOf = (id: string) =>
    BANDS.find((band) => (before[band] ?? []).includes(id));
  const aBand = bandOf(aId);
  const bBand = bandOf(bId);
  if (aBand === undefined || bBand === undefined) return null;

  if (aBand === bBand) {
    const ids = [...(before[aBand] ?? [])];
    const i = ids.indexOf(aId);
    const j = ids.indexOf(bId);
    const mid = ids.toSpliced(i, 1).toSpliced(j, 0, aId);
    const first = { band: aBand, orderedIds: mid, movedId: aId };
    if (Math.abs(i - j) === 1) return [first];
    ids[i] = bId;
    ids[j] = aId;
    return [first, { band: aBand, orderedIds: ids, movedId: bId }];
  }

  // Across bands: `a` into `b`'s slot (the server drops it from its own band),
  // then `b` into `a`'s old slot.
  const aIndex = (before[aBand] ?? []).indexOf(aId);
  const bIndex = (before[bBand] ?? []).indexOf(bId);
  const mid: BandMap = {};
  for (const band of BANDS) mid[band] = [...(before[band] ?? [])];
  mid[aBand] = (mid[aBand] ?? []).filter((id) => id !== aId);
  (mid[bBand] ?? []).splice(bIndex, 0, aId);
  const after: BandMap = {};
  for (const band of BANDS) after[band] = [...(mid[band] ?? [])];
  after[bBand] = (after[bBand] ?? []).filter((id) => id !== bId);
  (after[aBand] ?? []).splice(aIndex, 0, bId);

  const first = reorderCallFor(before, mid, aBand, bBand);
  const second = reorderCallFor(mid, after, bBand, aBand);
  if (first === null || second === null) return null;
  return [
    { ...first, movedId: aId },
    { ...second, movedId: bId },
  ];
}

// -----------------------------------------------------------------------------
// Add places (DSB-74, `add-place`)
// -----------------------------------------------------------------------------

export type AddPlaceSection = {
  /** "Visited, not ranked", "Near you · not on this list", "Results". */
  title: string;
  candidates: readonly AddEntryCandidate[];
};

/**
 * L30 / Q-47: what each section offers, with every entry already on the
 * list taken out (by its board href), and a place offered twice shown once,
 * in its first section. An empty section is dropped.
 */
export function addPlaceSections(
  sections: readonly AddPlaceSection[],
  onList: ReadonlySet<string>,
): AddPlaceSection[] {
  const seen = new Set<string>();
  const out: AddPlaceSection[] = [];
  for (const section of sections) {
    const candidates = section.candidates.filter((candidate) => {
      const key = candidateHref(candidate);
      if (onList.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (candidates.length > 0) out.push({ ...section, candidates });
  }
  return out;
}
