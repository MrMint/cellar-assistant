/**
 * The lists index's own read (Social-Lists 01): each card's name, privacy,
 * count and date, its top four entries with a photo (the strip), and
 * `bandCounts` (F-85) for the five-band bar — every entry, however long the
 * list (F-181; it was the first 100 entries' bands, the rest drawn neutral).
 *
 * Its own document rather than `GetTierLists` (`../queries.ts`), which the
 * list page's stream owns and which carries none of the strip or the bar.
 */

import type { SectionKey } from "@/components/common/CollectionSection";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { lovedCountsOf, lovedTotal } from "@/components/favorites/loved-counts";
import { graphql, type ResultOf } from "@/lib/api/graphql";

export const ListCardFragment = graphql(`
  fragment ListCard on TierList @_unmask {
    __typename
    id
    name
    privacy
    listType
    itemCount
    contentUpdatedAt
    createdById
    createdBy {
      id
      displayName
      avatarUrl
    }
    top: items(first: 4) {
      edges {
        node {
          id
          band
          position
          entryType
          item {
            __typename
            id
            type
            name
            images(first: 1) {
              edges {
                node {
                  id
                  placeholder
                  file {
                    id
                    url
                  }
                }
              }
            }
          }
          place {
            id
            name
            photos(first: 1) {
              edges {
                node {
                  id
                  file {
                    id
                    url
                  }
                }
              }
            }
          }
        }
      }
    }
    # F-181: entries per band over the whole list (F-85), for the bar.
    bandCounts
  }
`);

export type ListCardData = ResultOf<typeof ListCardFragment>;

/**
 * A section's page of the index. `first` is a literal on purpose: the API
 * costs a `first: $first` at `MAX_PAGE_SIZE` (100), and each card nests up
 * to 112 rows (`bands`, `top` and their photos), so a variable page blew the
 * 10,000-row limit (`row-cost.test.ts`). Yours and From friends read 20 a
 * page, Discover 6 (`sectionPageSize`).
 */
export const ListsIndexQuery = graphql(
  `
    query ListsIndex($after: String, $section: CollectionSection) {
      myTierLists(first: 20, after: $after, section: $section) {
        __typename
        ... on TierListConnection {
          totalCount
          pageInfo {
            hasNextPage
            endCursor
          }
          edges {
            cursor
            node {
              ...ListCard
            }
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [ListCardFragment, ActorErrorFieldsFragment],
);

export const ListsDiscoverQuery = graphql(
  `
    query ListsDiscover($after: String, $section: CollectionSection) {
      myTierLists(first: 6, after: $after, section: $section) {
        __typename
        ... on TierListConnection {
          totalCount
          pageInfo {
            hasNextPage
            endCursor
          }
          edges {
            cursor
            node {
              ...ListCard
            }
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [ListCardFragment, ActorErrorFieldsFragment],
);

/** The index's document for one section. */
export const listsIndexQueryFor = (section: SectionKey) =>
  section === "DISCOVER" ? ListsDiscoverQuery : ListsIndexQuery;

/**
 * One list's entries, for a rank: where an entry stands after an add (the
 * toast's "#n") and on the Add to a list sheet's rows.
 */
/**
 * F-181: one list's entries per band, read after an add when the list is
 * longer than the 100 entries the picker holds, so the toast's #n is exact.
 */
export const ListBandCountsQuery = graphql(
  `
    query ListBandCounts($id: ID!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          bandCounts
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

export const ListRanksQuery = graphql(
  `
    query ListRanks($id: ID!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          itemCount
          items(first: 100) {
            edges {
              node {
                id
                band
                position
                item {
                  id
                }
                place {
                  id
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

/**
 * The list share sheet's read: who made it (only they change who can see
 * it), and its top three with the first photo, for the preview card.
 */
export const ListShareQuery = graphql(
  `
    query ListShare($id: ID!) {
      me {
        id
      }
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          name
          privacy
          listType
          itemCount
          createdById
          createdBy {
            id
            displayName
          }
          items(first: 3) {
            edges {
              node {
                id
                band
                position
                item {
                  __typename
                  id
                  name
                  images(first: 1) {
                    edges {
                      node {
                        id
                        placeholder
                        file {
                          id
                          url
                        }
                      }
                    }
                  }
                }
                place {
                  id
                  name
                  photos(first: 1) {
                    edges {
                      node {
                        id
                        file {
                          id
                          url
                        }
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

/**
 * Every list the viewer owns, a page at a time (`useAllMyTierLists`): the
 * Add to a list sheet's rows ("My beers · 100 beers") and the map's filter.
 * 50 a page, as a literal: each list nests its first 100 bands, and a
 * `$first` would be costed at 100 × 101 rows, over the API's 10,000.
 */
export const MyListOptionsPageQuery = graphql(
  `
    query MyListOptionsPage($after: String) {
      me {
        id
      }
      myTierLists(first: 50, after: $after, section: MINE) {
        __typename
        ... on TierListConnection {
          pageInfo {
            hasNextPage
            endCursor
          }
          edges {
            node {
              __typename
              id
              name
              listType
              createdById
              itemCount
              bands: items(first: 100) {
                edges {
                  node {
                    id
                    band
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

/**
 * The index's pinned rows (LST-48, H-49): how many you have rated (Top
 * rated), Favorites and Want to try. One small read beside the sections; a
 * failure leaves the rows without counts, never without the rows.
 */
export const ListsPinsQuery = graphql(
  `
    query ListsPins {
      me {
        id
        lovedCounts {
          drinks
          recipes
        }
        favoritePlaces(first: 1) {
          totalCount
        }
        wantToTry(first: 1) {
          totalCount
        }
      }
      rankings(scope: ME, first: 1) {
        __typename
        ... on RankingsConnection {
          totalCount
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/** Each pin's count, or `null` when it could not be read. */
export type ListPinCounts = {
  topRated: number | null;
  favorites: number | null;
  wantToTry: number | null;
};

export const NO_PIN_COUNTS: ListPinCounts = {
  topRated: null,
  favorites: null,
  wantToTry: null,
};

export const pinCountsFromResult = (
  data: ResultOf<typeof ListsPinsQuery> | null | undefined,
): ListPinCounts => {
  if (data === null || data === undefined) return NO_PIN_COUNTS;
  return {
    topRated:
      data.rankings.__typename === "RankingsConnection"
        ? (data.rankings.totalCount ?? null)
        : null,
    // LISTS-20: what the Favorites page counts, drinks, recipes and places.
    favorites: lovedTotal(lovedCountsOf(data.me)),
    wantToTry: data.me?.wantToTry.totalCount ?? null,
  };
};
