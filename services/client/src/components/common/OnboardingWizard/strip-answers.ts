import type {
  AnyVariables,
  Client,
  TypedDocumentNode,
  UseMutationExecute,
} from "urql";
import { undoNewCheckIn } from "@/components/capture/which-one/add-batch";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import { keepCode } from "@/components/capture/which-one/unsaved";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type {
  LogDraftSubject,
  LogSubject,
} from "@/components/drink-log/log-draft";
import type { DeleteDrinkLogMutation } from "@/components/drink-log/queries";
import { announceSave } from "@/components/pwa/install-prompt";
import type { ReopenDraftMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { closeSettled, sendClose } from "./actors/closeOnboarding";
import { attachDisplayImage } from "./actors/uploadItemImage";
import type { OnboardingDefaults } from "./adapter";
import { type AddedToCellar, addDraftBottles } from "./draft-batch";
import { lookBeforeAdding, whyRefused } from "./draft-bottles";
import { draftInputFrom } from "./draft-save";
import type { VisitEntry } from "./ItemOnboarding";
import { DraftItemQuery, SaveDraftMutation } from "./queries";
import { type FiledBottle, namingMatch, ownDetails } from "./undo-file";

/** An item the catalog holds. */
export type KnownItem = { readonly id: string; readonly type: ApiItemType };

/** The item a photo is of: its match, or what its new drink became. */
const itemOf = async (
  client: Client,
  entry: VisitEntry,
): Promise<KnownItem> => {
  if (entry.item !== undefined) return entry.item;
  const { data } = await client
    .query(
      DraftItemQuery,
      { onboardingId: entry.id },
      { requestPolicy: "network-only" },
    )
    .toPromise();
  const draft = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
  if (!draft.ok || draft.data.itemId == null || draft.data.itemType == null) {
    throw new Error("Couldn’t add it. Try again.");
  }
  return { id: draft.data.itemId, type: draft.data.itemType };
};

/**
 * `Add` on the strip: a bottle of what the photo is known to be, as the
 * machine files a match (`actors/insertCellarItem.ts`), then its draft is
 * closed. One checked in already has no draft open, and only gains a bottle.
 * Throws in words when none went in. Null, with nothing filed, once a newer
 * tap has taken over (`isNewest`).
 */
export const addKnown = async (
  client: Client,
  entry: VisitEntry,
  cellarId: string,
  isNewest: () => boolean,
): Promise<(AddedToCellar & { item: KnownItem }) | null> => {
  const soon = readsSoon(client);
  const item = await itemOf(soon, entry);
  if (!isNewest()) return null;
  const add = await lookBeforeAdding(soon, entry.id, {
    isMatch: entry.closed !== true,
    itemId: item.id,
  });
  const displayImageId = await attachDisplayImage(
    client,
    item.id,
    item.type,
    entry.photo,
    entry.fileId,
  );
  const added = await addDraftBottles(client, {
    add,
    cellarId,
    item,
    quantity: 1,
    displayImageId,
  }).catch(async (refused) => {
    throw await whyRefused(soon, entry.id, refused, item.id);
  });
  announceSave();
  if (entry.closed !== true) {
    void sendClose(client, entry.id);
    void keepCode(client, {
      onboardingId: entry.id,
      item,
      ...(entry.code === undefined ? {} : { code: entry.code }),
      ...(entry.typed === undefined ? {} : { typed: entry.typed }),
    });
  }
  return { ...added, item };
};

/** The bottle, taken back out with its draft left closed: it was drunk. */
export const withoutDraft = (
  bottle: FiledBottle | undefined,
): FiledBottle | undefined => {
  if (bottle === undefined || bottle.cellarId === null) return bottle;
  const { draftId: _draft, chosen: _chosen, ...out } = bottle;
  return out;
};

/** What the sheet checks in: the item, or the draft its photo made. */
export const subjectOf = (
  entry: VisitEntry,
): LogSubject | LogDraftSubject | null => {
  const { bottle, defaults, item, itemType, name = "" } = entry;
  if (item !== undefined) {
    const cellarItemId =
      bottle === undefined || bottle.cellarId === null
        ? undefined
        : (bottle.cellarItemId ?? bottle.cellarItemIds?.[0]);
    return {
      itemType: item.type,
      itemId: item.id,
      itemName: name,
      bottle:
        cellarItemId === undefined || bottle?.cellarId == null
          ? null
          : { cellarId: bottle.cellarId, cellarItemId },
    };
  }
  if (defaults === undefined || itemType === undefined) return null;
  return {
    draftId: entry.id,
    name: defaults.values.name.trim() || name,
    itemType,
    details: entry.details ?? detailsOf(entry.id, itemType, defaults),
  };
};

/** The read as the check-in names it. Tapping Check in stands behind it. */
const detailsOf = (
  onboardingId: string,
  type: ApiItemType,
  { values, brandName }: OnboardingDefaults,
): NonNullable<LogDraftSubject["details"]> => {
  const { fields, confirmedFields, vintageAnswer } = draftInputFrom({
    type,
    onboardingId,
    cellarId: null,
    values,
    brandName,
    guessed: [],
    touched: new Set(["name"]),
  });
  return { fields, confirmedFields, vintageAnswer };
};

type Write<D> =
  D extends TypedDocumentNode<infer Data, infer Variables extends AnyVariables>
    ? UseMutationExecute<Data, Variables>
    : never;

/** The two writes, from the caller's `useMutation`. */
export type UndoWrites = {
  readonly remove: Write<typeof DeleteDrinkLogMutation>;
  readonly reopen: Write<typeof ReopenDraftMutation>;
};

/** Undo couldn't put the draft back: the check-in is gone all the same. */
export type CheckInUndone = { readonly draft: "back" | "closed" | "none" };

/**
 * Takes a check-in back, and with it what the check-in finished: a new
 * drink's catalog entry, or a match's draft. Throws in words when it stays.
 */
export const undoCheckIn = async (
  client: Client,
  { remove, reopen }: UndoWrites,
  entry: VisitEntry,
): Promise<CheckInUndone> => {
  const { checkIn } = entry;
  if (checkIn === undefined) return { draft: "none" };
  if (checkIn.batchId !== undefined) {
    await undoNewCheckIn(client, checkIn.batchId);
    return { draft: "back" };
  }
  const answer = await remove({ id: checkIn.entryId });
  const gone = unwrapResult(
    answer.data?.deleteDrinkLog,
    "DeletedDrinkLogPayload",
  );
  // Gone already is what was asked for.
  if (!gone.ok && gone.error.code !== "NOT_FOUND") {
    throw new Error("Couldn’t undo that. You’re still checked in. Try again.");
  }
  // One before it finished the draft, and stays.
  if (checkIn.was !== undefined) return { draft: "none" };
  if (entry.status !== "checked" || entry.noDraft === true) {
    return { draft: "none" };
  }
  await closeSettled(entry.id);
  const back = unwrapResult(
    (await reopen({ onboardingId: entry.id })).data?.reopenDraft,
    "ItemOnboarding",
  );
  if (!back.ok) return { draft: "closed" };
  const { item, name } = entry;
  // R-607: one that asks nothing of itself is told what it was checked in as.
  if (item != null && name && back.data.toFinishReason !== "WHICH_ONE") {
    await client
      .mutation(SaveDraftMutation, {
        input: {
          ...namingMatch(ownDetails(back.data), { ...item, name }),
          onboardingId: entry.id,
        },
      })
      .toPromise();
  }
  return { draft: "back" };
};

/** The photo once its check-in is taken back: it asks again, or its bottle. */
export const afterUndoneCheckIn = (
  entry: VisitEntry,
  { draft }: CheckInUndone,
): VisitEntry => {
  const { checkIn, bottleWas, rated: _r, opened: _o, ...rest } = entry;
  const now = { ...rest, busy: false };
  if (checkIn?.was !== undefined) {
    return {
      ...now,
      checkIn: checkIn.was,
      ...(bottleWas === undefined ? {} : { bottleWas }),
    };
  }
  if (entry.status !== "checked") {
    return bottleWas === undefined ? now : { ...now, bottle: bottleWas };
  }
  if (checkIn?.batchId !== undefined) {
    return { ...now, status: "new", closed: false, item: undefined };
  }
  return {
    ...now,
    status: "answer",
    waited: true,
    closed: draft === "closed",
  };
};

/**
 * The photo once its bottle is taken back out: checked in still, or asking
 * again when it waited for an answer. Null: it is done here (To finish).
 */
export const afterUndoneBottle = (entry: VisitEntry): VisitEntry | null => {
  const {
    bottle: _bottle,
    bottleWas: _was,
    batchId: _batch,
    count: _count,
    bottles: _bottles,
    href: _href,
    ...rest
  } = entry;
  const now = { ...rest, busy: false };
  if (entry.checkIn !== undefined) {
    return {
      ...now,
      status: "checked",
      closed: true,
      checkIn: { ...entry.checkIn, under: false, sealed: null },
    };
  }
  if (entry.waited !== true) return null;
  return entry.defaults !== undefined && entry.checkInLeads === true
    ? { ...now, status: "new", closed: false, item: undefined }
    : { ...now, status: "answer", closed: false };
};
