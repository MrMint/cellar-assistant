import { AiJobFieldsFragment } from "@/components/home/queries";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";

/**
 * Home's top (Landing): the AI jobs the shell's watcher follows, the To
 * finish count (`toFinishCount`, the number `/to-finish` and the shelf
 * show, L27), and the viewer's cellars for the where-block and its sheet.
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
    toFinishCount
    myCellars(first: 100) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            __typename
            id
            name
            itemCount
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [AiJobFieldsFragment, ActorErrorFieldsFragment],
);
