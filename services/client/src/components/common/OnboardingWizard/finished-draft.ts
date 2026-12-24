/**
 * R-47: a finished draft whose bottles aren't in a cellar. The form saves the
 * item, then files the bottles; when the second part is lost, the draft is
 * finished with nothing on the shelf. This says which of its bottles are
 * there, and files the ones that aren't, with the draft's own ids.
 */
import {
  draftBottleId,
  type OnboardingStatus,
} from "@cellar-assistant/contracts/onboarding";
import type { Client } from "urql";
import { chunk } from "@/components/capture/import/plan";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { MovedBottleQuery } from "@/components/item/fragments";
import { unwrapResult } from "@/lib/api/result";
import { attachDisplayImage } from "./actors/uploadItemImage";
import { type AddedToCellar, addDraftBottles } from "./draft-batch";
import {
  addRefusedWords,
  type DraftNow,
  lookBeforeAdding,
  readDraftBatch,
  readDraftNow,
  readFinishBatch,
  UNREACHED,
} from "./draft-bottles";
import { DraftItemQuery } from "./queries";

/** Lookups in flight together. */
const AT_ONCE = 6;

type Placed = {
  cellarId: string;
  cellarItemId: string;
  item: { id: string; type: ApiItemType };
};

export type FinishedDraft = DraftNow & {
  /** The first of its bottles that is in one of the person's cellars. */
  placed?: Placed;
  /** The ids of those that aren't in any. */
  missing: readonly string[];
  /** The batch they went in as, when it was one. */
  batchId?: string;
  /** Those it put in: of its batch, else those found. */
  bottleIds: readonly string[];
};

/** The cellar a bottle is in, and its drink. Throws, in words, unread. */
export const findBottle = async (
  client: Client,
  bottleId: string,
): Promise<Placed | null> => {
  const { data } = await client
    .query(MovedBottleQuery, { bottleId }, { requestPolicy: "network-only" })
    .toPromise();
  const cellars = unwrapResult(data?.myCellars, "CellarConnection");
  // Not read is not "no bottle".
  if (!cellars.ok) throw new Error(UNREACHED);
  for (const { node } of cellars.data.edges) {
    const item = node.item?.item;
    if (item == null) continue;
    return {
      cellarId: node.id,
      cellarItemId: bottleId,
      item: { id: item.id, type: item.type },
    };
  }
  return null;
};

/** The draft and its bottles as they stand. Throws, in words, unread. */
export const readFinishedDraft = async (
  client: Client,
  onboardingId: string,
): Promise<FinishedDraft> => {
  const now = await readDraftNow(client, onboardingId);
  if (now === null) throw new Error(addRefusedWords(undefined));
  // Q1: added as a batch, all of it is in: one missing now was drunk, moved
  // or taken out since.
  const { reopenCount } = now;
  const held =
    (await readDraftBatch(client, onboardingId, reopenCount)).held ??
    (await readFinishBatch(client, onboardingId, reopenCount));
  if (held !== null && held.count > 0) {
    const batch = { batchId: held.id, bottleIds: held.bottleIds };
    for (const some of chunk(held.bottleIds, AT_ONCE)) {
      const found = await Promise.all(some.map((id) => findBottle(client, id)));
      const placed = found.find((bottle) => bottle !== null);
      if (placed != null) return { ...now, ...batch, missing: [], placed };
    }
    return { ...now, ...batch, missing: [] };
  }
  const ids = Array.from({ length: now.quantity }, (_, index) =>
    draftBottleId(onboardingId, now.reopenCount, index),
  );
  let placed: Placed | undefined;
  const missing: string[] = [];
  for (const some of chunk(ids, AT_ONCE)) {
    const found = await Promise.all(some.map((id) => findBottle(client, id)));
    found.forEach((bottle, index) => {
      const id = some[index];
      if (bottle !== null) placed ??= bottle;
      else if (id !== undefined) missing.push(id);
    });
  }
  return {
    ...now,
    missing,
    bottleIds: ids.filter((id) => !missing.includes(id)),
    ...(placed === undefined ? {} : { placed }),
  };
};

const CONFIRMED: OnboardingStatus = "CONFIRMED";

/** Only a draft that made its own item can be known to be without a bottle:
 * a matched one doesn't say which item it was. */
export const lacksBottles = (draft: FinishedDraft): boolean =>
  draft.status === CONFIRMED && draft.missing.length > 0;

/** The server files a finish's bottles just after it answers. */
const FILING_MS = 60_000;

/** VN-5: finished a moment ago, so its bottles may still be on their way. */
export const stillFiling = (draft: FinishedDraft, now: number): boolean =>
  lacksBottles(draft) &&
  Math.abs(now - Date.parse(draft.updatedAt)) < FILING_MS;

const REOPENED = "This draft was reopened. Finish it from To finish.";

/**
 * The item a finished draft made. A read, never the confirm sent again: that
 * would finish a draft reopened a moment ago, without its details. No answer
 * is not "no bottle to add".
 */
const itemOf = async (
  client: Client,
  onboardingId: string,
  draft: DraftNow,
): Promise<{ id: string; type: ApiItemType }> => {
  const { data } = await client
    .query(DraftItemQuery, { onboardingId }, { requestPolicy: "network-only" })
    .toPromise();
  const found = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  if (found.ok) {
    const { status, reopenCount, itemId, itemType } = found.data;
    if (status !== CONFIRMED || reopenCount !== draft.reopenCount) {
      throw new Error(REOPENED);
    }
    if (itemId != null) return { id: itemId, type: itemType };
  }
  throw new Error("The bottle can't be added right now. Try again later.");
};

/**
 * Adds the draft's missing bottles to `cellarId`, looked for again first: one
 * that landed since (a late answer, another device) is never added twice.
 * Resolves what went in. Throws in words (L9).
 */
export const addMissingBottles = async (
  client: Client,
  onboardingId: string,
  cellarId: string,
): Promise<AddedToCellar> => {
  const draft = await readFinishedDraft(client, onboardingId);
  if (draft.status !== CONFIRMED) {
    throw new Error(REOPENED);
  }
  if (draft.missing.length === 0) return { count: 0, cellarItemIds: [] };
  const item =
    draft.placed?.item ?? (await itemOf(client, onboardingId, draft));
  // The bottle matters more than its picture.
  const displayImageId = await attachDisplayImage(
    client,
    item.id,
    item.type,
    undefined,
    draft.frontLabelImageId ?? undefined,
  ).catch(() => undefined);
  const { batchId } = await lookBeforeAdding(client, onboardingId);
  return addDraftBottles(client, {
    add: { batchId, oneByOne: [] },
    cellarId,
    item,
    quantity: draft.missing.length,
    displayImageId,
  });
};
