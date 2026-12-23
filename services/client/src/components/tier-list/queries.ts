/**
 * The tier-list queries and mutations — the successor of
 * `82450ad1:src/components/tier-list/queries.ts` and of the mutations
 * that lived in `82450ad1:src/app/actions/tierLists.ts`.
 *
 * - `tier_lists(order_by: updated_at desc)` (everything the old permissions
 *   let through) → `myTierLists`, which is `canSeeTierList` server-side, most
 *   recently changed first, paged by cursor (100 a page).
 * - `tier_lists_by_pk` → `tierList(id:)`, a result union whose
 *   `NotFoundError` covers "no such list" and "not yours to see" alike.
 * - `TierList.items` is a connection capped at 100 a page; the page walks
 *   every page (`loadAllEntries` in `adapter.ts`), because a reorder must name
 *   a band's full membership and the old page always held every entry.
 * - `GetTierListsForItem` (the viewer's own lists of one type, each with the
 *   entity's row if present) → the entity's own `tierListEntries` (G8) for
 *   "Already added (band)", plus the viewer's own lists
 *   (`MyTierListOptionsPageQuery`, `section: MINE` since X11 — G33's owner
 *   half — walked to the end by `useAllMyTierLists`) narrowed to the type
 *   client-side.
 * - `GetUserItemReviews` → `Item.myReview` on the entry (fragments.ts).
 * - Every write is a named command returning a result union.
 */

import { sectionPageSize } from "@/components/cellar-api/pagination";
import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import {
  TierListCoreFragment,
  TierListEditFragment,
  TierListEditHistoryFragment,
  TierListItemFragment,
  TierListRecordedEditFragment,
} from "./fragments";

/** The API caps `first` at 100 on every connection. */
export const TIER_LISTS_PAGE_SIZE = 100;

/** One page of a `/tier-lists` section (X11): a short Discover, else 100. */
export const tierListPageSize = (
  section: "MINE" | "FRIENDS" | "DISCOVER",
): number => sectionPageSize(section, TIER_LISTS_PAGE_SIZE);
export const TIER_LIST_ITEMS_PAGE_SIZE = 100;

/**
 * L26: the most entries the list page reads (ten pages of 100), so the
 * desktop's band index and filter counts are the list's own; past it the
 * page says so.
 */
export const LIST_ENTRY_CAP = 1000;
/** `Item/Place.tierListEntries` reaches at most 100 rows. */
export const ENTITY_ENTRIES_PAGE_SIZE = 100;

/** One tier list with a page of its entries, `band desc, position asc`. */
export const GetTierListQuery = graphql(
  `
    query GetTierList($id: ID!, $first: Int!, $after: String) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          ...TierListCore
          editHistory {
            ...TierListEditHistoryFields
          }
          items(first: $first, after: $after) {
            totalCount
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              cursor
              node {
                ...TierListItem
              }
            }
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [
    TierListCoreFragment,
    TierListEditHistoryFragment,
    TierListItemFragment,
    ActorErrorFieldsFragment,
  ],
);

/**
 * Pages 2..n of a list's entries (M14), the entries alone, so they do not
 * re-run the whole `GetTierListQuery` (core fields, edit history) for every
 * page. This one walks the cursor and has no `$offset`, so it works against an
 * API older than C4 (FR-1); {@link GetTierListItemsByOffsetQuery} reads them
 * at once by row offset.
 */
export const GetTierListItemsPageQuery = graphql(
  `
    query GetTierListItemsPage($id: ID!, $first: Int!, $after: String) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          items(first: $first, after: $after) {
            totalCount
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              cursor
              node {
                ...TierListItem
              }
            }
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [TierListItemFragment, ActorErrorFieldsFragment],
);

/** {@link GetTierListItemsPageQuery} by row `offset` (C4), for pages 2..n at once. */
export const GetTierListItemsByOffsetQuery = graphql(
  `
    query GetTierListItemsByOffset($id: ID!, $first: Int!, $offset: Int!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          items(first: $first, offset: $offset) {
            totalCount
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              cursor
              node {
                ...TierListItem
              }
            }
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [TierListItemFragment, ActorErrorFieldsFragment],
);

/** The edit form's initial values. */
export const GetTierListEditQuery = graphql(
  `
    query GetTierListEdit($id: ID!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          ...TierListEdit
        }
        ...ActorErrorFields
      }
    }
  `,
  [TierListEditFragment, ActorErrorFieldsFragment],
);

/** "Add to Tier List" modal for an item: where the item already is. */
export const GetTierListsForItemQuery = graphql(
  `
    query GetTierListsForItem(
      $itemId: ID!
      $itemType: ItemType!
      $first: Int!
    ) {
      item(id: $itemId, type: $itemType) {
        __typename
        ... on QueryItemSuccess {
          data {
            __typename
            id
            myReview {
              id
              score
            }
            tierListEntries(first: $first) {
              edges {
                node {
                  id
                  band
                  tierListId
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

/** "Add to Tier List" modal for a place. */
export const GetTierListsForPlaceQuery = graphql(
  `
    query GetTierListsForPlace($placeId: ID!, $first: Int!) {
      place(id: $placeId) {
        __typename
        ... on Place {
          id
          myInteraction {
            id
            rating
          }
          tierListEntries(first: $first) {
            edges {
              node {
                id
                band
                tierListId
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

// ---------------------------------------------------------------------------
// Mutations (the old server actions' documents)
// ---------------------------------------------------------------------------

export const AddTierListMutation = graphql(
  `
    mutation AddTierList($input: CreateTierListInput!) {
      createTierList(input: $input) {
        __typename
        ... on TierList {
          id
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/** Only the fields passed are written. */
export const EditTierListMutation = graphql(
  `
    mutation EditTierList($id: ID!, $input: UpdateTierListInput!) {
      updateTierList(tierListId: $id, input: $input) {
        __typename
        ... on TierList {
          id
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/** Cascades to the list's entries (B7). */
export const DeleteTierListMutation = graphql(
  `
    mutation DeleteTierList($id: ID!) {
      deleteTierList(tierListId: $id) {
        __typename
        ... on DeletedTierList {
          id
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/**
 * `tierListItemId` is minted client-side so a retried add is idempotent; the
 * server appends at the end of `band` (no max-position read-then-insert race),
 * or with `position` (M7, pairwise placement) inserts at that index of it.
 */
export const AddItemToTierListMutation = graphql(
  `
    mutation AddItemToTierList(
      $tierListId: ID!
      $input: AddTierListItemInput!
    ) {
      addTierListItem(tierListId: $tierListId, input: $input) {
        __typename
        ... on TierListItem {
          id
          band
          position
          entryType
          # Which edit the add recorded, so its toast's Undo names exactly it
          # (undoTierListEdit's expectedSeq) — read in the same request.
          tierList {
            id
            editHistory {
              undo {
                seq
                kind
                entryId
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
 * X16's multi-add: several entries as one edit, which one Undo takes back.
 * Each `tierListItemId` is minted client-side, so a retry is idempotent.
 */
export const AddItemsToTierListMutation = graphql(
  `
    mutation AddItemsToTierList(
      $tierListId: ID!
      $input: AddTierListItemsInput!
    ) {
      addTierListItems(tierListId: $tierListId, input: $input) {
        __typename
        ... on AddTierListItemsPayload {
          skippedCount
          added(first: 100) {
            totalCount
            edges {
              node {
                id
                band
                position
                entryType
              }
            }
          }
          # H-29: the multi-add's own edit, so its toast's Undo names exactly
          # it (undoTierListEdit's expectedSeq).
          seq
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

export const RemoveItemFromTierListMutation = graphql(
  `
    mutation RemoveItemFromTierList($tierListId: ID!, $id: ID!) {
      removeTierListItem(tierListId: $tierListId, tierListItemId: $id) {
        __typename
        ... on RemovedTierListItem {
          id
          seq
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/**
 * `orderedIds` is the band's **full** membership (B7). One call per drag: the
 * destination band, with a cross-band arrival included — the server renumbers
 * the band it left in the same transaction.
 */
export const ReorderBandMutation = graphql(
  `
    mutation ReorderBand(
      $tierListId: ID!
      $band: Int!
      $orderedIds: [ID!]!
      $movedId: ID
    ) {
      reorderTierListBand(
        tierListId: $tierListId
        band: $band
        orderedIds: $orderedIds
        movedId: $movedId
      ) {
        __typename
        ... on ReorderBandPayload {
          band
          seq
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/**
 * D4: take back the edit `expectedSeq` names — the `undo` the page showed;
 * anything newer on top is refused (TIER_LIST_HISTORY_MOVED), so a stale tab
 * cannot take back an edit it never saw. The toast and the buttons read the
 * rest.
 */
export const UndoTierListEditMutation = graphql(
  `
    mutation UndoTierListEdit($tierListId: ID!, $expectedSeq: Int!) {
      undoTierListEdit(tierListId: $tierListId, expectedSeq: $expectedSeq) {
        __typename
        ... on TierListHistoryStep {
          applied {
            ...TierListEditFields
          }
          history {
            ...TierListEditHistoryFields
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [
    TierListRecordedEditFragment,
    TierListEditHistoryFragment,
    ActorErrorFieldsFragment,
  ],
);

/**
 * The edit Redo would put back, for an Undo whose answer was lost: once it
 * has gone through, that is the very edit it took back (R-412).
 */
export const TierListRedoQuery = graphql(
  `
    query TierListRedo($id: ID!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          editHistory {
            redo {
              seq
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
 * Whether a list made a moment ago is still as it was made: Undo of the step
 * that made it takes it away only then (R-617).
 */
export const TierListAsMadeQuery = graphql(
  `
    query TierListAsMade($id: ID!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          name
          description
          privacy
          itemCount
          editHistory {
            editCount
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/**
 * L12 / MC-quota: write this list's Insights now — the panel sends it once,
 * when it sees `insightsStatus: IDLE` on a list of 3+ entries the viewer
 * owns. Idempotent server-side (a no-op from any other status), creator
 * only, and counted against `ai_model/tier_list_insights`: a refusal is a
 * `BudgetExceededError` whose `retryAt` is the reset.
 */
export const RequestTierListInsightsMutation = graphql(
  `
    mutation RequestTierListInsights($tierListId: ID!) {
      requestTierListInsights(tierListId: $tierListId) {
        __typename
        ... on TierList {
          id
          insightsStatus
          insightsFailureReason
          insightsRetryAt
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/**
 * F-182: "Rewrite" on a READY Insights card (F-86). Counts against the
 * viewer's AI allowance; a refusal is a typed error (USER_CAP), said as
 * "Limit reached".
 */
export const RewriteTierListInsightsMutation = graphql(
  `
    mutation RewriteTierListInsights($tierListId: ID!) {
      rewriteTierListInsights(tierListId: $tierListId) {
        __typename
        ... on TierList {
          id
          insightsStatus
          insightsFailureReason
          insightsRetryAt
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/** D4: put back the undone edit `expectedSeq` names — `undo`'s mirror. */
export const RedoTierListEditMutation = graphql(
  `
    mutation RedoTierListEdit($tierListId: ID!, $expectedSeq: Int!) {
      redoTierListEdit(tierListId: $tierListId, expectedSeq: $expectedSeq) {
        __typename
        ... on TierListHistoryStep {
          applied {
            ...TierListEditFields
          }
          history {
            ...TierListEditHistoryFields
          }
        }
        ...ActorErrorFields
      }
    }
  `,
  [
    TierListRecordedEditFragment,
    TierListEditHistoryFragment,
    ActorErrorFieldsFragment,
  ],
);

// ---------------------------------------------------------------------------
// In-page add (AddEntryModal) — kept from the rewrite
// ---------------------------------------------------------------------------

export const PICKER_PAGE_SIZE = 20;

/** Items of the list's type, by phrase (`ItemSearchActor`, embeds the text). */
export const TierListItemPickerQuery = graphql(
  `
    query TierListItemPicker(
      $text: String!
      $itemTypes: [ItemType!]
      $first: Int!
    ) {
      itemSearch(text: $text, itemTypes: $itemTypes, first: $first, limit: 25) {
        __typename
        ... on ItemSearchConnection {
          edges {
            cursor
            node {
              id
              type
              name
              item {
                __typename
                id
                type
                country
                brands(first: 3) {
                  edges {
                    node {
                      id
                      isPrimary
                      brand {
                        id
                        name
                      }
                    }
                  }
                }
                myReview {
                  id
                  score
                }
                images(first: 1) {
                  edges {
                    node {
                      __typename
                      id
                      file {
                        __typename
                        id
                        url
                      }
                    }
                  }
                }
                ... on Wine {
                  wineVariety: variety
                  wineVintage: vintage
                }
                ... on Beer {
                  beerStyle: style
                }
                ... on Spirit {
                  spiritKind: spiritType
                }
                ... on Sake {
                  sakeCategory: category
                  sakeRegion: region
                }
                ... on Tea {
                  teaCategory: category
                  teaRegion: region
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
 * F-221: "Pick a place instead" (location off). Places by phrase with their
 * point, so the one picked stands in for where you are: Nearest and Near me
 * measure from it.
 */
export const TierListWherePickQuery = graphql(
  `
    query TierListWherePick($query: String!, $first: Int!) {
      placeSearch(query: $query, first: $first) {
        __typename
        ... on PlaceSearchConnection {
          edges {
            cursor
            node {
              id
              name
              place {
                id
                name
                displayName
                locality
                countryCode
                location {
                  lat
                  lng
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
 * Places by phrase, with no `bounds`: a tier list is not a viewport, and
 * `placeSearch` without bounds searches globally. `filterCategories` is the
 * picker's "Cafés only" (F-180), null for every kind.
 */
export const TierListPlacePickerQuery = graphql(
  `
    query TierListPlacePicker(
      $query: String!
      $first: Int!
      $filterCategories: [String!]
    ) {
      placeSearch(
        query: $query
        first: $first
        filterCategories: $filterCategories
      ) {
        __typename
        ... on PlaceSearchConnection {
          edges {
            cursor
            node {
              id
              name
              place {
                id
                name
                displayName
                primaryCategory
                locality
                countryCode
                myInteraction {
                  id
                  rating
                }
                photos(first: 1) {
                  edges {
                    node {
                      __typename
                      id
                      file {
                        __typename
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
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

// ---------------------------------------------------------------------------
// X16 — adding without typing, templates, and what to try next
// ---------------------------------------------------------------------------

/** Add entry's sections ride one page: three sections of at most 30. */
export const SUGGESTIONS_PAGE_SIZE = 100;

/**
 * Add entry's sections — In your cellars, Tasted (not ranked), Friends
 * ranked — for the list's own type. The owner's alone: anyone else gets an
 * empty connection. The item selection is the picker's, so a suggestion row
 * and a search row describe a bottle the same way.
 */
export const TierListAddSuggestionsQuery = graphql(
  `
    query TierListAddSuggestions($id: ID!, $first: Int!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          addSuggestions(first: $first) {
            edges {
              cursor
              node {
                section
                entryType
                myScore
                cellarName
                bottleCount
                logCount
                lastTastedAt
                friendBand
                friendCount
                friend {
                  id
                  displayName
                }
                place {
                  id
                  name
                  displayName
                  primaryCategory
                  locality
                  countryCode
                  photos(first: 1) {
                    edges {
                      node {
                        __typename
                        id
                        file {
                          __typename
                          id
                          url
                        }
                      }
                    }
                  }
                }
                item {
                  __typename
                  id
                  type
                  name
                  country
                  brands(first: 3) {
                    edges {
                      node {
                        id
                        isPrimary
                        brand {
                          id
                          name
                        }
                      }
                    }
                  }
                  images(first: 1) {
                    edges {
                      node {
                        __typename
                        id
                        file {
                          __typename
                          id
                          url
                        }
                      }
                    }
                  }
                  ... on Wine {
                    wineVariety: variety
                    wineVintage: vintage
                  }
                  ... on Beer {
                    beerStyle: style
                  }
                  ... on Spirit {
                    spiritKind: spiritType
                  }
                  ... on Sake {
                    sakeCategory: category
                    sakeRegion: region
                  }
                  ... on Tea {
                    teaCategory: category
                    teaRegion: region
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

/** How many cards Try this next asks for. */
export const TRY_NEXT_PAGE_SIZE = 6;

/**
 * X16's grounded Try this next: catalog cards, each with the fact behind
 * it. The item is the shared card fragment (photo or LabelPlate, name,
 * maker) plus its Want to try state.
 */
export const TierListTryNextQuery = graphql(
  `
    query TierListTryNext($id: ID!, $first: Int!) {
      tierList(id: $id) {
        __typename
        ... on TierList {
          id
          tryNext(first: $first) {
            edges {
              cursor
              node {
                reason
                entryType
                friendBand
                friendCount
                likeName
                likeBand
                friend {
                  id
                  displayName
                }
                place {
                  id
                  name
                  displayName
                  primaryCategory
                  locality
                  countryCode
                  myInteraction {
                    id
                    wantToVisit
                  }
                }
                item {
                  __typename
                  id
                  isWantToTry
                  ...ItemCard
                }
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

/**
 * X16's templates: per list type, how many you have rated — what a list
 * started from your ratings would hold.
 */
export const TierListTemplatesQuery = graphql(`
  query TierListTemplates {
    me {
      id
      tierListTemplates(first: 10) {
        edges {
          node {
            listType
            entryType
            ratedCount
          }
        }
      }
    }
  }
`);
