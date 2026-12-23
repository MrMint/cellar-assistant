/**
 * Home "Today" (X10) — every document the page reads. Each section has its
 * own query so it streams, and fails, on its own (`app/(authenticated)/(home)`).
 */
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/** How many open bottles the Continue shelf shows (newest opened first). */
export const CONTINUE_LIMIT = 12;
/**
 * How many open bottles Home reads: Drink soon ranks the **longest** open,
 * and the page comes newest-opened first, so it reads well past the shelf's
 * dozen — the connection's cap, which no home bar is likely to reach.
 */
export const OPEN_BOTTLES_READ = 100;
/** One page of the friends feed. */
export const FEED_PAGE_SIZE = 20;
/** Friends ranked: a card, not a list. */
export const FRIENDS_RANKED_LIMIT = 3;

/**
 * The viewer's open bottles across their own cellars (`me.openBottles`), read
 * **once** per Home render and shared (`readOpenBottles`, `sections.tsx`):
 * Continue and Drink soon draw from it (what the card draws and the style
 * field the drink-soon table reads, D29), and "n to check" in the inbox reads
 * each item's `unconfirmedFields` from the same page.
 */
export const HomeContinueQuery = graphql(`
  query HomeContinue($first: Int!) {
    me {
      __typename
      id
      openBottles(first: $first) {
        totalCount
        edges {
          node {
            __typename
            id
            cellarId
            openAt
            emptyAt
            percentageRemaining
            cellar {
              __typename
              id
              name
            }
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
              name
              country
              # "n to check" (the inbox): the guessed fields never checked.
              unconfirmedFields
              # HOM-55: the Open tile's heart.
              isFavorite
              # VK-2: the drink's photo, for a bottle with none of its own.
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
              myReview {
                __typename
                id
                score
              }
              brands(first: 3) {
                edges {
                  node {
                    __typename
                    id
                    isPrimary
                    brand {
                      __typename
                      id
                      name
                    }
                  }
                }
              }
              ... on Wine {
                __typename
                vintage
                wineStyle: style
                variety
                region
                alcoholContentPercentage
              }
              ... on Beer {
                __typename
                vintage
                beerStyle: style
                alcoholContentPercentage
              }
              ... on Spirit {
                __typename
                vintage
                spiritType
                alcoholContentPercentage
              }
              ... on Sake {
                __typename
                vintageYear
                category
                region
                alcoholContentPercentage
              }
              ... on Tea {
                __typename
                category
                form
                region
              }
            }
          }
        }
      }
    }
  }
`);

/**
 * One AI job, as the tray, the inbox and the watcher's toasts read it. The
 * failure is N07's typed outcome; there is no message to select.
 */
export const AiJobFieldsFragment = graphql(`
  fragment AiJobFields on AiJob {
    __typename
    id
    kind
    status
    subjectId
    itemType
    placeId
    placeName
    count
    tierListName
    recipeId
    recipeName
    startedAt
    finishedAt
    failureCode
    failureReason
    retryAt
  }
`);

/** The watcher's poll: just the jobs. */
export const AiJobsQuery = graphql(
  `
  query HomeAiJobs {
    me {
      __typename
      id
      aiJobs(first: 30) {
        edges {
          node {
            ...AiJobFields
          }
        }
      }
    }
  }
`,
  [AiJobFieldsFragment],
);

/** Friends ranked (D1): friends' tier lists, most recently changed first. */
export const HomeFriendsRankedQuery = graphql(
  `
  query HomeFriendsRanked($first: Int!) {
    myTierLists(section: FRIENDS, first: $first) {
      __typename
      ... on TierListConnection {
        totalCount
        edges {
          node {
            __typename
            id
            name
            itemCount
            listType
            contentUpdatedAt
            createdBy {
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

/** YB-8: with no bottles, whether any were finished. */
export const HomeFinishedQuery = graphql(`
  query HomeFinished {
    me {
      __typename
      id
      finished: itemGroups(first: 1, status: EMPTY) {
        bottleCount
      }
    }
  }
`);

/**
 * The activity feed (Home and `/activity`): one page of `me.friendsFeed`
 * for `$authors` (default ALL, RA-19(2)) and `$kinds`. The node selection is
 * `/search`'s `SearchRecentActivity` one, so `activityEntryFromNode` reads
 * both — plus the ids a burst groups by (the cellar, the list).
 */
export const HomeFriendsFeedQuery = graphql(
  `
  query HomeFriendsFeed(
    $first: Int!
    $after: String
    $authors: FeedAuthors! = ALL
    $kinds: [ActivityKind!]
    $authorId: ID
    $from: DateTime
    $until: DateTime
  ) {
    myFriends(first: 1) {
      __typename
      ... on FriendConnection {
        totalCount
      }
      ...ActorErrorFields
    }
    me {
      __typename
      id
      friendsFeed(
        first: $first
        after: $after
        authors: $authors
        authorId: $authorId
        from: $from
        until: $until
        kinds: $kinds
      ) {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            __typename
            id
            kind
            occurredAt
            rank
            cellarItemId
            user {
              __typename
              id
              displayName
              avatarUrl
            }
            item {
              __typename
              id
              type
              name
              isWantToTry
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
              ... on Wine {
                __typename
                vintage
              }
              ... on Sake {
                __typename
                vintageYear
              }
            }
            place {
              __typename
              id
              name
              displayName
              myInteraction {
                __typename
                id
                wantToVisit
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
            review {
              __typename
              id
              score
              text
            }
            tierListItem {
              __typename
              id
              # J-7: the rank chip's colour and band word on a ranked row.
              band
              tierListId
              tierList {
                __typename
                id
                name
              }
            }
            cellar {
              __typename
              id
              name
            }
            checkIn {
              __typename
              id
              score
              note
              tags
              companionIds
              recipe {
                __typename
                id
                name
              }
              place {
                __typename
                id
                name
                displayName
              }
              companions(first: 5) {
                edges {
                  node {
                    __typename
                    id
                    displayName
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** Where the place you are at is, for Near to read around it (HOME-4). */
export const HomePlacePointQuery = graphql(
  `
    query HomePlacePoint($id: ID!) {
      place(id: $id) {
        __typename
        ... on Place {
          id
          location {
            __typename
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

/**
 * Home's Near (Landing "near", H5-29): `/search`'s nearby read plus your band
 * and rank per place, so a ranked row draws its rank tile ("#n").
 */
export const HomeNearbyPlacesQuery = graphql(`
  query HomeNearbyPlaces(
    $location: LngLatInput!
    $categories: [String!]
    $limit: Int!
    $first: Int!
  ) {
    me {
      __typename
      id
      nearbyPlaces(
        location: $location
        categories: $categories
        limit: $limit
        first: $first
      ) {
        edges {
          node {
            __typename
            distanceMeters
            band
            rank
            place {
              __typename
              id
              name
              primaryCategory
              rating
              priceLevel
              location {
                __typename
                lng
                lat
              }
              enrichment {
                __typename
                placeId
                googleOpeningHours
                googlePriceLevel
                googleRating
                googleUserRatingsTotal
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
    }
  }
`);
