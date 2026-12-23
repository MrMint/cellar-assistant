/**
 * The restored item pages' documents — the new-schema successor of the six
 * per-type `82450ad1:src/components/{wine,beer,…}/fragments.ts` files.
 *
 * Old (`82450ad1`) selection → new field:
 *
 * - `{t}s_by_pk` core + per-type columns → `item(id:, type:)` with
 *   `...ItemCore` / `...ItemAttributes` (sake's and tea's extra columns are
 *   G12/G13).
 * - `item_images(limit: 1)` (no order, so nondeterministic) →
 *   `images(first: 1)`, the actor's own order.
 * - `item_favorites(where: user = me) { id }` → `Item.isFavorite`.
 * - `reviews { user { displayName avatarUrl } }` → `Item.reviews` with
 *   `ItemReview.user` (G4), plus `Item.myReview` (G7) so the review form knows
 *   it is editing rather than adding (one review per viewer).
 * - `cellar_items(where: empty_at null) { cellar { createdBy co_owners } }` →
 *   `Item.cellars` (G9), already reduced to non-empty bottles in cellars the
 *   viewer may see, with `Cellar.createdBy` / `coOwners` (G4).
 * - the server-side `tier_list_items` query in `ItemTierLists` →
 *   `Item.tierListEntries` (G8), reduced by `canSeeTierList`: the old query
 *   leaked private list names.
 * - `recipe_ingredients { recipe { … } }` (wine, sake, tea) →
 *   `Item.recipeIngredients` + `RecipeIngredient.recipe` (G11).
 * - `cellar_items_by_pk(id)` → `Cellar.item(id)` (G10): the URL's id is the
 *   bottle again (decision 1). Its `check_ins { user }` → `CellarItem.checkIns`
 *   (G14) with `CheckIn.user` (G4); `display_image { file_id placeholder }` →
 *   `CellarItem.displayImage` (G15).
 * - `user(id).friends { friend }` → `myFriends`.
 *
 * Every page size is a literal, not a variable: the API prices a nested page
 * as the product of the `first`s, and a variable is priced at its 100 maximum
 * (`services/api/src/limits.ts`, `MAX_QUERY_ROWS`).
 *
 * ## No silent caps
 *
 * The old pages read every one of these lists unbounded. Here each list asks
 * for the API's 100-row page, and the server component reads the rest
 * (`lib/paging/load-rest.ts`, `page-lists.ts`) through the `*PageQuery`
 * documents at the bottom of this file, before the view sees any of it:
 * brands, the viewer's cellars, co-owners and friends all page with `after`.
 * Co-owners stay at 20 per cellar inline (100 cellars × 100 would be the
 * whole 10,000-row budget) and only a cellar with more reads on.
 *
 * `cellars`, `tierListEntries`, `recipeIngredients` and a bottle's
 * `checkIns` are reverse edges, which the API serves "at most 100 reachable,
 * `totalCount` exact" (`services/api/src/schema/reverse-edges.ts`). One page
 * of 100 is everything it will return, so they select `totalCount` and the
 * views say "showing N of M" when the API held some back, rather than
 * pretending the list ended — check-ins come newest first, so it is the
 * oldest that are held back.
 */

import { DrinkLogEntryFragment } from "@/components/drink-log/queries";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import {
  ItemAttributesFragment,
  ItemBrandFragment,
  ItemCoreFragment,
} from "@/lib/api/items";

/** How many reviews a page paints before "Show more reviews". */
export const ITEM_PAGE_REVIEWS = 20;

/** One review as the old `ItemReviews` row needs it: score, text, author. */
export const ItemPageReviewFragment = graphql(`
  fragment ItemPageReview on ItemReview {
    __typename
    id
    score
    text
    createdAt
    userId
    user {
      __typename
      id
      displayName
      avatarUrl
    }
  }
`);

/** What both the item page and the bottle page show of the catalog item. */
export const ItemPageItemFragment = graphql(
  `
  fragment ItemPageItem on Item {
    __typename
    ...ItemCore
    ...ItemAttributes
    isFavorite
    isWantToTry
    unconfirmedFields
    friendsScore {
      average
      count
    }
    images(first: 1) {
      edges {
        node {
          __typename
          id
          placeholder
          file {
            __typename
            id
            url
          }
        }
      }
    }
    brands(first: 100) {
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          ...ItemBrandRow
        }
      }
    }
    myReview {
      __typename
      id
      score
      text
      # F-151: the date under Your rating.
      updatedAt
    }
    reviews(first: 20) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          ...ItemPageReview
        }
      }
    }
  }
`,
  [
    ItemCoreFragment,
    ItemAttributesFragment,
    ItemBrandFragment,
    ItemPageReviewFragment,
  ],
);

/**
 * What only the item page shows: "Located in:" and "On Lists". The bottle
 * page never had them.
 */
export const ItemPageRelationsFragment = graphql(`
  fragment ItemPageRelations on Item {
    __typename
    cellars(first: 100) {
      totalCount
      edges {
        node {
          __typename
          id
          name
          createdById
          createdBy {
            __typename
            id
            displayName
            avatarUrl
          }
          coOwners(first: 20) {
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              node {
                __typename
                id
                displayName
                avatarUrl
              }
            }
          }
        }
      }
    }
    tierListEntries(first: 100) {
      totalCount
      edges {
        node {
          __typename
          id
          band
          tierList {
            __typename
            id
            name
          }
        }
      }
    }
  }
`);

/**
 * "Used in Recipes" (G11). The old wine, sake and tea fragments selected it;
 * beer, spirit and coffee fetched it too and never rendered it, so the view
 * config decides where it shows.
 */
export const ItemPageRecipesFragment = graphql(`
  fragment ItemPageRecipes on Item {
    __typename
    recipeIngredients(first: 100) {
      totalCount
      edges {
        node {
          __typename
          id
          quantity
          unit
          isOptional
          recipe {
            __typename
            id
            name
            type
            imageUrl
            difficultyLevel
          }
        }
      }
    }
  }
`);

/**
 * X09 "Your bottles": the viewer's own bottles of the item, `status: ALL`
 * (still in the cellar, open first, then finished ones, so a finished row
 * offers Put back: H5-44), with each one's cellar named. 50 is a literal (see the
 * module doc on pricing); a person with more than fifty bottles of one item
 * sees "showing 50 of N" (`totalCount` is exact).
 */
export const ItemPageBottlesFragment = graphql(`
  fragment ItemPageBottles on Item {
    __typename
    myBottles(first: 50, status: ALL) {
      totalCount
      edges {
        node {
          __typename
          id
          cellarId
          openAt
          emptyAt
          percentageRemaining
          levelBeforeEmpty
          createdAt
          location
          acquiredOn
          packagedOn
          drinkFrom
          drinkUntil
          cellar {
            __typename
            id
            name
          }
        }
      }
    }
  }
`);

/**
 * How many of it you have, by cellar, for an item with more bottles than
 * {@link ItemPageBottlesFragment} reads (R-399): every number the block says is
 * the server's count, never the length of that page of rows.
 */
export const MyBottleCountsQuery = graphql(
  `
  query MyBottleCounts($itemId: ID!, $type: ItemType!) {
    item(type: $type, id: $itemId) {
      __typename
      ... on QueryItemSuccess {
        data {
          __typename
          id
          myBottleCounts(first: 100) {
            edges {
              node {
                cellarId
                sealed
                open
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
 * `/{type}s/[itemId]` — the item, its relations, the viewer, and the cellars
 * the viewer can drop a bottle into (the old page's `cellars` prop: own and,
 * now, co-owned). `section: MINE` asks the server for exactly those (X11), so
 * the walk no longer pages through every stranger's PUBLIC cellar to find
 * them; the adapter's own filter stays as the second check.
 */
export const ItemPageQuery = graphql(
  `
  query ItemPage($itemId: ID!, $type: ItemType!) {
    me {
      id
    }
    myCellars(first: 100, section: MINE) {
      __typename
      ... on CellarConnection {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            __typename
            id
            name
            createdById
            coOwnerIds
            itemCount
            createdAt
          }
        }
      }
      ...ActorErrorFields
    }
    item(id: $itemId, type: $type) {
      __typename
      ... on QueryItemSuccess {
        data {
          ...ItemPageItem
          ...ItemPageRelations
          ...ItemPageRecipes
          ...ItemPageBottles
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [
    ItemPageItemFragment,
    ItemPageRelationsFragment,
    ItemPageRecipesFragment,
    ItemPageBottlesFragment,
    ActorErrorFieldsFragment,
  ],
);

/** "Show more reviews" — the next page of `Item.reviews`, from the client. */
export const ItemReviewsPageQuery = graphql(
  `
  query ItemReviewsPage($itemId: ID!, $type: ItemType!, $after: String!) {
    item(id: $itemId, type: $type) {
      __typename
      ... on QueryItemSuccess {
        data {
          __typename
          id
          reviews(first: 20, after: $after) {
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              node {
                ...ItemPageReview
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ItemPageReviewFragment, ActorErrorFieldsFragment],
);

/**
 * `/cellars/[cellarId]/{type}s/[bottleId]` — one bottle (G10) and the cellar
 * it is in: enough to pick the item page to render and to select this bottle
 * on it (X09). Everything about the item is the item page's own query.
 */
export const CellarItemPageQuery = graphql(
  `
  query CellarItemPage($cellarId: ID!, $bottleId: ID!) {
    me {
      id
    }
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        name
        createdById
        coOwnerIds
        createdBy {
          id
          displayName
          avatarUrl
        }
        item(id: $bottleId) {
          __typename
          id
          cellarId
          openAt
          emptyAt
          percentageRemaining
          levelBeforeEmpty
          createdAt
          location
          acquiredOn
          packagedOn
          drinkFrom
          drinkUntil
          sealedHere
          displayImageId
          displayImage {
            __typename
            id
            placeholder
            file {
              __typename
              id
              url
            }
          }
          item {
            __typename
            id
            type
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
 * An id at a cellar-item URL that is not a bottle there: is it a catalog item
 * id with exactly one bottle in this cellar (decision 1)?
 */
export const CellarBottleForQuery = graphql(
  `
  query CellarBottleFor($cellarId: ID!, $itemId: ID!, $type: ItemType!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        bottleFor(itemId: $itemId, type: $type) {
          __typename
          id
        }
        createdById
        coOwnerIds
        firstLiveBottleFor(itemId: $itemId, type: $type) {
          __typename
          id
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * `/cellars/[cellarId]/{type}s/[bottleId]/edit` — which item that bottle
 * holds, so the edit form edits the item (the old page passed the bottle id
 * to `wines_by_pk`, which is why it never worked).
 */
export const CellarBottleItemQuery = graphql(
  `
  query CellarBottleItem($cellarId: ID!, $bottleId: ID!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        name
        item(id: $bottleId) {
          __typename
          id
          item {
            __typename
            id
            type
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
 * ITEM-5: where a bottle is now, among the viewer's own cellars, when the
 * cellar in its address no longer holds it (it was moved). Read only on that
 * path: one bottle lookup per cellar.
 */
export const MovedBottleQuery = graphql(
  `
  query MovedBottle($bottleId: ID!) {
    myCellars(first: 100, section: MINE) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            item(id: $bottleId) {
              __typename
              id
              item {
                __typename
                id
                type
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

/** The bottle's display photo (`ItemImageWithCaptureClient`). */
export const SetCellarItemDisplayImageMutation = graphql(
  `
  mutation SetCellarItemDisplayImage(
    $cellarId: ID!
    $cellarItemId: ID!
    $displayImageId: ID
  ) {
    updateCellarItem(
      cellarId: $cellarId
      cellarItemId: $cellarItemId
      input: { displayImageId: $displayImageId }
    ) {
      __typename
      ... on CellarItem {
        id
        displayImageId
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Takes a photo you added off the item: the display photo's Undo. */
export const DetachItemImageMutation = graphql(
  `
  mutation DetachItemImage($imageId: ID!, $itemId: ID!, $type: ItemType!) {
    detachItemImage(imageId: $imageId, itemId: $itemId, type: $type) {
      __typename
      ... on DetachedItemImage {
        id
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** The rest of an item's brands, after the first page of 100. */
export const ItemBrandsPageQuery = graphql(
  `
  query ItemBrandsPage($itemId: ID!, $type: ItemType!, $after: String!) {
    item(id: $itemId, type: $type) {
      __typename
      ... on QueryItemSuccess {
        data {
          __typename
          id
          brands(first: 100, after: $after) {
            pageInfo {
              hasNextPage
              endCursor
            }
            edges {
              node {
                ...ItemBrandRow
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ItemBrandFragment, ActorErrorFieldsFragment],
);

/** The rest of one cellar's co-owners, past the 20 the item page inlines. */
export const CellarCoOwnersPageQuery = graphql(
  `
  query CellarCoOwnersPage($cellarId: ID!, $after: String!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        coOwners(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          edges {
            node {
              __typename
              id
              displayName
              avatarUrl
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

/** The rest of the viewer's cellars for "Add to Cellar", past 100. */
export const AddableCellarsPageQuery = graphql(
  `
  query AddableCellarsPage($after: String!) {
    myCellars(first: 100, after: $after, section: MINE) {
      __typename
      ... on CellarConnection {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            __typename
            id
            name
            createdById
            coOwnerIds
            itemCount
            createdAt
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** The rest of the viewer's friends for the bulk check-in picker. */
export const BottleFriendsPageQuery = graphql(
  `
  query BottleFriendsPage($after: String!) {
    myFriends(first: 100, after: $after) {
      __typename
      ... on FriendConnection {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            user {
              __typename
              id
              displayName
              avatarUrl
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
 * F-145: the whole bottle, read just before Delete bottle removes it, so its
 * Undo (`restoreCellarItem`, F-79) can put back the same row — its own id,
 * `createdAt` and every field — rather than a bottle rebuilt from what the
 * page happened to hold.
 */
export const BottleForRestoreQuery = graphql(
  `
  query BottleForRestore($cellarId: ID!, $bottleId: ID!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        item(id: $bottleId) {
          __typename
          id
          cellarId
          createdAt
          acquiredOn
          displayImageId
          drinkFrom
          drinkUntil
          emptyAt
          location
          openAt
          packagedOn
          percentageRemaining
          priceAmount
          priceCurrency
          sourceMenuItemId
          sourcePlaceId
          sourceType
          item {
            __typename
            id
            type
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** F-145: Delete bottle's Undo (F-79). */
export const RestoreCellarItemMutation = graphql(
  `
  mutation RestoreCellarItem(
    $cellarId: ID!
    $cellarItemId: ID!
    $createdAt: DateTime!
    $input: AddCellarItemInput!
  ) {
    restoreCellarItem(
      cellarId: $cellarId
      cellarItemId: $cellarItemId
      createdAt: $createdAt
      input: $input
    ) {
      __typename
      ... on CellarItem {
        id
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * O-8 / F-119: what "Friends' check-ins" reads — the item's check-ins by
 * your friends (scope FRIENDS, F-86: the board's Friends region), your
 * friends, and who you are; `friendCheckIns` still keeps only your friends'
 * own, should the two reads ever disagree. At most 100 of each are read.
 */
export const ItemFriendsCheckInsQuery = graphql(
  `
  query ItemFriendsCheckIns($type: ItemType!, $itemId: ID!) {
    me {
      __typename
      id
    }
    myFriends(first: 100) {
      __typename
      ... on FriendConnection {
        edges {
          node {
            user {
              __typename
              id
            }
          }
        }
      }
      ...ActorErrorFields
    }
    item(type: $type, id: $itemId) {
      __typename
      ... on QueryItemSuccess {
        data {
          __typename
          id
          checkIns(first: 100, scope: FRIENDS) {
            edges {
              node {
                ...DrinkLogEntry
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [DrinkLogEntryFragment, ActorErrorFieldsFragment],
);
