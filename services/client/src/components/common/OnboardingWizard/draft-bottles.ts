import {
  CLOSED_ONBOARDING_STATUSES,
  draftBottleId,
  ONBOARDING_QUANTITY_MAX,
  type OnboardingStatus,
} from "@cellar-assistant/contracts/onboarding";
import type { AnyVariables, Client, TypedDocumentNode } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { containerCountLabel } from "@/components/drink-log/type-words";
import { unwrapResult } from "@/lib/api/result";
import type { ClosedDraft } from "./actors/types";
import { DraftBottlesQuery, DraftNowQuery } from "./queries";

export const UNREACHED =
  "Couldn’t reach the server. Try again when you’re online.";

/** R-32: how a draft ended, when it has: it has no form to show then. */
export const closedDraft = (
  onboardingId: string,
  now: Pick<DraftNow, "status"> | null,
): ClosedDraft | undefined => {
  if (
    now === null ||
    !(CLOSED_ONBOARDING_STATUSES as readonly string[]).includes(now.status)
  ) {
    return undefined;
  }
  return {
    how: now.status === "DISCARDED" ? "deleted" : "finished",
    onboardingId,
  };
};

export type DraftNow = {
  status: OnboardingStatus;
  reopenCount: number;
  itemType: ApiItemType;
  displayName: string | null;
  cellarId: string | null;
  /** VH-11: "Don't add to a cellar", chosen. */
  noCellar: boolean;
  quantity: number;
  frontLabelImageId: string | null;
  updatedAt: string;
};

/** One read of what the server has now, never the cache's. */
const readOnce = <Data, Variables extends AnyVariables>(
  client: Client,
  query: TypedDocumentNode<Data, Variables>,
  variables: Variables,
) =>
  client.query(query, variables, { requestPolicy: "network-only" }).toPromise();

/** The draft as the server has it now; null when it isn't there. */
export const readDraftNow = async (
  client: Client,
  onboardingId: string,
): Promise<DraftNow | null> => {
  const response = await readOnce(client, DraftNowQuery, { onboardingId });
  const found = unwrapResult(response.data?.itemOnboarding, "ItemOnboarding");
  if (found.ok) return found.data;
  if (found.error.code === "NOT_FOUND") return null;
  throw new Error(UNREACHED);
};

/** VN-1: a look at the draft: as it was, changed (and followed), or ended. */
export type Looked = "same" | "changed" | ClosedDraft;

/** `work`'s answer, or undefined when it failed or took longer than `ms`. */
export const within = <T>(
  work: Promise<T>,
  ms: number,
): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  return Promise.race([work.catch(() => undefined), late]).finally(() =>
    clearTimeout(timer),
  );
};

/** VE-9: it ended somewhere else, so nothing here was saved or added. */
export class DraftClosedError extends Error {
  readonly closed: ClosedDraft;
  constructor(closed: ClosedDraft) {
    super(
      closed.how === "deleted"
        ? "This draft was deleted. Nothing was added."
        : "This draft is already finished.",
    );
    this.closed = closed;
  }
}

/**
 * A draft refused as closed, asked what happened to it: throws
 * {@link DraftClosedError} when it has ended. Returns when it hasn't, or
 * when nobody can say, and the caller's own words stand.
 */
export const throwIfClosed = async (
  client: Client,
  onboardingId: string,
): Promise<void> => {
  const now = await readDraftNow(client, onboardingId).catch(() => null);
  const closed = closedDraft(onboardingId, now);
  if (closed !== undefined) throw new DraftClosedError(closed);
};

/** R-47: the cellar was refused, not the bottle: another one may take it. */
export class CellarRefused extends Error {}

/** WM-1: the draft is closed, or a bottle of it is in a cellar already. */
export class AddConflict extends Error {}

/** A bottle that wasn't added, as the error its screen shows. */
export const addRefused = (code: string | undefined): Error => {
  const words = addRefusedWords(code);
  if (code === "CONFLICT") return new AddConflict(words);
  return code === "NOT_FOUND" || code === "FORBIDDEN"
    ? new CellarRefused(words)
    : new Error(words);
};

/** Why a bottle wasn't added, in words for the person (L9). */
export const addRefusedWords = (code: string | undefined): string => {
  switch (code) {
    case "CONFLICT":
      return "This draft’s bottle is already in another cellar.";
    case "TRANSPORT":
      return UNREACHED;
    case "NOT_FOUND":
    case "FORBIDDEN":
      return "You can’t add to that cellar. Pick another one.";
    default:
      return "That bottle wasn’t added. Try again in a moment.";
  }
};

/** The bottles an open draft has in a cellar already, all of one drink. */
export type AlreadyAdded = {
  item: { id: string; type: ApiItemType; name: string };
  /** Their ids, by the cellar they are in. */
  cellars: ReadonlyMap<string, readonly string[]>;
};

/** WM-1: another drink holds this draft's bottles, so nothing more was added. */
export class AlreadyAddedError extends Error {
  readonly added: AlreadyAdded;
  constructor(added: AlreadyAdded) {
    const count = [...added.cellars.values()].flat().length;
    super(
      `${containerCountLabel(added.item.type, count)} of ${added.item.name} ${
        count === 1 ? "was" : "were"
      } already added`,
    );
    this.added = added;
  }
}

/** How many bottles one {@link DraftBottlesQuery} looks for. */
const LOOKED_FOR = 6;

/**
 * The bottles of `draft`, still open, that are in one of the person's cellars:
 * a pick filed them, and the answer that closes the draft was lost. Null when
 * there are none, or when they are all of `item`: that is the same pick again.
 * Throws, in words, unread.
 */
const alreadyAdded = async (
  client: Client,
  onboardingId: string,
  draft: Pick<DraftNow, "reopenCount" | "quantity">,
  itemId?: string,
): Promise<AlreadyAdded | null> => {
  let item: AlreadyAdded["item"] | undefined;
  const cellars = new Map<string, string[]>();
  for (let from = 0; from < ONBOARDING_QUANTITY_MAX; from += LOOKED_FOR) {
    const id = (n: number) =>
      draftBottleId(onboardingId, draft.reopenCount, from + n);
    const { data } = await readOnce(client, DraftBottlesQuery, {
      id0: id(0),
      id1: id(1),
      id2: id(2),
      id3: id(3),
      id4: id(4),
      id5: id(5),
    });
    const found = unwrapResult(data?.myCellars, "CellarConnection");
    // Not read is not "no bottle".
    if (!found.ok) throw new Error(UNREACHED);
    let here = 0;
    for (const { node } of found.data.edges) {
      for (const bottle of [
        node.bottle0,
        node.bottle1,
        node.bottle2,
        node.bottle3,
        node.bottle4,
        node.bottle5,
      ]) {
        if (bottle?.item == null) continue;
        here += 1;
        const { id: of, type, name } = bottle.item;
        if (of === itemId) continue;
        item ??= { id: of, type, name };
        if (item.id !== of) continue;
        cellars.set(node.id, [...(cellars.get(node.id) ?? []), bottle.id]);
      }
    }
    if (here === 0 && !(from + LOOKED_FOR < draft.quantity)) break;
  }
  return item === undefined ? null : { item, cellars };
};

/**
 * WM-1: the draft is open and another drink than `itemId` holds bottles of it.
 * Null when none does, or when nobody can say.
 */
export const findAlreadyAdded = async (
  client: Client,
  onboardingId: string,
  itemId?: string,
): Promise<AlreadyAddedError | null> => {
  try {
    const now = await readDraftNow(client, onboardingId);
    if (now === null || closedDraft(onboardingId, now) !== undefined) {
      return null;
    }
    const added = await alreadyAdded(client, onboardingId, now, itemId);
    return added === null ? null : new AlreadyAddedError(added);
  } catch {
    return null;
  }
};

/** What a refused add says: {@link findAlreadyAdded}'s, else as it was. */
export const whyRefused = async (
  client: Client,
  onboardingId: string,
  refused: unknown,
  itemId?: string,
): Promise<unknown> => {
  if (!(refused instanceof AddConflict)) return refused;
  return (await findAlreadyAdded(client, onboardingId, itemId)) ?? refused;
};

/**
 * R-32: the ids of the bottles this draft files, read just before they are
 * filed. The same on a retry and on another device, so neither files a
 * second bottle; after an Undo anywhere they move on, so a page opened before
 * it never puts back the bottle that was taken out.
 */
export const draftBottleIds = async (
  client: Client,
  onboardingId: string,
  quantity: number,
  /**
   * VE-9: a catalogue match finishes the draft only after its bottles land,
   * so one finished already was finished elsewhere: nothing is filed.
   */
  isMatch = false,
  /** WM-1: what they will hold. Another drink's there stops the add whole. */
  itemId?: string,
): Promise<string[]> => {
  const now = await readDraftNow(client, onboardingId);
  const closed = closedDraft(onboardingId, now);
  if (closed !== undefined && (isMatch || closed.how === "deleted")) {
    throw new DraftClosedError(closed);
  }
  if (now !== null && closed === undefined && itemId !== undefined) {
    const added = await alreadyAdded(client, onboardingId, now, itemId);
    if (added !== null) throw new AlreadyAddedError(added);
  }
  return Array.from({ length: quantity }, (_, index) =>
    draftBottleId(onboardingId, now?.reopenCount ?? 0, index),
  );
};
