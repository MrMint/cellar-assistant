/**
 * The onboarding wizard's own document — the successor of
 * `82450ad1:src/components/common/OnboardingWizard/actors/searchByBarcode.ts`'s
 * `SearchByBarcode` (`barcodes_by_pk { wines beers spirits coffees }`, four
 * `*ItemCardFragment`s and a `$userId` for the viewer's own review count).
 *
 * Now `barcode(code:)` → `items`, a connection over all six types, each node
 * spread with the one `ItemCard` fragment (`item/ItemCard/fragments.ts`).
 * No `userId`: `Item.myReview` is the viewer's from the session.
 *
 * Everything else the wizard sends is already in `lib/api/items.ts`
 * (`StartItemOnboardingMutation`, `ConfirmItemOnboardingMutation`,
 * `ItemSummaryQuery`, `EnsureBarcodeMutation`, `LinkBarcodeItemMutation`,
 * `AttachItemImageMutation`, `AddItemToCellarFromItemMutation`).
 */

import { ItemCardFragment } from "@/components/item/ItemCard/fragments";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { ItemOnboardingFragment } from "@/lib/api/items";

/**
 * Items sharing one scanned code. A real code names one product and a few
 * near-duplicates at most; the old query had no limit at all, and each node
 * here resolves through the item loader, so one page is capped well under the
 * API's 100.
 */
export const BARCODE_MATCHES_LIMIT = 24;

export const OnboardingBarcodeQuery = graphql(
  `
  query OnboardingBarcodeMatches($code: String!, $first: Int!) {
    barcode(code: $code) {
      __typename
      ... on Barcode {
        barcodeCode: code
        items(first: $first) {
          edges {
            node {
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

/**
 * `82450ad1:…/actors/searchByImage.ts`'s `GetImageVector` + `ImageSearchQuery`
 * (`image_search … distance <= 0.3, limit: 10`, four `*ItemCardFragment`s) as
 * one document: `itemSearch(imageFileId:)` embeds the display photo and
 * matches it server-side (G32). `itemTypes` narrows it to the type being
 * added — see `searchByImage`.
 */
export const OnboardingImageMatchQuery = graphql(
  `
  query OnboardingImageMatches(
    $imageFileId: ID!
    $itemTypes: [ItemType!]
    $first: Int!
  ) {
    itemSearch(imageFileId: $imageFileId, itemTypes: $itemTypes, first: $first) {
      __typename
      ... on ItemSearchConnection {
        edges {
          node {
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

/**
 * N19: after the label is read, the name goes to `itemSearch(text:)`,
 * narrowed to the type being added, so the wizard can lead with "Is it this
 * one? +1 bottle" instead of minting a second row for a bottle the catalogue
 * already holds. `distance` ranks the hits; the vintage is compared
 * explicitly afterwards (`catalog-match.ts`), never trusted to the embedding.
 */
export const CATALOG_MATCH_LIMIT = 5;
/** Similarity 0.75 and up — near enough to ask about, never to auto-add. */
export const CATALOG_MATCH_MAX_DISTANCE = 0.5;

export const OnboardingCatalogMatchQuery = graphql(
  `
  query OnboardingCatalogMatches(
    $text: String!
    $itemTypes: [ItemType!]
    $first: Int!
    $limit: Int!
    $maxDistance: Float!
  ) {
    itemSearch(
      text: $text
      itemTypes: $itemTypes
      first: $first
      limit: $limit
      maxDistance: $maxDistance
    ) {
      __typename
      ... on ItemSearchConnection {
        edges {
          node {
            __typename
            distance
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

/**
 * Brands the onboarding form's `BrandPicker` offers — the old
 * `SearchBrands($search: "%term%", limit: 10)` over `brands(_ilike)`. Now
 * `brandSearch(term:)`, which takes a term rather than a pattern (so
 * `escapeLike` goes) and holds at most `limit` results.
 */
export const BRAND_PICKER_LIMIT = 10;

export const BrandPickerSearchQuery = graphql(
  `
  query BrandPickerSearch($term: String!, $limit: Int!, $first: Int!) {
    brandSearch(term: $term, limit: $limit, first: $first) {
      __typename
      ... on BrandSearchConnection {
        edges {
          node {
            __typename
            id
            name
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
 * "Finish later" (MC-drafts, DECISIONS 34): keep the unfinished bottle on the
 * account, aimed at a cellar. The server refuses someone else's onboarding or
 * a cellar the viewer cannot write (`NotFoundError`).
 */
export const SaveDraftMutation = graphql(
  `
  mutation SaveOnboardingDraft($input: SaveDraftInput!) {
    saveDraft(input: $input) {
      __typename
      ... on ItemOnboarding {
        id
        status
        reopenCount
        cellarId
        confirmedFields
        vintageAnswer
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * `StartItemOnboardingMutation` (`lib/api/items.ts`) plus, for F-59, the
 * row's own cellar and what the person typed before "Finish later"
 * (`saveDraft`'s `fields`, as `draftFieldsFrom` wrote them): on a resumed
 * `/add?draft=` session the same one call reads the draft back.
 */
export const OnboardingStartMutation = graphql(
  `
  mutation OnboardingStart(
    $input: StartItemOnboardingInput!
    $onboardingId: ID
  ) {
    startItemOnboarding(input: $input, onboardingId: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        ...ItemOnboardingRow
        cellarId
        noCellar
        quantity
        draftFields
        confirmedFields
        vintageAnswer
        detectedItemType
        toFinishReason
        duplicateChecked
        refusedItemIds
        photoTakenAt
        place {
          __typename
          id
          name
          displayName
        }
        candidates(first: 4) {
          edges {
            node {
              confidence
              item {
                id
                name
                ... on Wine {
                  vintage
                }
                ... on Beer {
                  vintage
                }
                ... on Spirit {
                  vintage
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
  [ItemOnboardingFragment, ActorErrorFieldsFragment],
);

/**
 * LB36: the page goes while its label is read. The two run in turn: the start
 * is the one under way, and ends when it does.
 */
export const KeepReadMutation = graphql(
  `
  mutation KeepRead(
    $onboardingId: ID!
    $start: StartItemOnboardingInput!
    $save: SaveDraftInput!
  ) {
    startItemOnboarding(input: $start, onboardingId: $onboardingId) {
      __typename
      ...ActorErrorFields
    }
    saveDraft(input: $save) {
      __typename
      ... on ItemOnboarding {
        id
        status
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * R-457: the page goes while a look-alike's bottles go in. The same batch
 * again adds nothing twice, and a save of nothing but the id closes the draft
 * if its bottles are in, and leaves it asking if they are not.
 */
export const SettleAddMutation = graphql(
  `
  mutation SettleAdd($add: AddBottlesInput!, $save: SaveDraftInput!) {
    addBottles(input: $add) {
      __typename
      ...ActorErrorFields
    }
    saveDraft(input: $save) {
      __typename
      ... on ItemOnboarding {
        id
        status
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * R-565: {@link SettleAddMutation} for the one bottle of a sure match. The
 * same bottle id again adds nothing twice.
 */
export const SettleBottleMutation = graphql(
  `
  mutation SettleBottle(
    $cellarId: ID!
    $input: AddCellarItemInput!
    $save: SaveDraftInput!
  ) {
    addItemToCellar(cellarId: $cellarId, input: $input) {
      __typename
      ...ActorErrorFields
    }
    saveDraft(input: $save) {
      __typename
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * F-9 (FR-2, CC-4): whether the duplicate check answered for this read —
 * only then may Which one say `Sure` or `Likely` (`which-one/checked.ts`).
 */
export const DuplicateCheckedQuery = graphql(
  `
  query WhichOneChecked($onboardingId: ID!) {
    itemOnboarding(id: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        id
        duplicateChecked
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** CAPTURE-42: bottles of an item you still have, across your cellars. */
export const OwnedBottlesQuery = graphql(
  `
  query OnboardingOwnedBottles($itemId: ID!, $type: ItemType!) {
    item(id: $itemId, type: $type) {
      __typename
      ... on QueryItemSuccess {
        data {
          __typename
          id
          myBottles(first: 1) {
            totalCount
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** R-32: how the draft stands, read just before it is filed or reopened. */
export const DraftBottleFragment = graphql(`
  fragment DraftBottle on CellarItem @_unmask {
    __typename
    id
    createdAt
    item {
      __typename
      id
      type
      name
    }
  }
`);

export const DraftNowQuery = graphql(
  `
  query DraftNow($onboardingId: ID!) {
    itemOnboarding(id: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        id
        status
        reopenCount
        itemType
        displayName
        cellarId
        noCellar
        quantity
        draftFields
        confirmedFields
        vintageAnswer
        frontLabelImageId
        barcode
        barcodeType
        updatedAt
        photoTakenAt
        place {
          __typename
          id
          name
          displayName
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Q1: the batch a draft was added as, and its bottles (99 at most). */
export const DraftBatchQuery = graphql(`
  query DraftBatch($id: ID!) {
    bottleBatch(id: $id) {
      __typename
      id
      status
      bottlesDone
      bottleIds
    }
  }
`);

/**
 * WM-1: which of six bottles, by id, are in the person's cellars, and what of.
 * An id that is nowhere, or in a cellar that isn't theirs, answers nothing.
 */
export const DraftBottlesQuery = graphql(
  `
  query DraftBottles(
    $id0: ID!
    $id1: ID!
    $id2: ID!
    $id3: ID!
    $id4: ID!
    $id5: ID!
  ) {
    myCellars(first: 100, section: MINE) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            bottle0: item(id: $id0) {
              ...DraftBottle
            }
            bottle1: item(id: $id1) {
              ...DraftBottle
            }
            bottle2: item(id: $id2) {
              ...DraftBottle
            }
            bottle3: item(id: $id3) {
              ...DraftBottle
            }
            bottle4: item(id: $id4) {
              ...DraftBottle
            }
            bottle5: item(id: $id5) {
              ...DraftBottle
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [DraftBottleFragment, ActorErrorFieldsFragment],
);

/**
 * R-47: the item a finished draft made. Its own request, so an API without
 * `itemId` yet refuses this and not `DraftNow`, which every add reads.
 */
export const DraftItemQuery = graphql(
  `
  query DraftItem($onboardingId: ID!) {
    itemOnboarding(id: $onboardingId) {
      __typename
      ... on ItemOnboarding {
        id
        status
        reopenCount
        itemType
        itemId
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);
