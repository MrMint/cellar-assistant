/**
 * A batch: one tap over many bottles, drafts or rows, which the server runs a
 * page at a time and can undo as one (LB3, LB17). Its documents, and one
 * function per write.
 *
 * **Every write answers `ApiResult<BottleBatch>`**: the batch, or the typed
 * failure. Branch on `error.reason` (`BATCH_RUNNING`, `BATCH_EXPIRED`,
 * `BATCH_TOUCHED`, `READY_CHANGED`), then `error.code`, never on `message`.
 *
 * **The caller mints `batchId`**, with `crypto.randomUUID()`, once per tap,
 * and keeps it until the write has answered: sent again it is the same batch
 * and nothing is written twice, so a retry sends the same id **and the same
 * ids or rows in the same order**.
 *
 * What a batch changes is dropped from graphcache when it settles
 * (`batch-lists.ts`). Pages the server rendered are the caller's to refresh:
 * `useBatch` does it for a batch it watched end; after a write that answers
 * already settled (`isBatchMoving(data.status)` is false), call
 * `useBackgroundRefresh`.
 */
import type { Client, TypedDocumentNode } from "@urql/core";
import { ActorErrorFieldsFragment } from "./errors.ts";
import { graphql, type ResultOf, type VariablesOf } from "./graphql.ts";
import {
  type ApiResult,
  failureFromTransport,
  unwrapResult,
} from "./result.ts";

/**
 * What the words, the line and the panel read. No `bottleIds` (5,000 of them
 * in a poll): {@link BatchEntriesQuery} has the bottles. `action` and `status`
 * stay: the cache's drop reads them.
 */
export const BottleBatchFragment = graphql(`
  fragment BottleBatchFields on BottleBatch @_unmask {
    __typename
    id
    action
    status
    createdAt
    finishedAt
    undoableUntil
    bottlesTotal
    bottlesDone
    bottlesFailed
    bottlesSkipped
    bottlesUndone
    bottlesStayed
    drinksTotal
    drinksDone
    draftsMade
    draftsStayed
    draftsToFinish
    stayedDraftCellars(first: 50) {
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
    locationsCleared
    checkInId
    cellars(first: 50) {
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
  }
`);

type BatchFields = ResultOf<typeof BottleBatchFragment>;

type BatchCellar = BatchFields["cellars"]["edges"][number]["node"];

/** A batch with its cellars as plain lists: a `BatchView` and more. */
export type BottleBatch = Omit<
  BatchFields,
  "cellars" | "stayedDraftCellars"
> & {
  readonly cellars: readonly BatchCellar[];
  readonly stayedDraftCellars: readonly BatchCellar[];
  /** `useBatch` says these two (`BatchView`); the server doesn't. */
  readonly undoFailed?: boolean;
  readonly stuck?: boolean;
};

export const toBatch = (fields: BatchFields): BottleBatch => ({
  ...fields,
  cellars: fields.cellars.edges.map(({ node }) => node),
  stayedDraftCellars: fields.stayedDraftCellars.edges.map(({ node }) => node),
});

/** One batch, by id: null once it is a week old. Poll it with `useBatch`. */
export const BottleBatchQuery = graphql(
  `
  query BottleBatch($id: ID!) {
    bottleBatch(id: $id) {
      ...BottleBatchFields
    }
  }
`,
  [BottleBatchFragment],
);

/**
 * The line a list shows on return: the newest batch of the last day that runs
 * or can be undone. `cellarId`: only one that touched it. Read it with
 * `useLastBatch`: once undone it is no longer this query's answer, and any
 * batch write drops the answer held.
 */
export const LastBatchQuery = graphql(
  `
  query LastBatch($cellarId: ID, $actions: [BatchAction!]) {
    me {
      __typename
      id
      lastBatch(cellarId: $cellarId, actions: $actions) {
        ...BottleBatchFields
      }
    }
  }
`,
  [BottleBatchFragment],
);

/** "See them": what became of each, filtered by `status`. At most 100 a page. */
export const BatchEntriesQuery = graphql(`
  query BatchEntries(
    $id: ID!
    $status: [BatchEntryStatus!]
    $first: Int!
    $after: String
  ) {
    bottleBatch(id: $id) {
      __typename
      id
      entries(status: $status, first: $first, after: $after) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            __typename
            id
            status
            code
            cellarItemId
            draftId
            rowIndex
            bottles
          }
        }
      }
    }
  }
`);

/* Every write's field is `answer`, so `send` reads them all. */

export const AddBottlesMutation = graphql(
  `
  mutation AddBottles($input: AddBottlesInput!) {
    answer: addBottles(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const MoveBottlesMutation = graphql(
  `
  mutation MoveBottles($input: MoveBottlesInput!) {
    answer: moveBottles(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const FinishBottlesMutation = graphql(
  `
  mutation FinishBottles($input: FinishBottlesInput!) {
    answer: finishBottles(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const PutBackBottlesMutation = graphql(
  `
  mutation PutBackBottles($input: PutBackBottlesInput!) {
    answer: putBackBottles(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const ConfirmDraftsMutation = graphql(
  `
  mutation ConfirmDrafts($input: ConfirmDraftsInput!) {
    answer: confirmDrafts(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const ImportBottlesMutation = graphql(
  `
  mutation ImportBottles($input: ImportBottlesInput!) {
    answer: importBottles(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const SetDraftsMutation = graphql(
  `
  mutation SetDrafts($input: SetDraftsInput!) {
    answer: setDrafts(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const CheckInNewDrinkMutation = graphql(
  `
  mutation CheckInNewDrink($input: CheckInNewDrinkInput!) {
    answer: checkInNewDrink(input: $input) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const SetBatchBottleCountMutation = graphql(
  `
  mutation SetBatchBottleCount($batchId: ID!, $quantity: Int!) {
    answer: setBatchBottleCount(batchId: $batchId, quantity: $quantity) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const StopBatchMutation = graphql(
  `
  mutation StopBatch($id: ID!) {
    answer: stopBatch(id: $id) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const ResumeBatchMutation = graphql(
  `
  mutation ResumeBatch($id: ID!, $retryFailed: Boolean!) {
    answer: resumeBatch(id: $id, retryFailed: $retryFailed) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export const UndoBatchMutation = graphql(
  `
  mutation UndoBatch($id: ID!) {
    answer: undoBatch(id: $id) {
      __typename
      ...BottleBatchFields
      ...ActorErrorFields
    }
  }
`,
  [BottleBatchFragment, ActorErrorFieldsFragment],
);

export type BatchResult = ApiResult<BottleBatch>;

type Answer = ResultOf<typeof UndoBatchMutation>["answer"];

const send = async <V extends Record<string, unknown>>(
  client: Client,
  mutation: TypedDocumentNode<{ answer: Answer }, V>,
  variables: V,
): Promise<BatchResult> => {
  const { data, error } = await client.mutation(mutation, variables);
  if (error !== undefined) {
    return { ok: false, error: failureFromTransport(error) };
  }
  const result = unwrapResult(data?.answer, "BottleBatch");
  return result.ok ? { ok: true, data: toBatch(result.data) } : result;
};

/** Bottle ids, and import rows, one call takes. */
export const IDS_PER_CALL = 1_000;
export const ROWS_PER_CALL = 100;

/**
 * Sends a long list as pages, in order, and starts the batch with the last.
 * The first page that fails is the answer; the same call again, with the same
 * `batchId` and list, stores nothing twice. A batch that has started already
 * (the answer to its last page was lost) takes no more pages: it is the answer.
 */
const sendPages = async <T>(
  list: readonly T[],
  size: number,
  write: (part: {
    items: T[];
    page: number;
    last: boolean;
  }) => Promise<BatchResult>,
): Promise<BatchResult> => {
  for (let page = 0; ; page += 1) {
    const from = page * size;
    const last = from + size >= list.length;
    const result = await write({
      items: list.slice(from, from + size),
      page,
      last,
    });
    if (last || !result.ok || result.data.status !== "COLLECTING") {
      return result;
    }
  }
};

type InputOf<D> =
  D extends TypedDocumentNode<infer _R, infer V>
    ? V extends { input: infer I }
      ? I
      : never
    : never;
/** `page` and `last` are the function's own business. */
type Whole<I> = Omit<I, "page" | "last">;

/** ADD: 1 to 99 bottles of one drink. "Make it 6" is {@link setBatchBottleCount}. */
export const addBottles = (
  client: Client,
  input: InputOf<typeof AddBottlesMutation>,
): Promise<BatchResult> => send(client, AddBottlesMutation, { input });

/** MOVE: to one cellar, from any. As many as are chosen, up to 5,000. */
export const moveBottles = (
  client: Client,
  input: Whole<InputOf<typeof MoveBottlesMutation>>,
): Promise<BatchResult> =>
  sendPages(input.bottleIds, IDS_PER_CALL, ({ items, page, last }) =>
    send(client, MoveBottlesMutation, {
      input: { ...input, bottleIds: items, page, last },
    }),
  );

/** FINISH: marks them finished now. It logs no drink. Up to 5,000. */
export const finishBottles = (
  client: Client,
  input: Whole<InputOf<typeof FinishBottlesMutation>>,
): Promise<BatchResult> =>
  sendPages(input.bottleIds, IDS_PER_CALL, ({ items, page, last }) =>
    send(client, FinishBottlesMutation, {
      input: { ...input, bottleIds: items, page, last },
    }),
  );

/** PUT_BACK: finished bottles, each at the level it had. Up to 5,000. */
export const putBackBottles = (
  client: Client,
  input: Whole<InputOf<typeof PutBackBottlesMutation>>,
): Promise<BatchResult> =>
  sendPages(input.bottleIds, IDS_PER_CALL, ({ items, page, last }) =>
    send(client, PutBackBottlesMutation, {
      input: { ...input, bottleIds: items, page, last },
    }),
  );

/**
 * CONFIRM_DRAFTS: the ready drafts go in. `expectedDrinks` and
 * `expectedBottles` are what the button said (`ToFinishSummary`); when that is
 * no longer so nothing goes in, and the failure's reason is `READY_CHANGED`:
 * read the summary again, and mint a new `batchId` for the new number.
 */
export const confirmDrafts = (
  client: Client,
  input: InputOf<typeof ConfirmDraftsMutation>,
): Promise<BatchResult> => send(client, ConfirmDraftsMutation, { input });

/** IMPORT: a file's rows (at most 500) into one cellar. */
export const importBottles = (
  client: Client,
  input: Whole<InputOf<typeof ImportBottlesMutation>>,
): Promise<BatchResult> =>
  sendPages(input.rows, ROWS_PER_CALL, ({ items, page, last }) =>
    send(client, ImportBottlesMutation, {
      input: { ...input, rows: items, page, last },
    }),
  );

/** SET_DRAFTS: exactly one of `kind`, `year`, `cellarId`, on at most 1,000. */
export const setDrafts = (
  client: Client,
  input: InputOf<typeof SetDraftsMutation>,
): Promise<BatchResult> => send(client, SetDraftsMutation, { input });

/**
 * CHECK_IN_NEW: a drink the catalog lacks, from its draft. `checkInId` is the
 * caller's too, minted and kept with `batchId`.
 */
export const checkInNewDrink = (
  client: Client,
  input: InputOf<typeof CheckInNewDrinkMutation>,
): Promise<BatchResult> => send(client, CheckInNewDrinkMutation, { input });

/**
 * "Make it 6": how many the batch put in, 1 to 99. The number is absolute, so
 * it needs no id of its own. `BATCH_TOUCHED`: a bottle to take out was changed.
 */
export const setBatchBottleCount = (
  client: Client,
  batchId: string,
  quantity: number,
): Promise<BatchResult> =>
  send(client, SetBatchBottleCountMutation, { batchId, quantity });

export const stopBatch = (client: Client, id: string): Promise<BatchResult> =>
  send(client, StopBatchMutation, { id });

/** `retryFailed`: also the ones that failed (`resumeRetries`). */
export const resumeBatch = (
  client: Client,
  id: string,
  retryFailed: boolean,
): Promise<BatchResult> =>
  send(client, ResumeBatchMutation, { id, retryFailed });

/** `BATCH_RUNNING` while it runs, `BATCH_EXPIRED` after 24 hours. */
export const undoBatch = (client: Client, id: string): Promise<BatchResult> =>
  send(client, UndoBatchMutation, { id });

export type AddBottlesInput = VariablesOf<typeof AddBottlesMutation>["input"];
export type ImportBottleRow = VariablesOf<
  typeof ImportBottlesMutation
>["input"]["rows"][number];
export type SetDraftsInput = VariablesOf<typeof SetDraftsMutation>["input"];
export type CheckInNewDrinkInput = VariablesOf<
  typeof CheckInNewDrinkMutation
>["input"];
