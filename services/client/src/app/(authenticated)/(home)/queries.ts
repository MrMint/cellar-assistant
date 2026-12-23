import { AiJobFieldsFragment } from "@/components/home/queries";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/**
 * Home's top (Landing): the AI jobs the shell's watcher follows, the To
 * finish count (`toFinishCount`, the number `/to-finish` and the shelf
 * show, L27) with the menu matches it holds (FR-7), and your first cellar,
 * for the doors that go to it when it is the only one. The where-block reads
 * the cellars it may add to itself (`useWhereCellars`, H5-135).
 */
export const HomeTopQuery = graphql(
  `
  query HomeTop {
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
    myCellars(first: 1) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
          }
        }
      }
      ...ActorErrorFields
    }
    toFinishCount
    toFinishMenuMatches(first: 50) {
      __typename
      ... on ToFinishMenuMatchConnection {
        edges {
          node {
            menuScanId
            count
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [AiJobFieldsFragment, ActorErrorFieldsFragment],
);

/**
 * F-42 (WALK-A-12): how many menu matches wait, as To finish counts them:
 * each scan's `count` summed, not the scans (one scan held 2, and Home said
 * "1 menu match" beside To finish's "2 menu matches to confirm").
 */
export const menuMatchCount = (
  matches:
    | {
        readonly __typename: string;
        readonly edges?: readonly {
          readonly node: { readonly count: number };
        }[];
      }
    | null
    | undefined,
): number =>
  matches?.__typename === "ToFinishMenuMatchConnection"
    ? (matches.edges ?? []).reduce((sum, edge) => sum + edge.node.count, 0)
    : 0;
