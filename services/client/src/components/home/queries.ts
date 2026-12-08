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

/**
 * "Waiting on you" and the job tray: the AI work, menu matches to confirm
 * (the viewer's own scans, `myDiscoveries`), friend requests to answer, the
 * saved drafts that need details (MC-drafts, L41), the server's count of
 * bottles with a guessed field never checked ("n to check", sealed bottles
 * too; the open ones it names come from `HomeContinueQuery`'s page, not a
 * second `openBottles` read), and the AI and Places allowances, so "Limit
 * reached" can name which ran out and its reset (MC-quota, F-231).
 */
export const HomeInboxQuery = graphql(
  `
  query HomeInbox {
    me {
      __typename
      id
      # F-123: "n to check" over every bottle, sealed ones too (F-76).
      unconfirmedBottleCount
      aiJobs(first: 30) {
        edges {
          node {
            ...AiJobFields
          }
        }
      }
    }
    needsDetailsCount
    myAiQuota(first: 20) {
      __typename
      ... on AiQuotaConnection {
        edges {
          node {
            __typename
            kind
            service
            used
            limit
            resetsAt
          }
        }
      }
      ...ActorErrorFields
    }
    myDiscoveries(first: 50) {
      __typename
      ... on MatchSuggestionConnection {
        edges {
          node {
            __typename
            id
            menuScanId
            accepted
            rejected
            menuItemName
            createdAt
            place {
              __typename
              id
              name
            }
          }
        }
      }
      ...ActorErrorFields
    }
    myFriendRequests(direction: INCOMING, first: 20) {
      __typename
      ... on FriendRequestConnection {
        edges {
          node {
            __typename
            id
            status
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
  [AiJobFieldsFragment, ActorErrorFieldsFragment],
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

/**
 * How many Drink soon rows Home reads (L02): the most a page holds, since the
 * server lists the opened bottles first and Home draws only the sealed ones
 * after them (F-128).
 */
export const DRINK_SOON_READ = 100;

/**
 * L02: the sealed half of Drink soon, which the server computes from each
 * bottle's window (`me.drinkSoon`). The opened half stays client-side, from
 * `me.openBottles` above, so its "Open N days" ticks with the page clock.
 */
export const HomeDrinkSoonQuery = graphql(`
  query HomeDrinkSoon($first: Int!) {
    me {
      __typename
      id
      drinkSoon(first: $first) {
        totalCount
        edges {
          node {
            reason
            urgency
            typicalFor
            window {
              until
              untilSource
            }
            bottle {
              __typename
              id
              cellarId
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
                ... on Wine {
                  vintage
                }
              }
            }
          }
        }
      }
    }
  }
`);
