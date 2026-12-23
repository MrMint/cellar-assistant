/**
 * Every GraphQL document the restored map, place, create-place, scan and
 * discovery components use — the successor of
 * `82450ad1:src/components/map/queries.ts`, of the queries in
 * `82450ad1:src/app/(authenticated)/map/{actions,place-actions}.ts`,
 * `82450ad1:src/app/actions/menuScanning.ts`, `places/queries.ts` and
 * `shared/fragments/place-fragments.ts`.
 *
 * Substitutions (old → new):
 *
 * - `searchPlacesAdaptiveCluster(args)` → `mapBrowse(bounds, …)`, a
 *   `MapPlace | MapCluster` union. No `filterUserId`: the visit filter is the
 *   viewer's own, server-side. `limit: 500` is how many features the actor
 *   holds; `first` (≤ 100) pages that set, so the map walks the pages
 *   (`searchMapPlaces` in `actions.ts`) — the rewrite read only the first 100.
 * - `getCachedSearchVector` + `searchCategoryVectors` + `searchPlacesHybrid`
 *   (three admin round trips from Next) → `placeSearch`, which embeds and
 *   ranks server-side and answers with a typed error when no provider is up.
 * - `getCachedGeocode` → `geocode(query:)`; `getCachedReverseGeocode` →
 *   `reverseGeocode(location:)`.
 * - `places_by_pk` + `user_place_interactions` + `place_menus(is_current)` →
 *   `place(id:)` with `myInteraction` (G16) and `menuItems` (every line the
 *   place's scans wrote — what the old single "current" menu accumulated).
 * - `place_menu_items.{wine,beer,spirit,coffee}` → `matchedItem.item` (G18).
 * - `place_google_enrichments` / `place_google_photos.storage_file_id` →
 *   `Place.enrichment` / `Place.photos { file { url } }` (presigned).
 * - `insert_user_place_interactions_one(on_conflict)` with a client-computed
 *   `visit_count` → `recordPlaceInteraction` (patch; the count is the server's).
 * - `google_nearby_search` / `google_autocomplete` → `googlePlaceSuggestions`
 *   (`mode: NEARBY | AUTOCOMPLETE`).
 * - `findDuplicatePlaces` → `duplicatePlaces` (radius ≤ 5000, limit ≤ 5).
 * - rate limit + duplicate re-check + AI review + `insert_places_one` →
 *   `createPlace`, which does all three server-side.
 * - `menu_scans` / `place_menu_items(where menu_scan_id)` → `myMenuScans`,
 *   `menuScan(id:)` with `menuItems` (G19) and `suggestions`.
 * - `item_match_suggestions` (other users' scans — a disclosure leak) →
 *   `myDiscoveries` (owner-only) with `place` and `placeMenuItem` (G20).
 */

import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/** The API caps `first` at 100 on every connection. */
export const MAP_PAGE_SIZE = 100;
/** `mapBrowse`'s own ceiling on features held for one browse; the old `limit: 500`. */
export const MAP_FEATURE_LIMIT = 500;
/** The old semantic search capped results at 50. */
export const SEMANTIC_RESULT_LIMIT = 50;
export const MENU_ITEMS_PAGE_SIZE = 100;
export const PLACE_PHOTOS_PAGE_SIZE = 6;
export const PLACE_TIER_LIST_ENTRIES_PAGE_SIZE = 20;
export const SCANS_PAGE_SIZE = 50;
export const SUGGESTIONS_PAGE_SIZE = 50;
export const SAVED_PLACES_PAGE_SIZE = 100;

// ---------------------------------------------------------------------------
// Map
// ---------------------------------------------------------------------------

/** Every feature in a viewport — the old `SearchPlacesClustered`. */
export const MapBrowseQuery = graphql(
  `
  query MapBrowse(
    $bounds: MapBoundsInput!
    $categories: [String!]
    $minRating: Float
    $tierListIds: [ID!]
    $visitStatus: VisitStatusFilter
    $limit: Int
    $first: Int
    $after: String
  ) {
    mapBrowse(
      bounds: $bounds
      categories: $categories
      minRating: $minRating
      tierListIds: $tierListIds
      visitStatus: $visitStatus
      limit: $limit
      first: $first
      after: $after
    ) {
      __typename
      ... on MapEntryConnection {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          cursor
          node {
            __typename
            ... on MapPlace {
              id
              name
              categories
              primaryCategory
              rating
              confidence
              isVerified
              reviewStatus
              closedPermanently
              # F-196: the owner's pins (photo, band, rating). The photo is
              # one actor call per marker that has one mirrored.
              ratingCount
              myBand
              photo {
                url
              }
              location {
                lng
                lat
              }
            }
            ... on MapCluster {
              clusterId
              count
              center {
                lng
                lat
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

/** One "In view" page: `mapInView`'s cap per call. */
export const MAP_IN_VIEW_PAGE_SIZE = 100;

/**
 * How many "In view" pages the panel reads (F-271): the list holds every
 * place the head counts up to MAP_FEATURE_LIMIT (500); past that, the rest
 * are counted as clustered, as the pins hold them.
 */
export const MAP_IN_VIEW_MAX_PAGES = MAP_FEATURE_LIMIT / MAP_IN_VIEW_PAGE_SIZE;

/**
 * The map's "In view" rows and count (DSB-3, DSB-20; H5C-mapbe-1), from the
 * same predicate the `/tiles/places` tiles are drawn from, so `totalCount`
 * equals what the pins and clusters hold; `kinds` are the chips, as the tiles'
 * `kinds=` (F-30). Best first; the panel sorts.
 */
export const MapInViewQuery = graphql(
  `
  query MapInView(
    $bounds: MapBoundsInput!
    $categories: [String!]
    $kinds: [String!]
    $minRating: Float
    $tierListIds: [ID!]
    $visitStatus: VisitStatusFilter
    $first: Int
    $after: String
  ) {
    mapInView(
      bounds: $bounds
      categories: $categories
      kinds: $kinds
      minRating: $minRating
      tierListIds: $tierListIds
      visitStatus: $visitStatus
      first: $first
      after: $after
    ) {
      __typename
      ... on MapInViewConnection {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            __typename
            id
            name
            categories
            primaryCategory
            rating
            confidence
            isVerified
            reviewStatus
            closedPermanently
            ratingCount
            myBand
            photo {
              url
            }
            location {
              lng
              lat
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

/** Meaning search — the old `searchPlacesHybrid`. `bounds` omitted = global. */
export const PlaceSearchQuery = graphql(
  `
  query MapPlaceSearch(
    $query: String!
    $bounds: MapBoundsInput
    $filterCategories: [String!]
    $minRating: Float
    $visitStatus: VisitStatusFilter
    $tierListIds: [ID!]
    $first: Int!
  ) {
    placeSearch(
      query: $query
      bounds: $bounds
      filterCategories: $filterCategories
      minRating: $minRating
      visitStatus: $visitStatus
      tierListIds: $tierListIds
      first: $first
    ) {
      __typename
      ... on PlaceSearchConnection {
        totalCount
        edges {
          node {
            id
            name
            primaryCategory
            categories
            rating
            priceLevel
            streetAddress
            locality
            region
            isVerified
            combinedScore
            reviewStatus
            closedPermanently
            location {
              lng
              lat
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

/** An address typed into the search bar — the old `getCachedGeocode`. */
export const GeocodeQuery = graphql(`
  query MapGeocode($query: String!) {
    geocode(query: $query) {
      latitude
      longitude
      displayName
    }
  }
`);

/** One place as a map marker, for a `?placeId=` deep link. */
export const PlaceByIdQuery = graphql(
  `
  query MapPlaceById($id: ID!) {
    place(id: $id) {
      __typename
      ... on Place {
        id
        name
        primaryCategory
        categories
        location {
          lng
          lat
        }
        rating
        priceLevel
        streetAddress
        locality
        region
        postcode
        countryCode
        phone
        website
        email
        hours
        confidence
        isVerified
        reviewStatus
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

// ---------------------------------------------------------------------------
// One place (drawer and /places/[placeId])
// ---------------------------------------------------------------------------

/** One menu line, matched or not — the old `PlaceMenuItem` fragment. */
export const MenuLineFragment = graphql(`
  fragment MapMenuLine on PlaceMenuItem @_unmask {
    __typename
    id
    name
    description
    price
    menuCategory
    detectedItemType
    confidenceScore
    isAvailable
    createdAt
    extractedAttributes
    canCorrectMatch
    matchedItem {
      id
      type
      item {
        __typename
        id
        name
        isWantToTry
      }
    }
    forYou {
      yourScore
      friendsWhoLovedNames
      friendsWhoLovedCount
      cellar {
        __typename
        id
        name
      }
      likeYouRated {
        score
        item {
          __typename
          id
          name
        }
      }
    }
  }
`);

/** The viewer's own row for a place. */
export const PlaceInteractionFragment = graphql(`
  fragment MapPlaceInteraction on PlaceInteraction @_unmask {
    __typename
    id
    placeId
    isFavorite
    isVisited
    wantToVisit
    rating
    notes
    tags
    visitCount
    lastVisitedAt
    createdAt
    updatedAt
  }
`);

/**
 * Whether the viewer may see a place at all, and its hero — the place page
 * asks this on the server, so a missing or hidden place is a 404 (D24) rather
 * than a 200 with the client's own message, and the name and category are on
 * screen before the client's full read lands (X24: the hero stays outside the
 * wait, design §4.4).
 */
export const PlaceHeroQuery = graphql(
  `
  query PlaceHero($id: ID!) {
    place(id: $id) {
      __typename
      ... on Place {
        id
        name
        primaryCategory
        categories
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * MC-placecard: the map's quick card in one call — the place's own facts and
 * the viewer's band, rank (O-2: the list they came from, else their biggest
 * place list holding it) and favourite. `PlaceCard` is keyed by the place id,
 * so its rank is the last `fromListId` asked: read it `cache-and-network`.
 */
export const PlaceCardQuery = graphql(
  `
  query PlaceCard($id: ID!, $fromListId: ID) {
    placeCard(id: $id, fromListId: $fromListId) {
      __typename
      ... on PlaceCard {
        id
        name
        primaryCategory
        categories
        photoUrl
        address
        rating
        ratingCount
        isFavorite
        isVisited
        wantToTry
        myBand
        yourRank {
          rank
          of
          listId
          listName
        }
        onListsCount
        location {
          lat
          lng
        }
      }
      ...ActorErrorFields
    }
    # MAP-3: whether it closed for good, which the card has no field for.
    place(id: $id) {
      __typename
      ... on Place {
        id
        enrichment {
          googleBusinessStatus
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** `GET_PLACE_DETAILS` + `GET_PLACE_ENRICHMENT`, in one read. */
/** What a plan needs of a pick the map came back with (LB48). */
export const PickedPlaceQuery = graphql(
  `
  query MapPickedPlace($id: ID!) {
    place(id: $id) {
      __typename
      ... on Place {
        id
        name
        primaryCategory
        categories
        location {
          lng
          lat
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const PlaceDetailsQuery = graphql(
  `
  query MapPlaceDetails(
    $id: ID!
    $menuItems: Int!
    $photos: Int!
    $tierListEntries: Int!
  ) {
    place(id: $id) {
      __typename
      ... on Place {
        id
        overtureId
        name
        displayName
        description
        primaryCategory
        categories
        confidence
        location {
          lng
          lat
        }
        streetAddress
        locality
        region
        postcode
        countryCode
        phone
        website
        email
        isVerified
        isActive
        hours
        priceLevel
        rating
        reviewCount
        accessCount
        lastAccessedAt
        lastSyncAt
        createdAt
        updatedAt
        reviewStatus
        rejectionReason
        suggestedCategories
        suggestedDescription
        myInteraction {
          ...MapPlaceInteraction
        }
        enrichment {
          googlePlaceId
          googleName
          googleFormattedAddress
          googleRating
          googleUserRatingsTotal
          googlePriceLevel
          googleWebsite
          googlePhone
          googleOpeningHours
          googleTypes
          googleBusinessStatus
          googleEditorialSummary
          attributions
          detailsFetchedAt
          photosFetchedAt
        }
        userPhotos(first: $photos) {
          edges {
            node {
              id
              fileId
              mine
              url
            }
          }
        }
        photos(first: $photos) {
          edges {
            node {
              id
              displayOrder
              attributions
              file {
                __typename
                id
                url
              }
            }
          }
        }
        menuItems(first: $menuItems) {
          totalCount
          pageInfo {
            hasNextPage
            endCursor
          }
          edges {
            node {
              ...MapMenuLine
            }
          }
        }
        tierListEntries(first: $tierListEntries) {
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
      ...ActorErrorFields
    }
  }
`,
  [MenuLineFragment, PlaceInteractionFragment, ActorErrorFieldsFragment],
);

/**
 * The menu past its first page — "Load more" under the place's menu. The old
 * `place_menu_items` read was unbounded; `Place.menuItems` pages at 100, so
 * the first page rides on {@link PlaceDetailsQuery} and the rest come here.
 */
export const PlaceMenuItemsPageQuery = graphql(
  `
  query MapPlaceMenuItemsPage($id: ID!, $first: Int!, $after: String) {
    place(id: $id) {
      __typename
      ... on Place {
        id
        menuItems(first: $first, after: $after) {
          totalCount
          pageInfo {
            hasNextPage
            endCursor
          }
          edges {
            node {
              ...MapMenuLine
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [MenuLineFragment, ActorErrorFieldsFragment],
);

/**
 * Save / visit — the old `TOGGLE_FAVORITE_PLACE` and `MARK_PLACE_VISITED`.
 * Omitted fields keep their stored value; `visitCount` and `lastVisitedAt`
 * are computed by `UserActor` from the not-visited → visited transition.
 */
export const RecordPlaceInteractionMutation = graphql(
  `
  mutation MapRecordPlaceInteraction($input: RecordPlaceInteractionInput!) {
    recordPlaceInteraction(input: $input) {
      __typename
      ... on PlaceInteraction {
        ...MapPlaceInteraction
      }
      ...ActorErrorFields
    }
  }
`,
  [PlaceInteractionFragment, ActorErrorFieldsFragment],
);

/** Telemetry for `PlaceRefreshJobActor`'s staleness ordering (kept from D5). */
export const RecordPlaceAccessMutation = graphql(
  `
  mutation MapRecordPlaceAccess($placeId: ID!) {
    recordPlaceAccess(placeId: $placeId) {
      __typename
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * The old `enrich_place_from_google`. `QUEUED` (an outbox row) or `FRESH`
 * (details under 30 days old, nothing queued); `BUDGET_DENIED` when no
 * Google budget is configured. `input.googlePlaceId` binds a just-created
 * place to the suggestion its form was pre-filled from (G21's sequence).
 */
export const EnrichPlaceMutation = graphql(
  `
  mutation MapEnrichPlace($placeId: ID!, $input: EnrichPlaceInput) {
    enrichPlaceFromGoogle(placeId: $placeId, input: $input) {
      __typename
      ... on EnrichPlacePayload {
        placeId
        status
        enrichment {
          detailsFetchedAt
        }
        collision {
          googlePlaceId
          boundToPlaceId
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

// ---------------------------------------------------------------------------
// Create place
// ---------------------------------------------------------------------------

export const ReverseGeocodeQuery = graphql(`
  query MapReverseGeocode($location: LngLatInput!) {
    reverseGeocode(location: $location) {
      streetAddress
      locality
      region
      postcode
      countryCode
    }
  }
`);

/** `google_nearby_search` and `google_autocomplete`, one field. */
export const GooglePlaceSuggestionsQuery = graphql(`
  query MapGooglePlaceSuggestions(
    $input: String
    $location: LngLatInput!
    $mode: GooglePlacesSearchMode!
  ) {
    googlePlaceSuggestions(input: $input, location: $location, mode: $mode) {
      charged
      reason
      suggestions(first: 8) {
        edges {
          node {
            googlePlaceId
            name
            secondaryText
            types
            location {
              lng
              lat
            }
          }
        }
      }
    }
  }
`);

/**
 * G21 — the old form's pre-create `enrich_place_from_google({ googlePlaceId })`:
 * what a picked suggestion pre-fills (name, phone, website, summary, types).
 * Budget-charged; `details: null` is a denial or an unknown id.
 */
export const GooglePlaceDetailsQuery = graphql(`
  query MapGooglePlaceDetails($googlePlaceId: String!) {
    googlePlaceDetails(googlePlaceId: $googlePlaceId) {
      charged
      reason
      details {
        googlePlaceId
        name
        phone
        website
        editorialSummary
        types
      }
    }
  }
`);

/** `findDuplicatePlaces` — name and proximity, no AI. */
export const DuplicatePlacesQuery = graphql(
  `
  query MapDuplicatePlaces(
    $name: String!
    $location: LngLatInput!
    $radiusMeters: Float
    $minSimilarity: Float
    $limit: Int
  ) {
    duplicatePlaces(
      name: $name
      location: $location
      radiusMeters: $radiusMeters
      minSimilarity: $minSimilarity
      limit: $limit
      first: 5
    ) {
      __typename
      ... on DuplicatePlaceConnection {
        edges {
          node {
            placeId
            name
            distanceMeters
            similarity
            place {
              id
              primaryCategory
              streetAddress
              locality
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

/** `createUserPlaceAction`'s whole pipeline, server-side. */
export const CreatePlaceMutation = graphql(
  `
  mutation MapCreatePlace($input: CreatePlaceInput!) {
    createPlace(input: $input) {
      __typename
      ... on CreatePlacePayload {
        place {
          id
          reviewStatus
        }
        nearbyDuplicates(first: 5) {
          edges {
            node {
              placeId
              name
              distanceMeters
              similarity
              place {
                id
                primaryCategory
                streetAddress
                locality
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
// A place under review (X27 / D28) — the creator's controls
// ---------------------------------------------------------------------------

/** The review fields a creator's controls re-read after every change. */
export const PlaceReviewFieldsFragment = graphql(`
  fragment PlaceReviewFields on Place @_unmask {
    id
    name
    description
    categories
    primaryCategory
    reviewStatus
    rejectionReason
    suggestedCategories
    suggestedDescription
  }
`);

/** The place as the edit form needs it — every field the creator chose. */
export const PlaceForEditQuery = graphql(
  `
  query PlaceForEdit($id: ID!) {
    place(id: $id) {
      __typename
      ... on Place {
        id
        name
        categories
        location {
          lng
          lat
        }
        streetAddress
        locality
        region
        postcode
        countryCode
        phone
        website
        description
        reviewStatus
        rejectionReason
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Edit a pending or rejected place and send it for review again. */
export const ResubmitPlaceMutation = graphql(
  `
  mutation ResubmitPlace($placeId: ID!, $input: ResubmitPlaceInput!) {
    resubmitPlace(placeId: $placeId, input: $input) {
      __typename
      ... on Place {
        ...PlaceReviewFields
      }
      ...ActorErrorFields
    }
  }
`,
  [PlaceReviewFieldsFragment, ActorErrorFieldsFragment],
);

/** Delete a pending or rejected place. */
export const DeletePlaceMutation = graphql(
  `
  mutation DeletePlace($placeId: ID!) {
    deletePlace(placeId: $placeId) {
      __typename
      ... on DeletedPlace {
        placeId
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Take one of the review's suggestions ("also tagged as …"). */
export const AcceptPlaceSuggestionMutation = graphql(
  `
  mutation AcceptPlaceSuggestion(
    $placeId: ID!
    $input: AcceptPlaceSuggestionInput!
  ) {
    acceptPlaceSuggestion(placeId: $placeId, input: $input) {
      __typename
      ... on Place {
        ...PlaceReviewFields
      }
      ...ActorErrorFields
    }
  }
`,
  [PlaceReviewFieldsFragment, ActorErrorFieldsFragment],
);

/** Dismiss the rest of the review's suggestions. */
export const DismissPlaceSuggestionsMutation = graphql(
  `
  mutation DismissPlaceSuggestions($placeId: ID!) {
    dismissPlaceSuggestions(placeId: $placeId) {
      __typename
      ... on Place {
        ...PlaceReviewFields
      }
      ...ActorErrorFields
    }
  }
`,
  [PlaceReviewFieldsFragment, ActorErrorFieldsFragment],
);

// ---------------------------------------------------------------------------
// Menu scans
// ---------------------------------------------------------------------------

/** `uploadAndProcessMenuScan`'s insert; the scan is processed via the outbox. */
export const CreateMenuScanMutation = graphql(
  `
  mutation MapCreateMenuScan($input: CreateMenuScanInput!, $menuScanId: ID) {
    createMenuScan(input: $input, menuScanId: $menuScanId) {
      __typename
      ... on MenuScan {
        id
        processingStatus
        matchStatus
        processingError
        itemsDetected
        itemsMatched
        confidenceScore
        placeId
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Stop (H5-86): the owner gives up on a scan still reading. */
export const StopMenuScanMutation = graphql(
  `
  mutation MapStopMenuScan($menuScanId: ID!) {
    stopMenuScan(menuScanId: $menuScanId) {
      __typename
      ... on MenuScan {
        id
        processingStatus
        processingError
        stopped
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Delete scan (F-47): the scan, its lines and its photo. */
export const DeleteMenuScanMutation = graphql(
  `
  mutation MapDeleteMenuScan($menuScanId: ID!) {
    deleteMenuScan(menuScanId: $menuScanId) {
      __typename
      ... on DeleteMenuScanPayload {
        menuScanId
        deleted
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** F-75 (H5-86): attach the viewer's own verified upload to a place. */
export const AddPlacePhotoMutation = graphql(
  `
  mutation MapAddPlacePhoto($placeId: ID!, $fileId: ID!) {
    addPlacePhoto(placeId: $placeId, fileId: $fileId) {
      __typename
      ... on PlaceUserPhoto {
        id
        fileId
        mine
        url
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** F-75: remove a photo the viewer added. */
export const RemovePlacePhotoMutation = graphql(
  `
  mutation MapRemovePlacePhoto($placeId: ID!, $photoId: ID!) {
    removePlacePhoto(placeId: $placeId, photoId: $photoId) {
      __typename
      ... on RemovedPlaceUserPhoto {
        removed
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** `getMenuScanStatus`. */
export const MenuScanStatusQuery = graphql(
  `
  query MapMenuScanStatus($id: ID!) {
    menuScan(id: $id) {
      __typename
      ... on MenuScan {
        id
        processingStatus
        matchStatus
        processingError
        itemsDetected
        itemsMatched
        confidenceScore
        placeId
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** `getUserScanHistory` — the viewer's own scans, newest first. */
export const ScanHistoryQuery = graphql(
  `
  query MapScanHistory($first: Int!, $after: String) {
    myMenuScans(first: $first, after: $after) {
      __typename
      ... on MenuScanConnection {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          cursor
          node {
            id
            processingStatus
            processingError
            stopped
            itemsDetected
            confidenceScore
            scannedAt
            processedAt
            place {
              id
              name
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

/** One AI-proposed match, as the scan page and `/discoveries` show it. */
export const SuggestionFragment = graphql(`
  fragment MapSuggestion on MatchSuggestion @_unmask {
    __typename
    id
    menuScanId
    placeMenuItemId
    menuItemName
    confidenceScore
    matchReasoning
    targetKind
    accepted
    rejected
    createdAt
    suggestedItem {
      __typename
      id
      type
      name
    }
    suggestedRecipe {
      __typename
      id
      name
    }
  }
`);

/** `getScanResults` — every extracted line (G19) plus the suggestions. */
export const ScanResultsQuery = graphql(
  `
  query MapScanResults($id: ID!, $menuItems: Int!, $suggestions: Int!) {
    menuScan(id: $id) {
      __typename
      ... on MenuScan {
        id
        processingStatus
        matchStatus
        processingError
        itemsDetected
        confidenceScore
        placeId
        scannedAt
        place {
          id
          name
        }
        matchCounts {
          lines
          matched
          toConfirm
        }
        menuItems(first: $menuItems) {
          totalCount
          edges {
            node {
              ...MapMenuLine
            }
          }
        }
        suggestions(first: $suggestions) {
          totalCount
          edges {
            node {
              ...MapSuggestion
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [MenuLineFragment, SuggestionFragment, ActorErrorFieldsFragment],
);

/** Accept or reject one suggestion (the nonexistent `processMatchSuggestion`). */
export const ActOnSuggestionMutation = graphql(
  `
  mutation MapActOnSuggestion(
    $menuScanId: ID!
    $input: MatchSuggestionActionInput!
  ) {
    actOnMenuScanSuggestion(menuScanId: $menuScanId, input: $input) {
      __typename
      ... on MatchSuggestionActionPayload {
        propagated
        suggestion {
          ...MapSuggestion
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [SuggestionFragment, ActorErrorFieldsFragment],
);

// ---------------------------------------------------------------------------
// Discoveries
// ---------------------------------------------------------------------------

/**
 * The dashboard's Pending Matches tab: suggestions from the viewer's own
 * scans (G20 for the place and the line). Saved Places pages on its own
 * ({@link SavedPlacesQuery}).
 */
export const DiscoveryDataQuery = graphql(
  `
  query MapDiscoveryData($suggestions: Int!) {
    myDiscoveries(first: $suggestions) {
      __typename
      ... on MatchSuggestionConnection {
        edges {
          node {
            ...MapSuggestion
            placeMenuItem {
              id
              name
              description
              detectedItemType
            }
            place {
              id
              name
              primaryCategory
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [SuggestionFragment, ActorErrorFieldsFragment],
);

/**
 * The dashboard's Saved Places tab, one page at a time ("Load more" past
 * 100): `PlaceInteraction.place` (G16), the line count from
 * `menuItems.totalCount`.
 */
export const SavedPlacesQuery = graphql(
  `
  query MapSavedPlaces($first: Int!, $after: String) {
    myPlaceInteractions(first: $first, after: $after) {
      __typename
      ... on PlaceInteractionConnection {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            ...MapPlaceInteraction
            place {
              id
              name
              primaryCategory
              categories
              streetAddress
              locality
              rating
              menuItems(first: 1) {
                totalCount
              }
            }
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [PlaceInteractionFragment, ActorErrorFieldsFragment],
);

/**
 * H5-156 / F-144: the places on the chosen lists, wherever they are, each
 * with its town, for the town chips and the map's first view.
 */
export const MapTownPointsQuery = graphql(
  `
  query MapTownPoints($tierListIds: [ID!]!) {
    mapTownPoints(tierListIds: $tierListIds) {
      __typename
      ... on MapTownPointConnection {
        edges {
          node {
            placeId
            lng
            lat
            town
            primaryCategory
            categories
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);
