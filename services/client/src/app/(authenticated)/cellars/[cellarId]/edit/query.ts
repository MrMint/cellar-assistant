import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/**
 * What Edit cellar reads, on the route's server page and in `EditCellarSheet`
 * alike: the cellar, its co-owners' profiles (so a co-owner who is not, or no
 * longer, a friend still shows by name), the count under the title (CEL-17:
 * bottles still in the cellar, CEL-18) and the finished count, which blocks a
 * delete too (H5-20). `GetCellarEditQuery` in `cellar/fragments.ts` is the
 * older read without `finishedCount`; this one replaces it here.
 */
export const CellarEditQuery = graphql(
  `
  query CellarEdit($cellarId: ID!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        name
        privacy
        createdById
        coOwnerIds
        itemCount
        finishedCount
        itemCounts {
          __typename
          beer
          wine
          spirit
          coffee
          sake
          tea
        }
        coOwners(first: 100) {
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

/**
 * W2-11 / F-157: the whole cellar's open bottles, read by the shelf beside
 * a search (whose tiles are only the matches), so its summary keeps
 * "· N open". The same read the index card makes (`CellarIndexCard.open`).
 * It lives with the cellar's other route reads, which `documents.test.ts`
 * validates against the schema.
 */
export const CellarOpenCountQuery = graphql(
  `
  query CellarOpenCount($cellarId: ID!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        open: itemGroups(first: 1, status: OPEN) {
          bottleCount
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);
