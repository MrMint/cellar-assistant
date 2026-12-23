/**
 * Drink tonight (P3): the bottles worth opening, and "Not tonight", which
 * leaves a drink out until 5 in the morning. Each write answers how many are
 * put away now, and drops `me.drinkTonight` from the cache (`urql-client.ts`).
 */
import type { Client, TypedDocumentNode } from "@urql/core";
import { CellarBottleCardFragment } from "@/components/cellar/fragments";
import { ActorErrorFieldsFragment } from "./errors.ts";
import { graphql, type ResultOf, type VariablesOf } from "./graphql.ts";
import {
  type ApiResult,
  failureFromTransport,
  unwrapResult,
} from "./result.ts";

export const DrinkTonightPickFragment = graphql(
  `
  fragment DrinkTonightPickFields on DrinkTonightPick @_unmask {
    __typename
    reason
    sameHere
    openDays
    openLifeFromDays
    openLifeUntilDays
    until
    untilSource
    typicalFor
    rating
    gotOn
    cellar {
      __typename
      id
      name
    }
    bottle {
      __typename
      id
      cellarId
      location
      ...CellarBottleCard
    }
  }
`,
  [CellarBottleCardFragment],
);

/**
 * Every pick in one page: at most 20 of each reason, OPEN, then
 * CLOSING, then RATED. `timeZone` is the person's, whose tonight it is.
 * Both `first`s are literals: the server's cost limit counts a variable one as
 * 100, and times the 60 inside it that is refused.
 */
export const DrinkTonightQuery = graphql(
  `
  query DrinkTonight(
    $timeZone: String!
    $cellarId: ID
  ) {
    me {
      __typename
      id
      drinkTonight(
        timeZone: $timeZone
        cellarId: $cellarId
        first: 20
      ) {
        skipped
        picks(first: 60) {
          edges {
            node {
              ...DrinkTonightPickFields
            }
          }
        }
      }
    }
  }
`,
  [DrinkTonightPickFragment],
);

export type DrinkTonightPick = ResultOf<typeof DrinkTonightPickFragment>;

export const SkipTonightMutation = graphql(
  `
  mutation SkipTonight($item: ItemRefInput!, $timeZone: String!) {
    answer: skipTonight(item: $item, timeZone: $timeZone) {
      __typename
      ... on TonightSkips {
        skipped
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const UnskipTonightMutation = graphql(
  `
  mutation UnskipTonight($item: ItemRefInput!) {
    answer: unskipTonight(item: $item) {
      __typename
      ... on TonightSkips {
        skipped
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

export const ClearTonightSkipsMutation = graphql(
  `
  mutation ClearTonightSkips {
    answer: clearTonightSkips {
      __typename
      ... on TonightSkips {
        skipped
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** How many drinks are put away for the day now. */
export type SkipResult = ApiResult<{ skipped: number }>;

const send = async <V extends Record<string, unknown>>(
  client: Client,
  mutation: TypedDocumentNode<ResultOf<typeof UnskipTonightMutation>, V>,
  variables: V,
): Promise<SkipResult> => {
  const { data, error } = await client.mutation(mutation, variables);
  return error === undefined
    ? unwrapResult(data?.answer, "TonightSkips")
    : { ok: false, error: failureFromTransport(error) };
};

type Item = VariablesOf<typeof UnskipTonightMutation>["item"];

/** "Not tonight". The same drink again changes nothing. */
export const skipTonight = (
  client: Client,
  item: Item,
  timeZone: string,
): Promise<SkipResult> => send(client, SkipTonightMutation, { item, timeZone });

/** Its Undo. */
export const unskipTonight = (
  client: Client,
  item: Item,
): Promise<SkipResult> => send(client, UnskipTonightMutation, { item });

/** Brings back every one. */
export const clearTonightSkips = (client: Client): Promise<SkipResult> =>
  send(client, ClearTonightSkipsMutation, {});
