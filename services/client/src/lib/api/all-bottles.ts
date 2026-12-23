/**
 * All bottles (P2): every cellar the viewer created or co-owns in one list,
 * grouped as a cellar's own list is (`GetCellarListQuery`), with each group's
 * cellar beside it. The same drink in two cellars is two groups.
 */
import { CellarListGroupFragment } from "@/components/cellar/fragments";
import { ActorErrorFieldsFragment } from "./errors.ts";
import { graphql } from "./graphql.ts";

/** One tile: the cellar list's own, and which cellar it is in. */
export const AllBottlesGroupFragment = graphql(
  `
  fragment AllBottlesGroup on ViewerItemGroup @_unmask {
    __typename
    cellar {
      __typename
      id
      name
    }
    group {
      ...CellarListGroup
    }
  }
`,
  [CellarListGroupFragment],
);

/**
 * Page 1, and the walk by cursor. `readAllPages` takes both this and
 * {@link AllBottlesByOffsetQuery}, as it does a cellar's. `first` is at most
 * 100; `search` overrides `sort`.
 */
export const AllBottlesQuery = graphql(
  `
  query AllBottles(
    $first: Int!
    $after: String
    $status: CellarItemStatus
    $types: [ItemType!]
    $search: String
    $sort: CellarItemSort = NAME_ASC
  ) {
    me {
      __typename
      id
      itemGroups(
        first: $first
        after: $after
        status: $status
        types: $types
        search: $search
        sort: $sort
      ) {
        totalCount
        bottleCount
        meaning
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          cursor
          node {
            ...AllBottlesGroup
          }
        }
      }
    }
  }
`,
  [AllBottlesGroupFragment],
);

/** Pages 2..n at once, by row. */
export const AllBottlesByOffsetQuery = graphql(
  `
  query AllBottlesByOffset(
    $first: Int!
    $offset: Int!
    $status: CellarItemStatus
    $types: [ItemType!]
    $search: String
    $sort: CellarItemSort = NAME_ASC
  ) {
    me {
      __typename
      id
      itemGroups(
        first: $first
        offset: $offset
        status: $status
        types: $types
        search: $search
        sort: $sort
      ) {
        totalCount
        bottleCount
        meaning
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          cursor
          node {
            ...AllBottlesGroup
          }
        }
      }
    }
  }
`,
  [AllBottlesGroupFragment],
);

/** Its head: bottles by kind, and the open ones by kind (kept zeros). */
export const AllBottlesCountsQuery = graphql(`
  query AllBottlesCounts {
    me {
      __typename
      id
      collectionStats {
        cellarCount
        openCount
        itemCounts {
          beer
          wine
          spirit
          coffee
          sake
          tea
          total
        }
        openCounts {
          beer
          wine
          spirit
          coffee
          sake
          tea
          total
        }
      }
    }
  }
`);

/** The same two counts of one cellar, for its Open switch. */
export const CellarOpenCountsQuery = graphql(
  `
  query CellarOpenCounts($cellarId: ID!) {
    cellar(id: $cellarId) {
      __typename
      ... on Cellar {
        id
        itemCounts {
          beer
          wine
          spirit
          coffee
          sake
          tea
          total
        }
        openCounts {
          beer
          wine
          spirit
          coffee
          sake
          tea
          total
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);
