/**
 * To finish (P6): what the server says is ready, and what each other draft
 * needs. The writes over many drafts are batches: `confirmDrafts` and
 * `setDrafts` in `batch.ts`. One draft's are `components/drafts/queries.ts`.
 */
import { NeedsDetailsDraftFragment } from "@/components/drafts/queries";
import { BottleBatchFragment } from "./batch.ts";
import { ActorErrorFieldsFragment } from "./errors.ts";
import { graphql, type ResultOf } from "./graphql.ts";

/** The panel's numbers, over every draft in every cellar. */
export const ToFinishSummaryQuery = graphql(`
  query ToFinishSummary {
    toFinishSummary {
      total
      readyDrinks
      readyBottles
      newDrinks
      cellars(first: 100) {
        edges {
          node {
            bottles
            cellar {
              __typename
              id
              name
            }
          }
        }
      }
      needs(first: 20) {
        edges {
          node {
            need
            count
          }
        }
      }
    }
  }
`);

/**
 * LB26: a batch stopped with some left, behind the last one. `except`: the
 * ones put away on this device (LB47).
 */
export const StoppedBatchQuery = graphql(
  `
  query StoppedBatch($actions: [BatchAction!], $except: [ID!]) {
    me {
      __typename
      id
      stoppedBatch(actions: $actions, except: $except) {
        ...BottleBatchFields
      }
    }
  }
`,
  [BottleBatchFragment],
);

type SummaryFields = ResultOf<typeof ToFinishSummaryQuery>["toFinishSummary"];
type NodesOf<C extends { edges: { node: unknown }[] }> =
  readonly C["edges"][number]["node"][];

/** The summary with its two connections as plain lists. */
export type ToFinishSummary = Omit<SummaryFields, "cellars" | "needs"> & {
  readonly cellars: NodesOf<SummaryFields["cellars"]>;
  readonly needs: NodesOf<SummaryFields["needs"]>;
};
export type DraftNeed = ToFinishSummary["needs"][number]["need"];

export const toSummary = (fields: SummaryFields): ToFinishSummary => ({
  ...fields,
  cellars: fields.cellars.edges.map(({ node }) => node),
  needs: fields.needs.edges.map(({ node }) => node),
});

/** A draft's row, with what it still needs: null when it is ready. */
export const ToFinishDraftFragment = graphql(
  `
  fragment ToFinishDraft on ItemOnboarding @_unmask {
    ...NeedsDetailsDraft
    need
    photoTakenAt
    place {
      __typename
      id
      name
      displayName
    }
  }
`,
  [NeedsDetailsDraftFragment],
);

/**
 * A page of drafts, newest first: `ready: true` for the ready ones, or
 * `needs` for a chip's. `first` is at most 100.
 */
export const ToFinishDraftsQuery = graphql(
  `
  query ToFinishDrafts(
    $cellarId: ID
    $ready: Boolean
    $needs: [DraftNeed!]
    $first: Int!
    $after: String
  ) {
    toFinish(
      cellarId: $cellarId
      ready: $ready
      needs: $needs
      first: $first
      after: $after
    ) {
      __typename
      ... on ToFinishConnection {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          cursor
          node {
            ...ToFinishDraft
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ToFinishDraftFragment, ActorErrorFieldsFragment],
);
