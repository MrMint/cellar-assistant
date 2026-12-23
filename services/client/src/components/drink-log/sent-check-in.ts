/**
 * A check-in whose answer was lost: was it saved? Asked by the sheet as it
 * opens again (R-386), and by the screen it closed over (R-443).
 */
import {
  type AnyVariables,
  type Client,
  createRequest,
  type OperationResult,
  type TypedDocumentNode,
} from "urql";
import { DraftItemQuery } from "@/components/common/OnboardingWizard/queries";
import { readFragment } from "@/lib/api/graphql";
import {
  type ApiFailure,
  failureFromTransport,
  unwrapResult,
} from "@/lib/api/result";
import type { KeptSend } from "./kept-draft";
import {
  draftFromEntry,
  isDraftSubject,
  type LogDraft,
  type LogDraftSubject,
  type LogSubject,
} from "./log-draft";
import { DrinkLogEntryFragment, ItemDrinkLogQuery } from "./queries";

/** A check-in as the server has it. */
export type SavedEntry = {
  readonly entryId: string;
  readonly draft: LogDraft;
  readonly photoUrl: string | null;
};
/** The check-in as the server has it now (null: none), or why it can't say. */
export type EntryRead =
  | { readonly ok: true; readonly entry: SavedEntry | null }
  | { readonly ok: false; readonly error: ApiFailure };

export type Drink = NonNullable<KeptSend["drink"]>;

/**
 * Your check-ins of the item, newest first, read to find one: a page's worth
 * (the server's most), and how many pages before giving up.
 */
const ENTRIES_READ = 100;
const PAGES_READ = 20;
/** Each read's own urql key: two with one key share a request. */
let readKey = 0;

/** A read in a request of its own, let go of when `letGo` says. */
const ask = <Data, Variables extends AnyVariables>(
  client: Client,
  document: TypedDocumentNode<Data, Variables>,
  variables: Variables,
  letGo: AbortSignal,
) =>
  new Promise<OperationResult<Data, Variables>>((resolve) => {
    readKey -= 1;
    const asked = client
      .executeQuery<Data, Variables>(
        { ...createRequest(document, variables), key: readKey },
        { requestPolicy: "network-only" },
      )
      .subscribe((result) => {
        if (!result.stale) resolve(result);
      });
    letGo.addEventListener("abort", () => asked.unsubscribe());
  });

/** The check-in as the server has it now, or why that isn't known. */
export const askEntry = async (
  client: Client,
  entryId: string,
  { type, id: itemId }: Drink,
  letGo: AbortSignal,
): Promise<EntryRead> => {
  let after: string | null = null;
  for (let page = 0; page < PAGES_READ; page += 1) {
    // Named: `after` comes from it, which is more than inference follows.
    const variables: {
      type: Drink["type"];
      itemId: string;
      first: number;
      after: string | null;
    } = { type, itemId, first: ENTRIES_READ, after };
    const { data, error: failed } = await ask(
      client,
      ItemDrinkLogQuery,
      variables,
      letGo,
    );
    if (failed !== undefined && !data) {
      return { ok: false, error: failureFromTransport(failed) };
    }
    const read = unwrapResult(data?.item, "QueryItemSuccess");
    if (!read.ok) return read;
    const { edges, pageInfo } = read.data.data.checkIns;
    const entry = edges
      .map((edge) => readFragment(DrinkLogEntryFragment, edge.node))
      .find((node) => node.id === entryId);
    if (entry !== undefined) {
      return {
        ok: true,
        entry: {
          entryId,
          draft: draftFromEntry(entry),
          photoUrl: entry.photo?.url ?? null,
        },
      };
    }
    if (edges.length < ENTRIES_READ || !pageInfo.hasNextPage) break;
    after = pageInfo.endCursor;
  }
  return { ok: true, entry: null };
};

/** The drink a draft became; null: none yet. Undefined: not known. */
export const askDrink = async (
  client: Client,
  draftId: string,
  letGo: AbortSignal,
): Promise<Drink | null | undefined> => {
  const { data } = await ask(
    client,
    DraftItemQuery,
    { onboardingId: draftId },
    letGo,
  );
  const read = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  if (!read.ok) return undefined;
  if (read.data.itemId === null) return null;
  return { id: read.data.itemId, type: read.data.itemType };
};

/** What became of it: saved (`entry`) or not, and the drink it is of. */
export type SentRead = {
  readonly drink: Drink | null;
  readonly entry: SavedEntry | null;
};

/** Undefined: nobody can say, or it was let go of. */
export const readSent = (
  client: Client,
  subject: LogSubject | LogDraftSubject,
  checkInId: string,
  letGo: AbortSignal,
): Promise<SentRead | undefined> =>
  Promise.race([
    readBack(client, subject, checkInId, letGo),
    new Promise<undefined>((resolve) =>
      letGo.addEventListener("abort", () => resolve(undefined)),
    ),
  ]);

const readBack = async (
  client: Client,
  subject: LogSubject | LogDraftSubject,
  checkInId: string,
  letGo: AbortSignal,
): Promise<SentRead | undefined> => {
  const drink = isDraftSubject(subject)
    ? await askDrink(client, subject.draftId, letGo)
    : { type: subject.itemType, id: subject.itemId };
  if (letGo.aborted || drink === undefined) return undefined;
  if (drink === null) return { drink, entry: null };
  const read = await askEntry(client, checkInId, drink, letGo);
  if (letGo.aborted || !read.ok) return undefined;
  return { drink, entry: read.entry };
};

/** One found to be saved, for whoever had the sheet up. */
export type FoundCheckIn = {
  readonly entryId: string;
  readonly score: number | null;
  readonly placeId: string | null;
  /** The batch that made the drink with it: its Undo takes back both. */
  readonly batchId?: string;
  /** What a new drink's check-in made. */
  readonly drink?: Drink;
};

export const foundFrom = (
  subject: LogSubject | LogDraftSubject,
  send: KeptSend,
  { drink, entry }: SentRead,
): FoundCheckIn | null =>
  entry === null || drink === null
    ? null
    : {
        entryId: entry.entryId,
        score: entry.draft.score,
        placeId: entry.draft.place?.id ?? null,
        ...(isDraftSubject(subject)
          ? {
              drink,
              // Once the drink is made, one more goes under its own id only.
              ...(send.batchId === send.checkInId
                ? {}
                : { batchId: send.batchId }),
            }
          : {}),
      };
