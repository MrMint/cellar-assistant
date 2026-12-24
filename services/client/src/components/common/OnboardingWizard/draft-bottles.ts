import { draftFinishBatchId } from "@cellar-assistant/contracts/batches";
import {
  CLOSED_ONBOARDING_STATUSES,
  draftBottleId,
  ONBOARDING_QUANTITY_MAX,
  type OnboardingStatus,
} from "@cellar-assistant/contracts/onboarding";
import type { AnyVariables, Client, TypedDocumentNode } from "urql";
import type { AddedNewBottles } from "@/components/capture/which-one/add-new";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { containerCountLabel } from "@/components/drink-log/type-words";
import { unwrapResult } from "@/lib/api/result";
import type { ClosedDraft } from "./actors/types";
import {
  DraftBatchQuery,
  DraftBottlesQuery,
  DraftItemQuery,
  DraftNowQuery,
} from "./queries";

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
  /** What a save wrote, as the API answers it. */
  draftFields?: unknown;
  confirmedFields?: readonly string[];
  vintageAnswer?: string;
  frontLabelImageId: string | null;
  /** As scanned, and what it was scanned as. */
  barcode?: string | null;
  barcodeType?: string | null;
  updatedAt: string;
  /** Where and when its photo was taken. */
  photoTakenAt?: string | null;
  place?: { id: string; name: string; displayName: string | null } | null;
};

/** What a save of a draft writes, as text: the same twice is no save between. */
export const savedAs = (
  draft: Pick<
    DraftNow,
    | "status"
    | "reopenCount"
    | "itemType"
    | "cellarId"
    | "noCellar"
    | "quantity"
    | "draftFields"
    | "confirmedFields"
    | "vintageAnswer"
  >,
): string =>
  JSON.stringify([
    draft.status,
    draft.reopenCount,
    draft.itemType,
    draft.cellarId,
    draft.noCellar === true,
    draft.quantity,
    draft.draftFields,
    draft.confirmedFields,
    draft.vintageAnswer,
  ]);

/** One read of what the server has now, never the cache's. */
export const readOnce = <Data, Variables extends AnyVariables>(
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

/** The drink a finished draft was filed as; null when it has none yet. */
export const readFiledItem = async (client: Client, onboardingId: string) => {
  const { data } = await readOnce(client, DraftItemQuery, { onboardingId });
  const draft = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  if (!draft.ok || draft.data.itemId == null || draft.data.itemType == null) {
    return null;
  }
  return {
    id: draft.data.itemId,
    type: draft.data.itemType,
    isMatch: draft.data.status === "MATCHED",
  };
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
  /** `added`: what it became, when that is known (XA-3). */
  constructor(closed: ClosedDraft, added?: AlreadyAdded) {
    super(
      closed.how === "deleted"
        ? "This draft was deleted. Nothing was added."
        : added === undefined
          ? "This draft is already finished."
          : `Already added somewhere else: ${bottlesOf(added)}`,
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

/** The drink and its bottles are in; only the code typed for it isn't. */
export class BarcodeUnsaved extends Error {
  readonly added: AddedNewBottles;
  constructor(message: string, added: AddedNewBottles) {
    super(message);
    this.added = added;
  }
}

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

/**
 * A draft's bottles took 0 to 98 of the 7 bits; its batches count down from
 * here, {@link BATCHES} times at most. The server derives the same ids to
 * refuse a second add (`#requireNoBottleYet`): change both or neither.
 */
const LAST_INDEX = 127;
/** Undone and added again without coming back to To finish: rare, and bounded. */
const BATCHES = 20;

/** The batch a draft's bottles went in as. */
export type DraftBatch = {
  id: string;
  /** How many it put in, and which. */
  count: number;
  bottleIds: readonly string[];
};

/**
 * Q1: the batch this draft adds as. Its id comes from the draft's own, as a
 * bottle's does (`draftBottleId`): a retry, a reload and another device all
 * send the same one, and the server answers with the add that landed. One
 * that was undone is over, and the next has the next id. Throws, in words,
 * unread.
 */
export const readDraftBatch = async (
  client: Client,
  onboardingId: string,
  reopenCount: number,
  /** Past a batch that is over in another way. */
  from = 0,
): Promise<{ nextId: string; nth: number; held: DraftBatch | null }> => {
  for (let nth = from; ; nth += 1) {
    const id = draftBottleId(onboardingId, reopenCount, LAST_INDEX - nth);
    const { data, error } = await readOnce(client, DraftBatchQuery, { id });
    // Not read is not "no batch".
    if (data === undefined || data === null || error !== undefined) {
      throw new Error(UNREACHED);
    }
    const batch = data.bottleBatch;
    if (batch == null) return { nextId: id, nth, held: null };
    if (batch.status === "UNDONE" && nth < BATCHES) continue;
    return {
      nextId: id,
      nth,
      held: {
        id,
        count: batch.bottlesDone,
        bottleIds: batch.bottleIds,
      },
    };
  }
};

/** The batch one tap finishes this draft as (`addNewBottles`). */
export { draftFinishBatchId as finishBatchId };

/** That batch when its bottles are in, or owed. Throws, in words, unread. */
export const readFinishBatch = async (
  client: Client,
  onboardingId: string,
  reopenCount: number,
): Promise<DraftBatch | null> => {
  const id = draftFinishBatchId(onboardingId, reopenCount);
  const { data, error } = await readOnce(client, DraftBatchQuery, { id });
  if (data === undefined || data === null || error !== undefined) {
    throw new Error(UNREACHED);
  }
  const batch = data.bottleBatch;
  if (batch == null) return null;
  return batch.bottlesDone > 0 || batch.status === "RUNNING"
    ? { id, count: batch.bottlesDone, bottleIds: batch.bottleIds }
    : null;
};

/** The bottles a draft has in a cellar already, all of one drink. */
export type AlreadyAdded = {
  draftId: string;
  item: { id: string; type: ApiItemType; name: string };
  /** Their ids, by the cellar they are in. */
  cellars: ReadonlyMap<string, readonly string[]>;
  /** One of them went in moments ago, so more may be on their way. */
  justNow: boolean;
  /** The batch they are, when they went in as one: Undo names it. */
  batchId?: string;
};

/** The longest name that leaves "already added" in sight on a small phone. */
const NAME_FITS = 24;

const countOf = ({ cellars }: AlreadyAdded): number =>
  [...cellars.values()].flat().length;

const bottlesOf = (added: AlreadyAdded): string =>
  `${containerCountLabel(added.item.type, countOf(added))} of ${added.item.name}`;

/** XA-7: a toast cuts its end off, so a long name goes there. */
const alreadyAddedWords = (added: AlreadyAdded): string =>
  added.item.name.length > NAME_FITS
    ? `Already added: ${bottlesOf(added)}`
    : `${bottlesOf(added)} ${countOf(added) === 1 ? "was" : "were"} already added`;

/** WM-1: another drink holds this draft's bottles, so nothing more was added. */
export class AlreadyAddedError extends Error {
  readonly added: AlreadyAdded;
  constructor(added: AlreadyAdded) {
    super(alreadyAddedWords(added));
    this.added = added;
  }
}

/** XA-2: a pick's bottles land one by one, and what closes the draft last. */
const PICK_LANDS_MS = 600;
/** A bottle this new may be of a pick still landing. */
const JUST_NOW_MS = 15_000;

/** How many bottles one {@link DraftBottlesQuery} looks for. */
const LOOKED_FOR = 6;

/** The bottles a batch put in; none when nobody can say. */
export const batchBottleIds = async (
  client: Client,
  batchId: string,
): Promise<readonly string[]> => {
  const { data } = await readOnce(client, DraftBatchQuery, { id: batchId });
  return data?.bottleBatch?.bottleIds ?? [];
};

type FoundBottle = {
  id: string;
  cellarId: string;
  createdAt: string;
  item: AlreadyAdded["item"];
};

/** Which of these six bottles are in one of the person's cellars. */
const lookForBottles = async (
  client: Client,
  id: (n: number) => string,
): Promise<FoundBottle[]> => {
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
  return found.data.edges.flatMap(({ node }) =>
    [
      node.bottle0,
      node.bottle1,
      node.bottle2,
      node.bottle3,
      node.bottle4,
      node.bottle5,
    ].flatMap((bottle) => {
      if (bottle?.item == null) return [];
      const { id: of, type, name } = bottle.item;
      return [
        {
          id: bottle.id,
          cellarId: node.id,
          createdAt: bottle.createdAt,
          item: { id: of, type, name },
        },
      ];
    }),
  );
};

/** The drink a bottle in the person's cellars is of. */
export const drinkOfBottle = async (
  client: Client,
  bottleId: string,
): Promise<AlreadyAdded["item"] | undefined> =>
  (await lookForBottles(client, () => bottleId))[0]?.item;

/** A batch is all one drink, so the first few of it to be found say which. */
const someOf = async (
  client: Client,
  held: DraftBatch | null,
): Promise<FoundBottle[]> => {
  const ids = held?.bottleIds ?? [];
  const [first] = ids;
  if (first === undefined) return [];
  for (let from = 0; from < ids.length; from += LOOKED_FOR) {
    const found = await lookForBottles(client, (n) => ids[from + n] ?? first);
    if (found.length > 0) return found;
  }
  return [];
};

/** What of a draft is in already. */
type Landed = {
  /** Another drink than the one asked about. */
  other: AlreadyAdded | null;
  /** The bottles of the drink itself that went in one by one, by id. */
  same: readonly string[];
  /** The batch, when it is of the drink itself. */
  held: DraftBatch | null;
  /** The batch an add of this draft is sent as. */
  nextId: string;
};

/**
 * The bottles of `draft` that are in one of the person's cellars: the batch
 * it was added as, and those with the draft's own ids (an `Add new`, and
 * every add before batches). Throws, in words, unread.
 */
const landed = async (
  client: Client,
  onboardingId: string,
  draft: Pick<DraftNow, "reopenCount" | "quantity">,
  itemId?: string,
): Promise<Landed> => {
  let batch = await readDraftBatch(client, onboardingId, draft.reopenCount);
  let ofBatch = await someOf(client, batch.held);
  // Every bottle of it has left the cellars since, so it holds nothing.
  while (batch.held !== null && ofBatch.length === 0 && batch.nth < BATCHES) {
    batch = await readDraftBatch(
      client,
      onboardingId,
      draft.reopenCount,
      batch.nth + 1,
    );
    ofBatch = await someOf(client, batch.held);
  }
  const { nextId, held } = batch;
  let item: AlreadyAdded["item"] | undefined;
  const cellars = new Map<string, string[]>();
  const same: string[] = [];
  let justNow = false;
  const other = (bottle: FoundBottle, ids: readonly string[]) => {
    item ??= bottle.item;
    if (item.id !== bottle.item.id) return;
    if (Math.abs(Date.now() - Date.parse(bottle.createdAt)) < JUST_NOW_MS) {
      justNow = true;
    }
    cellars.set(bottle.cellarId, [
      ...(cellars.get(bottle.cellarId) ?? []),
      ...ids,
    ]);
  };

  const heldIsOther = ofBatch.some((bottle) => bottle.item.id !== itemId);
  const [one] = ofBatch;
  if (heldIsOther && one !== undefined && held !== null) {
    other(one, held.bottleIds);
  }

  for (let from = 0; from < ONBOARDING_QUANTITY_MAX; from += LOOKED_FOR) {
    const here = await lookForBottles(client, (n) =>
      draftBottleId(onboardingId, draft.reopenCount, from + n),
    );
    for (const bottle of here) {
      if (bottle.item.id === itemId) same.push(bottle.id);
      else other(bottle, [bottle.id]);
    }
    if (here.length === 0 && !(from + LOOKED_FOR < draft.quantity)) break;
  }
  return {
    other:
      item === undefined
        ? null
        : {
            draftId: onboardingId,
            item,
            cellars,
            justNow,
            ...(heldIsOther && held !== null ? { batchId: held.id } : {}),
          },
    same,
    held: heldIsOther ? null : held,
    nextId,
  };
};

type Refused = AlreadyAddedError | DraftClosedError;

/** What another drink's bottles say of the draft as it is now. */
const refusedBy = async (
  client: Client,
  onboardingId: string,
  itemId?: string,
): Promise<Refused | null> => {
  const now = await readDraftNow(client, onboardingId);
  if (now === null) return null;
  const closed = closedDraft(onboardingId, now);
  if (closed?.how === "deleted") return null;
  const { other: added } = await landed(client, onboardingId, now, itemId);
  if (added === null) return null;
  return closed === undefined
    ? new AlreadyAddedError(added)
    : new DraftClosedError(closed, added);
};

/**
 * WM-1: another drink than `itemId` holds bottles of the draft. Null when none
 * does, or when nobody can say.
 *
 * On an open draft that is a pick whose close was lost, or another tab's pick
 * still landing (XA-2). So new ones are read once more a moment later, and one
 * closed by then was answered somewhere else (XA-3): nothing here is to be undone.
 */
export const findAlreadyAdded = async (
  client: Client,
  onboardingId: string,
  itemId?: string,
): Promise<Refused | null> => {
  let found: Refused | null = null;
  try {
    found = await refusedBy(client, onboardingId, itemId);
    if (!(found instanceof AlreadyAddedError) || !found.added.justNow) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, PICK_LANDS_MS));
    return (await refusedBy(client, onboardingId, itemId)) ?? found;
  } catch {
    return found;
  }
};

/**
 * WM-1: asked before a drink is made of an open draft. The server refuses one
 * whose bottles went in by the draft's own ids; those of a batch it may not
 * know, and the drink would be made beside them. Throws when some are in.
 * Unread, it is the server's to say.
 */
export const requireNoneIn = async (
  client: Client,
  onboardingId: string,
): Promise<void> => {
  const isHeld = async (): Promise<boolean> => {
    const now = await readDraftNow(client, onboardingId);
    if (now === null || closedDraft(onboardingId, now) !== undefined) {
      return false;
    }
    const { held } = await readDraftBatch(
      client,
      onboardingId,
      now.reopenCount,
    );
    return held !== null;
  };
  if (!(await isHeld().catch(() => false))) return;
  const found = await findAlreadyAdded(client, onboardingId);
  if (found !== null) throw found;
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

/** An add of a draft, as it can go in now. */
export type DraftAdd = {
  /** The batch to send it as: the same on a retry and on another device. */
  batchId: string;
  /** YA-3: how many of the drink the draft has in already. */
  alreadyIn: number;
  /** Those that went in one by one, with the draft's own ids. */
  oneByOne: readonly string[];
};

/**
 * R-32: read just before the bottles are added. The batch's id is the same on
 * a retry and on another device, so neither adds a second time; after an Undo
 * anywhere it moves on, so a page opened before it never puts back what was
 * taken out. Throws when nothing is to be added.
 */
export const lookBeforeAdding = async (
  client: Client,
  onboardingId: string,
  {
    isMatch = false,
    itemId,
  }: {
    /**
     * VE-9: a catalogue match finishes the draft only after its bottles land,
     * so one finished already was finished elsewhere: nothing is added.
     */
    isMatch?: boolean;
    /** WM-1: what they will hold. Another drink's there stops the add whole. */
    itemId?: string;
  } = {},
): Promise<DraftAdd> => {
  const now = await readDraftNow(client, onboardingId);
  const closed = closedDraft(onboardingId, now);
  if (closed !== undefined && (isMatch || closed.how === "deleted")) {
    // XA-3: which drink it became, when its bottles say.
    throw (
      (await findAlreadyAdded(client, onboardingId, itemId)) ??
      new DraftClosedError(closed)
    );
  }
  if (now === null || itemId === undefined) {
    const { nextId } = await readDraftBatch(
      client,
      onboardingId,
      now?.reopenCount ?? 0,
    );
    return { batchId: nextId, alreadyIn: 0, oneByOne: [] };
  }
  const { other, same, held, nextId } = await landed(
    client,
    onboardingId,
    now,
    itemId,
  );
  if (closed === undefined && other !== null) {
    throw (
      (await findAlreadyAdded(client, onboardingId, itemId)) ??
      new AlreadyAddedError(other)
    );
  }
  return {
    batchId: nextId,
    alreadyIn: closed === undefined ? same.length + (held?.count ?? 0) : 0,
    oneByOne: same,
  };
};
