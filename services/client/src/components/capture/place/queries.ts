import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/**
 * Documents addctx owns beside the capture surface's (`../queries.ts`):
 * where you are (MC-where) and the cellar picker's count line.
 */

/** MC-where: your places near the geolocation cookie's position. */
export const WhereNearbyPlacesQuery = graphql(`
  query WhereNearbyPlaces($location: LngLatInput!, $limit: Int!) {
    me {
      __typename
      id
      nearbyPlaces(location: $location, limit: $limit, first: $limit) {
        edges {
          node {
            __typename
            distanceMeters
            place {
              __typename
              id
              name
              createdById
              myInteraction {
                __typename
                id
              }
            }
          }
        }
      }
    }
  }
`);

/**
 * The picker rows' count line (ADD-58, H5-135, "27 bottles · 5 open"):
 * bottles still in each of the viewer's cellars, the kinds that name them,
 * and how many are open. Read beside `CaptureCellarsQuery`, in parallel.
 */
export const CaptureCellarCountsQuery = graphql(
  `
  query CaptureCellarCounts {
    myCellars(first: 100) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            itemCount
            itemCounts {
              wine
              beer
              spirit
              coffee
              tea
              sake
            }
            dashboard {
              openCount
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
