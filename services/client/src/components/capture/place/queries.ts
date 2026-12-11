import { graphql } from "@/lib/api/graphql";

/**
 * Documents addctx owns beside the capture surface's (`../queries.ts`):
 * where you are (MC-where).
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
