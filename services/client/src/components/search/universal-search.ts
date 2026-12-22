/**
 * Universal search (X12, decisions D9 and D10): one results page of
 * sections — Your bottles · Items · Places · Recipes · People · Makers —
 * three rows each, then "See all".
 *
 * Documents and the pure model: which sections a search has, the rows each
 * one shows, where "See all" goes. The markup is `UniversalSearchResults.tsx`;
 * `universal-search.test.ts` holds the decisions.
 *
 * One document per section, run side by side on the server: each root field
 * answers a typed failure, but a resolver error inside one (a recipe that
 * vanished between the search and its hydration) would null the whole
 * document, and one section's trouble must never blank the other five.
 *
 * The limits are the same whether a section is previewed or opened with
 * "See all", so the search actors' keys — and their cached result sets — are
 * shared: opening a section re-reads nothing the preview did not.
 */

import type { Band } from "@/components/app/parts/Rank";
import { bandName } from "@/components/app/parts/Rank";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  cellarItemHref,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import {
  primaryBrandName,
  subtitleDescriptor,
} from "@/components/item/ItemCard/adapter";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { itemHref } from "@/components/item-api/itemTypes";
import { formatDistanceIn, type Units } from "@/components/user/distance";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import {
  type FragmentOf,
  graphql,
  type ResultOf,
  readFragment,
} from "@/lib/api/graphql";
import { formatEnum, formatPlaceCategory } from "@/utilities/formatters";
import { formatBrandType } from "../brand/brand-type-display";
import { kindCount } from "../brand/shelf";
import { searchResultFromCard } from "./adapter";

/* -------------------------------------------------------------------------- */
/* Sections                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The kinds a search finds, in RA-18 (7)'s order: Items · Places · Lists ·
 * Recipes · People · Makers · Cellars (HOM-40, WALK-25). A kind with nothing
 * to show is not drawn, and has no chip. Items is one kind: your bottles
 * first, then the catalog's drinks you do not have (ruling 1).
 */
export const SEARCH_SECTIONS = [
  "items",
  "places",
  "lists",
  "recipes",
  "people",
  "brands",
  "cellars",
] as const;
export type SearchKind = (typeof SEARCH_SECTIONS)[number];
/**
 * A scope a link may name. `bottles` is the old "Your bottles" section's
 * `?in=`, kept so a link or the desktop header's scope still opens: it reads
 * as Items (`sectionFromParam`).
 */
export type SearchSection = SearchKind | "bottles";

export const SECTION_LABELS: Readonly<Record<SearchKind, string>> = {
  items: "Items",
  places: "Places",
  lists: "Lists",
  recipes: "Recipes",
  people: "People",
  brands: "Makers",
  cellars: "Cellars",
};

/** How many rows a section shows before "See all" (D10). */
export const SECTION_PREVIEW_SIZE = 3;

/** The reads a search makes: every kind, and your bottles for Items. */
export type SearchRead = SearchKind | "bottles";

/**
 * What each read holds — also what "See all" first shows. `people` is
 * `userSearch`'s cap; lists and cellars are read whole and matched here
 * (no server search covers them); the rest are a phone's long scroll.
 */
export const SECTION_LIMITS: Readonly<Record<SearchRead, number>> = {
  bottles: 50,
  items: 20,
  places: 20,
  lists: 100,
  recipes: 20,
  people: 10,
  brands: 20,
  cellars: 100,
};

/** The most each read can hold: the API's caps, in one page of at most 100. */
const SECTION_MAX: Readonly<Record<SearchRead, number>> = {
  bottles: 100,
  items: 50,
  places: 50,
  lists: 100,
  recipes: 50,
  people: 10,
  brands: 100,
  cellars: 100,
};

/** What a read asks for once Show more was pressed `show - 1` times (HOME-20). */
export const readLimit = (read: SearchRead, show: number): number =>
  Math.min(SECTION_LIMITS[read] * show, SECTION_MAX[read]);

/** The reads one kind's rows come from: Items is your bottles too. */
const readsOf = (section: SearchKind): readonly SearchRead[] =>
  section === "items" ? ["bottles", "items"] : [section];

/**
 * `?show=<n>` beside `?in=`: how many lengths of the opened kind to show, a
 * whole number from 1 to the last one that reads more. Anything else is 1.
 */
export const showFromParam = (
  value: string | string[] | undefined,
  section: SearchKind | null,
): number => {
  const raw = Array.isArray(value) ? value[0] : value;
  if (section === null || raw === undefined || !/^\d+$/.test(raw)) return 1;
  const last = Math.max(
    ...readsOf(section).map((read) =>
      Math.ceil(SECTION_MAX[read] / SECTION_LIMITS[read]),
    ),
  );
  return Math.min(Math.max(Number(raw), 1), last);
};

/** Show more: the opened kind, one length longer. */
export const showMoreHref = (
  section: SearchKind,
  query: string,
  show: number,
): string => `${seeAllHref(section, query)}&show=${show}`;

/** `?in=<kind>`: the one kind "See all" opened, or null. */
export const sectionFromParam = (
  value: string | string[] | undefined,
): SearchKind | null => {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "bottles") return "items";
  return SEARCH_SECTIONS.find((section) => section === raw) ?? null;
};

/**
 * Where a section's "See all" goes: always in place, under the same box
 * (`?in=`), with that section's chip lit, so the search and its focus
 * survive (Recipes-Search 15). Brands too: there is no brand index (L37).
 * An opened Places section offers the map beside it (`mapSearchHref`).
 */
export const seeAllHref = (section: SearchKind, query: string): string =>
  `/search?q=${encodeURIComponent(query)}&in=${section}`;

/** A scope chip: the kind, with or without a query. */
export const scopeHref = (section: SearchKind, query: string): string =>
  query === ""
    ? `/search?in=${section}`
    : `/search?q=${encodeURIComponent(query)}&in=${section}`;

/** The opened Places section's way to the map, with the same words. */
export const mapSearchHref = (query: string): string =>
  `/map?search=${encodeURIComponent(query)}`;

/** Back from an opened section to every section. */
export const allResultsHref = (query: string): string =>
  `/search?q=${encodeURIComponent(query)}`;

/* -------------------------------------------------------------------------- */
/* Documents                                                                   */
/* -------------------------------------------------------------------------- */

export const SearchBottlesQuery = graphql(
  `
  query UniversalSearchBottles($term: String!, $limit: Int!) {
    me {
      __typename
      id
      aiCapabilities {
        semanticSearch
      }
      bottleSearch(term: $term, limit: $limit, first: $limit) {
        totalCount
        edges {
          node {
            cellarItemId
            cellarId
            cellarName
            bottleCount
            item {
              ...ItemCard
            }
          }
        }
      }
    }
  }
`,
  [ItemCardFragment],
);

export const SearchItemsSectionQuery = graphql(
  `
  query UniversalSearchItems($term: String!, $limit: Int!) {
    itemSearch(text: $term, narrow: true, limit: $limit, first: $limit) {
      __typename
      ... on ItemSearchConnection {
        totalCount
        totalIsLowerBound
        edges {
          node {
            __typename
            id
            item {
              ...ItemCard
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ItemCardFragment, ActorErrorFieldsFragment],
);

export const SearchPlacesSectionQuery = graphql(
  `
  query UniversalSearchPlaces(
    $term: String!
    $limit: Int!
    $bounds: MapBoundsInput
  ) {
    me {
      __typename
      id
    }
    placeSearch(query: $term, bounds: $bounds, limit: $limit, first: $limit) {
      __typename
      ... on PlaceSearchConnection {
        totalCount
        totalIsLowerBound
        edges {
          node {
            id
            name
            primaryCategory
            locality
            region
            rating
            location {
              lat
              lng
            }
            textRank
            trigramSimilarity
            reviewStatus
            place {
              id
              myInteraction {
                id
                isFavorite
                isVisited
                wantToVisit
              }
              tierListEntries(first: 20) {
                edges {
                  node {
                    band
                    position
                    tierList {
                      id
                      createdById
                      listType
                      itemCount
                      bandCounts
                      contentUpdatedAt
                    }
                  }
                }
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const SearchRecipesSectionQuery = graphql(
  `
  query UniversalSearchRecipes($term: String!, $limit: Int!) {
    recipeSearch(term: $term, hybrid: true, limit: $limit, first: $limit) {
      __typename
      ... on RecipeSearchConnection {
        totalCount
        totalIsLowerBound
        edges {
          node {
            recipeId
            name
            description
            type
            recipeGroupId
            distance
            recipe {
              id
              imageUrl
              recipeGroup {
                id
                name
              }
              makeability {
                status
                missing
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const SearchPeopleSectionQuery = graphql(
  `
  query UniversalSearchPeople($term: String!, $limit: Int!) {
    userSearch(
      term: $term
      includeConnected: true
      limit: $limit
      first: $limit
    ) {
      __typename
      ... on UserSearchConnection {
        totalCount
        totalIsLowerBound
        edges {
          node {
            userId
            displayName
            avatarUrl
            relation
            pendingRequestId
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const SearchBrandsSectionQuery = graphql(
  `
  query UniversalSearchBrands($term: String!, $limit: Int!) {
    brandSearch(term: $term, limit: $limit, first: $limit) {
      __typename
      ... on BrandSearchConnection {
        totalCount
        totalIsLowerBound
        edges {
          node {
            id
            brand {
              id
              name
              brandType
              firstItemType
              itemCount
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * Your lists (WALK-25, H-36): no server search covers them, so the read is
 * every list of yours and the match is made here (`listRows`).
 */
export const SearchListsSectionQuery = graphql(
  `
  query UniversalSearchLists($limit: Int!) {
    myTierLists(first: $limit, section: MINE) {
      __typename
      ... on TierListConnection {
        edges {
          node {
            id
            name
            listType
            itemCount
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Your cellars, matched here as lists are (`cellarRows`). */
export const SearchCellarsSectionQuery = graphql(
  `
  query UniversalSearchCellars($limit: Int!) {
    myCellars(first: $limit, section: MINE) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            id
            name
            itemCount
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/* -------------------------------------------------------------------------- */
/* Rows                                                                        */
/* -------------------------------------------------------------------------- */

export type PersonRelation =
  "FRIEND" | "REQUEST_RECEIVED" | "REQUEST_SENT" | "NONE";

/** What sits at the start of a row. */
export type RowThumb =
  /** A stored photo: a presigned file URL, which `next/image` may load. */
  | {
      readonly kind: "image";
      readonly url: string;
      /** Its stored placeholder, blurred while it loads. */
      readonly placeholder: string | null;
    }
  /**
   * A free-form URL (`Recipe.imageUrl`): drawn as a plain `<img>`, since
   * `next/image` would need its host allowlisted — as `RecipeGroupCard` does.
   */
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "item"; readonly itemType: string }
  | {
      readonly kind: "icon";
      readonly icon: "place" | "recipe" | "brand" | "list" | "cellar";
    }
  /** A place on one of your lists (HOM-43): its rank, in its band's colour. */
  | { readonly kind: "rank"; readonly rank: number; readonly band: Band }
  | {
      readonly kind: "avatar";
      readonly url: string | null;
      readonly name: string;
    };

/**
 * What a row opens in the desktop quick-look pane (F-42): an item's page
 * body (`ItemPane`), or a place's (`PlacePane`). Absent: no pane, Enter
 * opens the page.
 */
export type SearchLook =
  | {
      readonly kind: "item";
      readonly itemId: string;
      readonly itemType: ApiItemType;
      /** Your bottle's cellar, when the row is one of your bottles. */
      readonly cellarId?: string;
    }
  | { readonly kind: "place"; readonly placeId: string };

/**
 * One part of a row's line: words, or a distance the client writes in the
 * device's units (F-158; the server cannot read the Units setting).
 */
export type LinePart = string | { readonly metres: number };

export type SearchRow = {
  readonly key: string;
  readonly title: string;
  /** The line as words, kilometers for a distance (recents, the server). */
  readonly description?: string;
  /** The same line in parts, when it carries a distance (F-158). */
  readonly lineParts?: readonly LinePart[];
  /** Where the row goes; absent for a person you are not connected to. */
  readonly href?: string;
  readonly thumb: RowThumb;
  /** Your own rating of an item: gold stars. */
  readonly myScore?: number | null;
  /** Everyone's average, shown when you have not rated it: never gold. */
  readonly score?: number | null;
  /** A place's raw primary category, for its kind glyph (F-184). */
  readonly placeCategory?: string | null;
  /** A place's public rating, at the right with the people glyph. */
  readonly rating?: number | null;
  /** What the desktop pane shows for this row (F-42). */
  readonly look?: SearchLook;
  /**
   * A person who is not your friend: the row ends in Add friend, Cancel
   * request or Accept, by where things stand (`PersonAction`).
   */
  readonly person?: {
    readonly userId: string;
    readonly name: string;
    readonly relation: Exclude<PersonRelation, "FRIEND">;
    /** The open request between you, for Cancel or Accept (F-43, F-105). */
    readonly requestId: string | null;
  };
};

export type SectionModel = {
  readonly section: SearchKind;
  readonly label: string;
  /** Every row the search held; the preview shows the first three. */
  readonly rows: readonly SearchRow[];
  /** Matches in all, from the API's count; never a fetch limit. */
  readonly total: number;
  /**
   * The total is the section's cap, not its count (MC-search): there are
   * at least that many, so it reads "200+" (CROSS-LOT, totals).
   */
  readonly totalIsLowerBound: boolean;
  /** Words after the count: "from you" for places. */
  readonly context?: string;
};

/**
 * A read with no section count (barcode, photo): what it found, "n+" when the
 * read was cut off at its limit or says there is more — a limit is never a
 * total (CROSS-LOT; F-100).
 */
export const fetchedTotalLabel = (found: {
  readonly shown: number;
  readonly limit: number;
  readonly totalCount?: number | null;
  readonly totalIsLowerBound?: boolean;
  readonly hasNextPage?: boolean;
}): string => {
  if (found.totalCount != null && !found.totalIsLowerBound)
    return totalLabel({
      total: Math.max(found.totalCount, found.shown),
      totalIsLowerBound: false,
    });
  const cut =
    found.totalIsLowerBound === true ||
    found.hasNextPage === true ||
    found.shown >= found.limit;
  return totalLabel({
    total: Math.max(found.totalCount ?? 0, found.shown),
    totalIsLowerBound: cut,
  });
};

/** "16", or "200+" when the API says the count is only a lower bound. */
export const totalLabel = (model: {
  readonly total: number;
  readonly totalIsLowerBound: boolean;
}): string => `${model.total}${model.totalIsLowerBound ? "+" : ""}`;

/** "Wine · Cabernet Sauvignon" — the words that are there, in that order. */
const joinLine = (parts: readonly (string | null | undefined)[]) => {
  const line = parts.filter((part) => part != null && part !== "").join(" · ");
  return line === "" ? undefined : line;
};

type ItemCardNode = FragmentOf<typeof ItemCardFragment>;

/**
 * An item's line (HOM-43): its style, then its maker — "Whiskey · Chattanooga
 * Whiskey Co." — the style falling back to the kind's name.
 */
const itemLine = (node: ItemCardNode): string | undefined => {
  const item = readFragment(ItemCardFragment, node);
  const style =
    item.__typename === "Spirit"
      ? (item.spiritType ?? item.spiritStyle)
      : subtitleDescriptor(item);
  return joinLine([
    style != null && style !== ""
      ? formatEnum(style)
      : itemTypeLabel(item.type),
    primaryBrandName(item),
  ]);
};

const itemRowParts = (node: ItemCardNode) => {
  const card = searchResultFromCard(node);
  return {
    card,
    line: itemLine(node),
    title: card.vintage ? `${card.name} ${card.vintage}` : card.name,
    thumb:
      card.displayImageUrl !== undefined
        ? ({
            kind: "image",
            url: card.displayImageUrl,
            placeholder: card.placeholder ?? null,
          } as const)
        : ({ kind: "item", itemType: card.type } as const),
  };
};

/** A section's read: its rows and the API's count of what matched. */
export type SectionRows = {
  readonly rows: SearchRow[];
  readonly total: number;
  readonly totalIsLowerBound: boolean;
  readonly context?: string;
};

const NO_ROWS: SectionRows = { rows: [], total: 0, totalIsLowerBound: false };

/** The API's count, never below the rows in hand, and never a limit. */
const withTotal = (
  rows: SearchRow[],
  found: { totalCount?: number | null; totalIsLowerBound?: boolean },
): SectionRows => ({
  rows,
  total: Math.max(found.totalCount ?? 0, rows.length),
  totalIsLowerBound:
    found.totalCount == null ? false : (found.totalIsLowerBound ?? false),
});

/** The item behind a row, so Drinks can leave out what Your bottles shows. */
const itemKey = (type: string, itemId: string) => `${type}:${itemId}`;

export const bottleRows = (
  data: ResultOf<typeof SearchBottlesQuery> | undefined,
): SectionRows & { readonly itemKeys: ReadonlySet<string> } => {
  const found = data?.me?.bottleSearch;
  if (found === undefined) return { ...NO_ROWS, itemKeys: new Set() };
  const itemKeys = new Set<string>();
  const rows = found.edges.map(({ node }): SearchRow => {
    const { card, line, title, thumb } = itemRowParts(node.item);
    itemKeys.add(itemKey(card.type, card.itemId));
    return {
      key: `${node.cellarId}:${node.cellarItemId}`,
      title,
      // The cellar leads: it says you own it (HOME-29), and it is what tells
      // one wine in two cellars apart (HOME-30). One bottle needs no count.
      description: joinLine([
        node.cellarName,
        node.bottleCount > 1 ? `${node.bottleCount} bottles` : null,
        line,
      ]),
      href: cellarItemHref(node.cellarId, card.type, node.cellarItemId),
      look: {
        kind: "item",
        itemId: card.itemId,
        itemType: card.type,
        cellarId: node.cellarId,
      },
      thumb,
      myScore: card.myScore ?? null,
      score: card.score ?? null,
    };
  });
  return {
    rows,
    // Bottles are counted exactly (the cellar is the viewer's own).
    total: Math.max(found.totalCount ?? 0, rows.length),
    totalIsLowerBound: false,
    itemKeys,
  };
};

/**
 * Drinks: the catalog's matches, less the ones already in your cellars —
 * they appear once, under Your bottles (Recipes-Search ruling 1). The count
 * loses the ones left out of the rows in hand; past those it is the API's.
 */
export const itemRows = (
  data: ResultOf<typeof SearchItemsSectionQuery> | undefined,
  inCellars: ReadonlySet<string> = new Set(),
): SectionRows => {
  const hits = data?.itemSearch;
  if (hits?.__typename !== "ItemSearchConnection") return NO_ROWS;
  let left = 0;
  const rows = hits.edges.flatMap(({ node }): SearchRow[] => {
    const { card, line, title, thumb } = itemRowParts(node.item);
    if (inCellars.has(itemKey(card.type, card.itemId))) {
      left += 1;
      return [];
    }
    return [
      {
        key: `${card.type}:${card.itemId}`,
        title,
        description: line,
        href: itemHref(card.type, card.itemId),
        look: { kind: "item", itemId: card.itemId, itemType: card.type },
        thumb,
        myScore: card.myScore ?? null,
        score: card.score ?? null,
      },
    ];
  });
  const counted = withTotal(rows, hits);
  return { ...counted, total: Math.max(counted.total - left, rows.length) };
};

/**
 * A place hit that matched by **name** (full text or trigram), not only by
 * the categories the phrase implies. Without the viewer's position a
 * category-only hit is a random bar somewhere in the world; with it, the
 * search is already bounded to around them and every hit is kept.
 */
export const PLACE_NAME_MATCH = 0.3;

/** Within this many metres a place is where you are: "Here". */
export const HERE_METRES = 25;

const NNBSP = " ";

/** Great-circle metres between two points. */
export const metresBetween = (
  a: { readonly latitude: number; readonly longitude: number },
  b: { readonly lat: number; readonly lng: number },
): number => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.latitude) * rad;
  const dLng = (b.lng - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** "Here", "142 m", "1.4 km" — a narrow no-break space before the unit. */
export const distanceLabel = (metres: number, units: Units = "km"): string => {
  if (metres < HERE_METRES) return "Here";
  if (units === "mi") return formatDistanceIn(metres, units);
  if (metres < 1000) return `${Math.round(metres)}${NNBSP}m`;
  return `${(metres / 1000).toFixed(metres < 10_000 ? 1 : 0)}${NNBSP}km`;
};

/** A place's rows on the lists ranking it, as `placeRank` reads them. */
type RankEntries = {
  readonly tierListEntries: {
    readonly edges: readonly {
      readonly node: {
        readonly band: number;
        readonly position: number;
        readonly tierList: {
          readonly createdById: string;
          readonly listType: string;
          readonly itemCount: number;
          readonly bandCounts: readonly number[];
          readonly contentUpdatedAt: unknown;
        } | null;
      };
    }[];
  };
};

const isBand = (band: number): band is Band =>
  Number.isInteger(band) && band >= 1 && band <= 5;

/**
 * A place's rank on your own place list (HOM-43, O-2): the biggest list of
 * yours holding it (most entries, then the latest changed), as the map's
 * card chooses (`PlaceCardRank`). The rank is the list's order — band high
 * to low, then position — read off its band counts. Null when no list of
 * yours holds it, or it sits unrated.
 */
export const placeRank = (
  node: RankEntries,
  viewerId: string | null,
): { readonly rank: number; readonly band: Band } | null => {
  if (viewerId === null) return null;
  const own = node.tierListEntries.edges
    .map((edge) => edge.node)
    .flatMap((entry) =>
      entry.tierList != null &&
      entry.tierList.createdById === viewerId &&
      entry.tierList.listType === "place"
        ? [{ ...entry, list: entry.tierList }]
        : [],
    )
    .sort(
      (a, b) =>
        b.list.itemCount - a.list.itemCount ||
        String(b.list.contentUpdatedAt).localeCompare(
          String(a.list.contentUpdatedAt),
        ),
    );
  const chosen = own[0];
  if (chosen === undefined || !isBand(chosen.band)) return null;
  const above = chosen.list.bandCounts
    .slice(chosen.band + 1)
    .reduce((sum, count) => sum + count, 0);
  return { rank: above + chosen.position + 1, band: chosen.band };
};

/** "Whiskey Bar" → "Whiskey bar" (HOM-44): a kind reads in sentence case. */
export const sentenceCase = (words: string | null | undefined) => {
  if (words == null || words === "") return null;
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
};

type PlacesData = ResultOf<typeof SearchPlacesSectionQuery> | undefined;

const placeHits = (data: PlacesData) => {
  const hits = data?.placeSearch;
  return hits?.__typename === "PlaceSearchConnection" ? hits : null;
};

const matchedByName = (node: {
  readonly textRank: number;
  readonly trigramSimilarity: number;
}): boolean => node.textRank > 0 || node.trigramSimilarity >= PLACE_NAME_MATCH;

/**
 * HOME-2: your own places (ranked on a list of yours, saved or visited) that
 * the words name, from the search with no area, less the ones already in
 * the near results.
 */
const ownPlacesBeyond = (anywhere: PlacesData, near: ReadonlySet<string>) => {
  const viewerId = anywhere?.me?.id ?? null;
  return (placeHits(anywhere)?.edges ?? [])
    .map(({ node }) => node)
    .filter((node) => {
      if (near.has(node.id) || !matchedByName(node)) return false;
      const { myInteraction: mine, tierListEntries } = node.place;
      return (
        mine?.isFavorite === true ||
        mine?.isVisited === true ||
        mine?.wantToVisit === true ||
        tierListEntries.edges.some(
          ({ node: entry }) =>
            viewerId !== null && entry.tierList?.createdById === viewerId,
        )
      );
    });
};

/**
 * Places (HOM-43): the ones on your lists first, by their rank, each with
 * its rank tile and band word; then the rest as the search ordered them.
 * The line is the kind, where (the distance from you, when known, else the
 * town), and the band.
 */
export const placeRows = (
  data: PlacesData,
  options: {
    readonly bounded: boolean;
    /** The same words with no area, for your own places (HOME-2). */
    readonly anywhere?: PlacesData;
    readonly origin?: {
      readonly latitude: number;
      readonly longitude: number;
    } | null;
    /** This device's units for a place's distance (F-158). */
    readonly units?: Units;
  },
): SectionRows => {
  const hits = placeHits(data);
  if (hits === null) return NO_ROWS;
  const origin = options.origin ?? null;
  const viewerId = data?.me?.id ?? null;
  const near = hits.edges
    .map(({ node }) => node)
    .filter((node) => options.bounded || matchedByName(node));
  const beyond = options.bounded
    ? ownPlacesBeyond(options.anywhere, new Set(near.map(({ id }) => id)))
    : [];
  const ranked = [...beyond, ...near]
    .map((node, order) => ({
      node,
      order,
      rank: placeRank(node.place, viewerId),
    }))
    .sort(
      (a, b) =>
        (a.rank?.rank ?? Number.POSITIVE_INFINITY) -
          (b.rank?.rank ?? Number.POSITIVE_INFINITY) || a.order - b.order,
    );
  const rows = ranked.map(({ node, rank }): SearchRow => {
    const metres =
      origin !== null && node.location != null
        ? metresBetween(origin, node.location)
        : null;
    const parts: (LinePart | null | undefined)[] = [
      sentenceCase(formatPlaceCategory(node.primaryCategory)),
      metres !== null ? { metres } : (node.locality ?? node.region),
      rank === null ? null : bandName(rank.band),
      node.reviewStatus === "APPROVED" ? null : "Under review",
    ];
    const lineParts = parts.filter(
      (part): part is LinePart => part != null && part !== "",
    );
    return {
      key: node.id,
      title: node.name,
      description: joinLine(
        lineParts.map((part) =>
          typeof part === "string"
            ? part
            : distanceLabel(part.metres, options.units),
        ),
      ),
      ...(metres !== null && { lineParts }),
      href: `/places/${node.id}`,
      look: { kind: "place", placeId: node.id },
      thumb:
        rank === null
          ? { kind: "icon", icon: "place" }
          : { kind: "rank", rank: rank.rank, band: rank.band },
      rating: node.rating ?? null,
      placeCategory: node.primaryCategory ?? null,
    };
  });
  // Name-only filtering drops rows the API counted, so its count would
  // overstate: without a position the count is the rows shown.
  const counted = options.bounded
    ? withTotal(rows, {
        totalCount:
          hits.totalCount == null ? null : hits.totalCount + beyond.length,
        totalIsLowerBound: hits.totalIsLowerBound,
      })
    : { rows, total: rows.length, totalIsLowerBound: false };
  // CROSS-LOT: name the origin always.
  return origin !== null ? { ...counted, context: "from you" } : counted;
};

/** Lower case, no accents: how a typed word meets a name. */
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Names matched here, as no server search covers them (lists, cellars):
 * every word typed is in the name; a name that starts with the words comes
 * first, then the rest in the read's order.
 */
export const matchNames = <T extends { readonly name: string }>(
  nodes: readonly T[],
  term: string,
): T[] => {
  const words = fold(term)
    .split(/\s+/)
    .filter((word) => word !== "");
  if (words.length === 0) return [];
  const phrase = words.join(" ");
  return nodes
    .map((node, order) => ({ node, order, name: fold(node.name) }))
    .filter(({ name }) => words.every((word) => name.includes(word)))
    .sort(
      (a, b) =>
        Number(b.name.startsWith(phrase)) - Number(a.name.startsWith(phrase)) ||
        a.order - b.order,
    )
    .map(({ node }) => node);
};

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** Your lists whose name holds the words (WALK-25, H-36). */
export const listRows = (
  data: ResultOf<typeof SearchListsSectionQuery> | undefined,
  term: string,
): SectionRows => {
  const found = data?.myTierLists;
  if (found?.__typename !== "TierListConnection") return NO_ROWS;
  const rows = matchNames(
    found.edges.map(({ node }) => node),
    term,
  ).map((list): SearchRow => ({
    key: list.id,
    title: list.name,
    description:
      list.listType === "place"
        ? plural(list.itemCount, "place", "places")
        : plural(list.itemCount, "item", "items"),
    href: `/tier-lists/${list.id}`,
    thumb: { kind: "icon", icon: "list" },
  }));
  return { rows, total: rows.length, totalIsLowerBound: false };
};

/** Your cellars whose name holds the words (WALK-25: "Home Cellar"). */
export const cellarRows = (
  data: ResultOf<typeof SearchCellarsSectionQuery> | undefined,
  term: string,
): SectionRows => {
  const found = data?.myCellars;
  if (found?.__typename !== "CellarConnection") return NO_ROWS;
  const rows = matchNames(
    found.edges.map(({ node }) => node),
    term,
  ).map((cellar): SearchRow => ({
    key: cellar.id,
    title: cellar.name,
    // CEL-18: a cellar's count is its bottles still in it.
    description: plural(cellar.itemCount, "bottle", "bottles"),
    href: `/cellars/${cellar.id}`,
    thumb: { kind: "icon", icon: "cellar" },
  }));
  return { rows, total: rows.length, totalIsLowerBound: false };
};

const makeabilityLine = (
  makeability:
    { status: string; missing: readonly string[] } | null | undefined,
): string | null => {
  if (makeability == null) return null;
  switch (makeability.status) {
    case "MAKE_NOW":
      return "You can make this";
    case "ONE_AWAY":
      return makeability.missing[0] === undefined
        ? "One bottle away"
        : `Missing ${makeability.missing[0]}`;
    default:
      return null;
  }
};

/**
 * Recipes, one row per recipe group (its versions are one drink): the
 * group's name and page when it has one, the recipe's otherwise, and
 * "n versions" when more than one of the group matched (ruling 4). The
 * first hit of a group decides its place — name matches come first (D9).
 */
export const recipeRows = (
  data: ResultOf<typeof SearchRecipesSectionQuery> | undefined,
): SectionRows => {
  const hits = data?.recipeSearch;
  if (hits?.__typename !== "RecipeSearchConnection") return NO_ROWS;
  const versions = new Map<string, number>();
  const firsts: (typeof hits.edges)[number]["node"][] = [];
  for (const { node } of hits.edges) {
    const key =
      node.recipe.recipeGroup?.id ?? node.recipeGroupId ?? node.recipeId;
    const seen = versions.get(key);
    versions.set(key, (seen ?? 0) + 1);
    if (seen === undefined) firsts.push(node);
  }
  const rows = firsts.map((node): SearchRow => {
    const group = node.recipe.recipeGroup;
    const key = group?.id ?? node.recipeGroupId ?? node.recipeId;
    const count = versions.get(key) ?? 1;
    return {
      key,
      title: group?.name ?? node.name,
      description: joinLine([
        node.type === "food" ? "Food" : "Cocktail",
        count > 1 ? `${count} versions` : null,
        makeabilityLine(node.recipe.makeability),
      ]),
      href:
        group !== null && group !== undefined
          ? `/recipes/groups/${group.id}`
          : `/recipes/${node.recipeId}`,
      thumb:
        node.recipe.imageUrl !== null && node.recipe.imageUrl !== ""
          ? { kind: "external", url: node.recipe.imageUrl }
          : { kind: "icon", icon: "recipe" },
    };
  });
  // The API counts recipes; the rows are groups. Fewer rows than hits means
  // the count names versions, so the section counts its groups instead.
  // Groups folded from one page of a longer list are only the groups seen so
  // far: more lie past the page, so the count is a lower bound (F-104).
  const counted = withTotal(rows, hits);
  return rows.length < hits.edges.length
    ? {
        ...counted,
        total: rows.length,
        totalIsLowerBound:
          counted.totalIsLowerBound ||
          (hits.totalCount ?? 0) > hits.edges.length,
      }
    : counted;
};

const RELATION_LINES: Readonly<Record<PersonRelation, string | undefined>> = {
  FRIEND: "Friend",
  REQUEST_RECEIVED: "Wants to be friends",
  REQUEST_SENT: "Request sent",
  NONE: undefined,
};

/**
 * People: a friend opens their profile (`/users/<id>`, X18); anyone else
 * ends in their action — Add friend, Cancel request, or Accept — answered
 * in the row (`PersonAction`). The profile answers friends only.
 */
export const peopleRows = (
  data: ResultOf<typeof SearchPeopleSectionQuery> | undefined,
): SectionRows => {
  const hits = data?.userSearch;
  if (hits?.__typename !== "UserSearchConnection") return NO_ROWS;
  const rows = hits.edges.map(({ node }): SearchRow => {
    const relation: PersonRelation = node.relation ?? "NONE";
    return {
      key: node.userId,
      title: node.displayName,
      description: RELATION_LINES[relation],
      thumb: { kind: "avatar", url: node.avatarUrl, name: node.displayName },
      ...(relation === "FRIEND"
        ? { href: `/users/${encodeURIComponent(node.userId)}` }
        : {
            person: {
              userId: node.userId,
              name: node.displayName,
              relation,
              requestId: node.pendingRequestId ?? null,
            },
          }),
    };
  });
  return withTotal(rows, hits);
};

export const brandRows = (
  data: ResultOf<typeof SearchBrandsSectionQuery> | undefined,
): SectionRows => {
  const hits = data?.brandSearch;
  if (hits?.__typename !== "BrandSearchConnection") return NO_ROWS;
  const rows = hits.edges.map(({ node: { brand } }): SearchRow => ({
    key: brand.id,
    title: brand.name,
    description: joinLine([
      brand.brandType === null ? null : formatBrandType(brand.brandType),
      // In the kind's word, like /makers (W-12); a maker with none shows
      // its kind alone.
      (brand.itemCount ?? 0) <= 0
        ? null
        : kindCount(brand.itemCount ?? 0, brand.firstItemType ?? null),
    ]),
    href: `/makers/${brand.id}`,
    thumb: { kind: "icon", icon: "brand" },
  }));
  return withTotal(rows, hits);
};

/* -------------------------------------------------------------------------- */
/* The page                                                                    */
/* -------------------------------------------------------------------------- */

export type SectionData = {
  readonly bottles?: ResultOf<typeof SearchBottlesQuery>;
  readonly items?: ResultOf<typeof SearchItemsSectionQuery>;
  readonly places?: ResultOf<typeof SearchPlacesSectionQuery>;
  /** Places by the same words with no area, when `places` had one (HOME-2). */
  readonly placesAnywhere?: ResultOf<typeof SearchPlacesSectionQuery>;
  readonly lists?: ResultOf<typeof SearchListsSectionQuery>;
  readonly recipes?: ResultOf<typeof SearchRecipesSectionQuery>;
  readonly people?: ResultOf<typeof SearchPeopleSectionQuery>;
  readonly brands?: ResultOf<typeof SearchBrandsSectionQuery>;
  readonly cellars?: ResultOf<typeof SearchCellarsSectionQuery>;
};

/**
 * Items (HOM-40): your bottles first, then the catalog's drinks you do not
 * have, counted together.
 */
const itemsWithBottles = (data: SectionData): SectionRows => {
  const bottles = bottleRows(data.bottles);
  const drinks = itemRows(data.items, bottles.itemKeys);
  return {
    rows: [...bottles.rows, ...drinks.rows],
    total: bottles.total + drinks.total,
    totalIsLowerBound: bottles.totalIsLowerBound || drinks.totalIsLowerBound,
  };
};

/**
 * Every kind that has something to show, in RA-18 (7)'s order. A kind whose
 * search failed or was not asked is simply absent — the others are the
 * answer.
 */
export const buildSections = (
  data: SectionData,
  options: {
    readonly bounded: boolean;
    readonly origin?: {
      readonly latitude: number;
      readonly longitude: number;
    } | null;
    /** The words, for the kinds matched here (lists, cellars). */
    readonly term?: string;
    /** This device's units for a place's distance (F-158). */
    readonly units?: Units;
  },
): SectionModel[] => {
  const term = options.term ?? "";
  const rows: Record<SearchKind, SectionRows> = {
    items: itemsWithBottles(data),
    places: placeRows(data.places, {
      ...options,
      anywhere: data.placesAnywhere,
    }),
    lists: listRows(data.lists, term),
    recipes: recipeRows(data.recipes),
    people: peopleRows(data.people),
    brands: brandRows(data.brands),
    cellars: cellarRows(data.cellars, term),
  };
  return SEARCH_SECTIONS.flatMap((section): SectionModel[] => {
    const entry = rows[section];
    if (entry.rows.length === 0) return [];
    return [
      {
        section,
        label: SECTION_LABELS[section],
        rows: entry.rows,
        total: entry.total,
        totalIsLowerBound: entry.totalIsLowerBound,
        ...(entry.context === undefined ? {} : { context: entry.context }),
      },
    ];
  });
};

/**
 * Whether a kind's search answered at all — found something or found
 * nothing — as opposed to failing: a rejected read (`undefined`), or a root
 * field that answered one of its error types (a spent budget, a refusal)
 * instead of a connection. Items answered when either of its reads did.
 */
export const sectionAnswered = (
  section: SearchKind,
  data: SectionData,
): boolean => {
  switch (section) {
    case "items":
      return (
        data.bottles?.me?.bottleSearch !== undefined ||
        data.items?.itemSearch.__typename === "ItemSearchConnection"
      );
    case "places":
      return data.places?.placeSearch.__typename === "PlaceSearchConnection";
    case "lists":
      return data.lists?.myTierLists.__typename === "TierListConnection";
    case "recipes":
      return data.recipes?.recipeSearch.__typename === "RecipeSearchConnection";
    case "people":
      return data.people?.userSearch.__typename === "UserSearchConnection";
    case "brands":
      return data.brands?.brandSearch.__typename === "BrandSearchConnection";
    case "cellars":
      return data.cellars?.myCellars.__typename === "CellarConnection";
  }
};

/**
 * Every kind asked for failed: the page cannot say "Nothing called …" — it
 * does not know — so it says the search is not answering instead. One kind
 * answering, even with nothing, is enough to be believed.
 */
export const searchUnanswered = (
  asked: readonly SearchKind[],
  data: SectionData,
): boolean =>
  asked.length > 0 && asked.every((section) => !sectionAnswered(section, data));

/**
 * The reads every view makes: all of them, your bottles included (Items'
 * first rows, ruling 1; F-98). See all reads them too, because its chips keep
 * their counts and offer only the kinds that found something (FI1-15).
 */
export const sectionsToRead = (): SearchRead[] => [
  "bottles",
  ...SEARCH_SECTIONS,
];

/** Whether a previewed section needs "See all": it holds more than it shows. */
export const hasMore = (model: SectionModel): boolean =>
  model.total > SECTION_PREVIEW_SIZE;

/**
 * Whether one more length of `section` would read more rows: a read that
 * filled its limit, has more matches than that, and is not at its cap.
 */
export const canShowMore = (
  section: SearchKind,
  data: SectionData,
  show: number,
): boolean => {
  const found = {
    bottles: data.bottles?.me?.bottleSearch,
    items: data.items?.itemSearch,
    places: data.places?.placeSearch,
    lists: undefined,
    recipes: data.recipes?.recipeSearch,
    people: data.people?.userSearch,
    brands: data.brands?.brandSearch,
    cellars: undefined,
  } satisfies Record<SearchRead, unknown>;
  return readsOf(section).some((read) => {
    const hits = found[read];
    if (hits === undefined || !("edges" in hits)) return false;
    const limit = readLimit(read, show);
    const more =
      (hits.totalCount ?? 0) > hits.edges.length ||
      ("totalIsLowerBound" in hits && hits.totalIsLowerBound === true);
    return (
      more && hits.edges.length >= limit && readLimit(read, show + 1) > limit
    );
  });
};

/**
 * D25: whether this deployment searches by meaning. `null` when unknown
 * (the bottles read failed) — then nothing is said about it.
 */
export const semanticSearchFrom = (
  data: ResultOf<typeof SearchBottlesQuery> | undefined,
): boolean | null => data?.me?.aiCapabilities.semanticSearch ?? null;

/** The search box's area around a known position: about 30 km each way. */
export const PLACE_SEARCH_RADIUS_DEGREES = 0.3;

export const boundsAround = (location: {
  readonly latitude: number;
  readonly longitude: number;
}) => {
  const lat = PLACE_SEARCH_RADIUS_DEGREES;
  // A degree of longitude shrinks with latitude; keep the box square-ish,
  // and sane near the poles.
  const lng =
    PLACE_SEARCH_RADIUS_DEGREES /
    Math.max(0.2, Math.cos((location.latitude * Math.PI) / 180));
  return {
    west: Math.max(-180, location.longitude - lng),
    east: Math.min(180, location.longitude + lng),
    south: Math.max(-90, location.latitude - lat),
    north: Math.min(90, location.latitude + lat),
  };
};
