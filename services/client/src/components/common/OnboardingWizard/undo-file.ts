import type { ResultOf, VariablesOf } from "gql.tada";
import {
  type TakenBack,
  takenBackWords,
} from "@/components/capture/import/take-back";
import { undoneWords } from "@/components/capture/which-one/add-batch";
import type { UndoAdd } from "@/components/capture/which-one/use-undo-add";
import { fieldsOf } from "@/components/drafts/needs";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { RemoveItemFromCellarMutation } from "@/lib/api/cellars";
import type { ReopenDraftMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import type { SaveDraftMutation } from "./queries";

/** urql's `useMutation(RemoveItemFromCellarMutation)` executor, or a stub. */
export type RemoveFromCellar = (
  variables: VariablesOf<typeof RemoveItemFromCellarMutation>,
) => Promise<{ data?: ResultOf<typeof RemoveItemFromCellarMutation> | null }>;

/** urql's `useMutation(ReopenDraftMutation)` executor, or a stub. */
export type ReopenDraft = (
  variables: VariablesOf<typeof ReopenDraftMutation>,
) => Promise<{ data?: ResultOf<typeof ReopenDraftMutation> | null }>;

type ReopenedDraft = Extract<
  NonNullable<ResultOf<typeof ReopenDraftMutation>["reopenDraft"]>,
  { __typename: "ItemOnboarding" }
>;

/** urql's `useMutation(SaveDraftMutation)` executor, or a stub. */
export type SaveDraft = (
  variables: VariablesOf<typeof SaveDraftMutation>,
) => Promise<{ data?: ResultOf<typeof SaveDraftMutation> | null }>;

/** `useTakeBack`'s executor, or a stub. */
export type TakeBack = (
  cellarId: string,
  cellarItemIds: readonly string[],
  options?: { awaitFiling?: boolean },
) => Promise<TakenBack | null>;

/** The one bottle a +1 (or a camera shot) just put in a cellar. */
export type ShelvedBottle = {
  readonly cellarId: string;
  /** Absent only when its batch couldn't say which. */
  readonly cellarItemId?: string;
  /** Q1: the batch they went in as: Undo takes that back, whole. */
  readonly batchId?: string;
  /** H-77: every bottle filed, when there was more than one. */
  readonly cellarItemIds?: readonly string[];
  /**
   * F-209: the draft this run finished, which Undo puts back on To finish: a
   * resumed `?draft=`, or one added from its form (XA-6). Absent when no form
   * was filled in.
   */
  readonly draftId?: string;
  /** VH-1, VH-5: what the form held when it was added. */
  readonly chosen?: ChosenDraft;
  /** R-607: the catalog's drink it was added as. */
  readonly match?: MatchedDrink;
  /** R-345: "Make it 6" was tapped since, so the draft comes back with 6. */
  readonly madeIt?: number;
};

/** VN-3: a draft finished with no bottle: Undo only puts the draft back. */
export type FinishedOnly = {
  readonly cellarId: null;
  readonly draftId: string;
  readonly chosen?: ChosenDraft;
  readonly match?: MatchedDrink;
};

/** A drink the catalog had, picked for the draft. */
export type MatchedDrink = {
  readonly type: ApiItemType;
  readonly id: string;
  readonly name: string;
};

/** What one add did, for its Undo. */
export type FiledBottle = ShelvedBottle | FinishedOnly;

/**
 * What the person had chosen on the draft's form at the moment of the add
 * (its count, style and all), which Undo puts back. A look-alike's Add sends
 * none of it to the server, and a retried finish keeps the first one's.
 */
export type ChosenDraft = {
  readonly input: VariablesOf<typeof SaveDraftMutation>["input"];
  /** The person changed something on it. */
  readonly typed: boolean;
};

type DraftInput = Omit<ChosenDraft["input"], "onboardingId">;

/**
 * LB55: a draft Undo puts back names the drink it was added or checked in as,
 * and asks about it, so finishing it never makes a copy.
 */
export const namingMatch = (
  input: DraftInput,
  match: MatchedDrink | undefined,
): DraftInput =>
  match === undefined
    ? input
    : {
        ...input,
        itemType: match.type,
        fields: {
          ...fieldsOf(input.fields),
          name: match.name,
          noneOfThese: false,
          match: { type: match.type, id: match.id },
        },
        confirmedFields: [
          ...new Set([...(input.confirmedFields ?? []), "name"]),
        ],
      };

/** A reopened draft's own details, for a save that answers no match (LB42). */
export const ownDetails = (draft: ReopenedDraft): DraftInput => ({
  fields: { ...fieldsOf(draft.draftFields), noneOfThese: false },
  confirmedFields: draft.confirmedFields,
  vintageAnswer: draft.vintageAnswer,
});

/**
 * The bottle this run filed, taken from the machine's context at the moment
 * it lands, so a later run (Snap another) cannot change what Undo names.
 * A run that resumed a draft names it, so Undo reverses the whole finish. So
 * does one added from its form (`chosen`): what was typed there goes back on
 * To finish and not away (XA-6, L7).
 * With no cellar it is the session that was finished (VN-3); nothing when
 * there was none (an item picked by its barcode).
 */
export const filedBottleOf = (
  context: {
    cellarId?: string | null;
    cellarItemId?: string | null;
    cellarItemIds?: readonly string[];
    batchId?: string;
    resumed?: boolean;
    /** The server holds this run's session. */
    sessionOpen?: boolean;
    /** YA-3: how many an earlier add had put in: those are not ours to undo. */
    alreadyIn?: number;
    /** It landed as a drink the catalog had, so nothing was made of it. */
    filedMatch?: boolean;
    existingItemId?: string | null;
    itemName?: string | null;
    itemType?: ApiItemType;
    itemOnboardingId?: string;
  },
  chosen?: ChosenDraft,
): FiledBottle | undefined => {
  const { cellarId, cellarItemId, cellarItemIds, batchId, itemOnboardingId } =
    context;
  const { existingItemId, itemName, itemType } = context;
  const held = {
    ...(chosen === undefined ? {} : { chosen }),
    ...(context.filedMatch === true &&
    existingItemId != null &&
    itemName &&
    itemType !== undefined
      ? { match: { type: itemType, id: existingItemId, name: itemName } }
      : {}),
  };
  if (cellarId === undefined || cellarId === null) {
    return itemOnboardingId !== undefined &&
      (context.resumed === true || context.sessionOpen === true)
      ? { cellarId: null, draftId: itemOnboardingId, ...held }
      : undefined;
  }
  if (cellarItemId == null && batchId === undefined) return undefined;
  if ((context.alreadyIn ?? 0) > 0) return undefined;
  return {
    cellarId,
    ...(cellarItemId == null ? {} : { cellarItemId }),
    ...(batchId === undefined ? {} : { batchId }),
    ...((cellarItemIds?.length ?? 0) > 1 ? { cellarItemIds } : {}),
    ...(itemOnboardingId !== undefined &&
    (context.resumed === true ||
      (chosen !== undefined &&
        (context.sessionOpen === true || context.filedMatch !== true)))
      ? { draftId: itemOnboardingId, ...held }
      : {}),
  };
};

/**
 * F-212: where Undo on +1 lands. A fresh capture goes back to the camera for
 * the next bottle. A resumed draft came from To finish, and Undo puts it
 * back there, so the screen goes there too (never a camera aimed at another
 * cellar with `?draft=` left in the URL).
 */
export const undoLanding = (
  filed: FiledBottle,
):
  { readonly to: "camera" } | { readonly to: "href"; readonly href: string } =>
  filed.draftId === undefined
    ? { to: "camera" }
    : { to: "href", href: "/to-finish" };

/**
 * XA-4, XA-5: how far one Undo got, kept by its caller so that trying again
 * finishes the half that is left.
 */
export type UndoProgress = {
  /** The bottles are out: only the draft is left to bring back. */
  out?: TakenBack;
  /** Taking them out was asked, and nobody heard the answer. */
  unsure?: boolean;
  /** R-308: done, with no draft put back: it was never on To finish. */
  noDraft?: boolean;
  /** Done, with some of its bottles still in. */
  stayed?: boolean;
};

/** Undo stopped halfway: the same Undo again finishes it. */
export class UndoUnfinished extends Error {}

const CHECK_COUNT =
  "The draft’s count may be wrong. Check it before you add it.";

const NOT_SURE = "Not sure it came back out. Try again.";

const outWords = (out: TakenBack, batchId: string | undefined): string =>
  batchId === undefined ? takenBackWords(out) : undoneWords(out);

/** The Undo is over, but some of its bottles are still in. */
export class SomeStayed extends Error {}

/** Asked again after an answer nobody heard: what is gone came out then. */
const heardLate = (
  answer: TakenBack,
  progress: UndoProgress | undefined,
): TakenBack =>
  progress?.unsure === true
    ? {
        removed: answer.removed + answer.missing,
        kept: answer.kept,
        missing: 0,
      }
    : answer;

/**
 * Undo on a finished To finish draft, however it was finished (To finish's
 * Add, Edit details, Which one?): its bottles come out, then it comes back to
 * To finish. One opened, logged or moved since stays in the cellar, and the
 * draft comes back counting only what came out, so adding it again counts
 * nothing twice. When none came out the draft stays finished.
 *
 * Resolves with what to say when some stayed, else null. Throws in words when
 * it couldn't be undone.
 */
export const bringDraftBack = async ({
  takeBack,
  batchId,
  reopen,
  keepCount,
  progress,
}: {
  /** `takeBack` takes this batch back, not bottles by id. */
  batchId?: string;
  takeBack: () => Promise<TakenBack | null>;
  /** Throws, in words, when the draft did not come back. */
  reopen: () => Promise<void>;
  /** Whether the count was saved. */
  keepCount: (quantity: number) => Promise<boolean> | boolean;
  progress?: UndoProgress;
}): Promise<string | null> => {
  let out = progress?.out;
  if (out === undefined) {
    const answer = await takeBack();
    if (answer === null) {
      // Nothing holds how far it got, so a second try starts over.
      if (progress === undefined) {
        throw new Error("Nothing was taken back. Try again.");
      }
      progress.unsure = true;
      throw new UndoUnfinished(NOT_SURE);
    }
    out = heardLate(answer, progress);
    if (out.removed === 0) throw new Error(outWords(out, batchId));
    if (progress !== undefined) progress.out = out;
  }
  await reopen();
  // R-307: this Undo is over. The same bottles filed again have their own.
  if (progress !== undefined) {
    progress.out = undefined;
    progress.unsure = undefined;
  }
  if (out.kept + out.missing === 0) return null;
  if (progress !== undefined) progress.stayed = true;
  const words = outWords(out, batchId);
  return (await keepCount(out.removed)) ? words : `${words} ${CHECK_COUNT}`;
};

/**
 * R-308: `reopenDraft` refuses a session that neither ended nor was set aside.
 * It was never a draft on To finish, so there is none to put back there.
 */
export const neverADraft = (
  reopened: ReturnType<typeof unwrapResult>,
): boolean => !reopened.ok && reopened.error.code === "CONFLICT";

/** What the draft is to have again: what was on the form, and its drink. */
const toPutBack = (
  back: ReopenedDraft,
  chosen: ChosenDraft | undefined,
  match: MatchedDrink | undefined,
): DraftInput | undefined => {
  // It asks about its drinks still.
  if (back.toFinishReason === "WHICH_ONE" && chosen?.typed !== true) return;
  if (chosen === undefined && match === undefined) return;
  return namingMatch(chosen?.input ?? ownDetails(back), match);
};

/** VN-3: no bottle to take out: the draft comes back as its form held it. */
const undoFinishedOnly = async (
  {
    reopen,
    save,
    closeSettled,
  }: {
    reopen: ReopenDraft;
    save: SaveDraft;
    closeSettled: (onboardingId: string) => Promise<void>;
  },
  { draftId, chosen, match }: FinishedOnly,
  progress: UndoProgress | undefined,
): Promise<string | null> => {
  await closeSettled(draftId).catch(() => undefined);
  const reopened = unwrapResult(
    (await reopen({ onboardingId: draftId })).data?.reopenDraft,
    "ItemOnboarding",
  );
  if (neverADraft(reopened)) {
    if (progress !== undefined) progress.noDraft = true;
    return "Undone";
  }
  if (!reopened.ok) {
    throw new UndoUnfinished("The draft isn’t back on To finish. Try again.");
  }
  const back = toPutBack(reopened.data, chosen, match);
  // WN-5: its form may still name the cellar that refused it, before "Don't
  // add to a cellar" was picked.
  const none =
    chosen?.input.cellarId == null
      ? undefined
      : { cellarId: null, noCellar: true };
  if (back === undefined && none === undefined) return null;
  const saved = await save({
    input: { ...back, ...none, onboardingId: draftId },
  });
  return unwrapResult(saved.data?.saveDraft, "ItemOnboarding").ok
    ? null
    : "Back on To finish. What you changed may be missing. Check it.";
};

/** How these bottles come back out: their batch, else each by its id. */
const takeOut =
  (takeBack: TakeBack, undoAdd: UndoAdd | undefined, filed: ShelvedBottle) =>
  (): Promise<TakenBack | null> =>
    filed.batchId !== undefined && undoAdd !== undefined
      ? undoAdd(filed.batchId)
      : takeBack(filed.cellarId, idsOf(filed), { awaitFiling: true });

const idsOf = ({
  cellarItemId,
  cellarItemIds,
}: ShelvedBottle): readonly string[] =>
  cellarItemIds ?? (cellarItemId === undefined ? [] : [cellarItemId]);

/**
 * F-209: Undo from the camera. A finished draft comes back
 * ({@link bringDraftBack}); a fresh capture's bottles just come out.
 *
 * A +1 closes its session fire-and-forget (`closeOnboarding`). Undo waits for
 * that close to settle (`closeSettled`, which never rejects) before the
 * reopen, so a close that lands late cannot re-close the draft.
 */
export const undoFinish = async (
  {
    remove,
    takeBack,
    undoAdd,
    reopen,
    save,
    closeSettled = async () => {},
  }: {
    remove: RemoveFromCellar;
    takeBack: TakeBack;
    undoAdd?: UndoAdd;
    reopen: ReopenDraft;
    save: SaveDraft;
    closeSettled?: (onboardingId: string) => Promise<void>;
  },
  filed: FiledBottle,
  progress?: UndoProgress,
): Promise<string | null> => {
  if (filed.cellarId === null) {
    return undoFinishedOnly({ reopen, save, closeSettled }, filed, progress);
  }
  const { draftId, cellarId, cellarItemIds, chosen, match, madeIt } = filed;
  if (draftId === undefined) {
    await undoFiled(remove, takeBack, filed, progress, undoAdd);
    return null;
  }
  let draft: ReopenedDraft | undefined;
  let noDraft = false;
  // R-97: the draft comes back in the cellar it was filed in, which the form
  // files itself (the finish names none). A `Which one?` takes back only what
  // was typed on its form (VH-1), and goes on asking (LB42).
  const typed = (back: ReopenedDraft) => toPutBack(back, chosen, match);
  const keep = async (quantity?: number): Promise<boolean> => {
    if (noDraft) return true;
    if (draft === undefined) return false;
    const was = typed(draft);
    const saved = await save({
      input:
        was === undefined
          ? {
              onboardingId: draftId,
              cellarId:
                draft.toFinishReason === "WHICH_ONE"
                  ? draft.cellarId
                  : cellarId,
              ...ownDetails(draft),
              ...(quantity === undefined ? {} : { quantity }),
            }
          : {
              ...was,
              onboardingId: draftId,
              cellarId,
              ...(quantity === undefined ? {} : { quantity }),
            },
    });
    return unwrapResult(saved.data?.saveDraft, "ItemOnboarding").ok;
  };
  const words = await bringDraftBack({
    takeBack: takeOut(takeBack, undoAdd, filed),
    ...(filed.batchId === undefined ? {} : { batchId: filed.batchId }),
    reopen: async () => {
      await closeSettled(draftId).catch(() => undefined);
      const reopened = unwrapResult(
        (await reopen({ onboardingId: draftId })).data?.reopenDraft,
        "ItemOnboarding",
      );
      if (neverADraft(reopened)) {
        noDraft = true;
        return;
      }
      if (!reopened.ok) {
        throw new UndoUnfinished(
          `${cellarItemIds === undefined ? "The bottle is" : "The bottles are"} out, but the draft isn’t back on To finish. Try again.`,
        );
      }
      draft = reopened.data;
    },
    keepCount: keep,
    ...(progress === undefined ? {} : { progress }),
  });
  if (noDraft) {
    if (progress !== undefined) progress.noDraft = true;
    return words ?? "Taken back out";
  }
  const back = draft;
  if (words === null && back !== undefined && madeIt !== undefined) {
    // A count alone leaves a `Which one?` asking.
    const kept =
      typed(back) === undefined && back.toFinishReason === "WHICH_ONE"
        ? unwrapResult(
            (await save({ input: { onboardingId: draftId, quantity: madeIt } }))
              .data?.saveDraft,
            "ItemOnboarding",
          ).ok
        : await keep(madeIt);
    return kept ? null : `Taken back out · back on To finish. ${CHECK_COUNT}`;
  }
  if (
    words !== null ||
    back === undefined ||
    (typed(back) === undefined &&
      (back.toFinishReason === "WHICH_ONE" || back.cellarId === cellarId)) ||
    (await keep())
  ) {
    return words;
  }
  if (typed(back) !== undefined) {
    return "Taken back out · back on To finish. What you changed may be missing. Check it.";
  }
  return "Taken back out · back on To finish. Pick its cellar again.";
};

/**
 * Capture-Place's one-tap Undo on +1: `removeItemFromCellar` for exactly the
 * bottle just filed, and nothing else. A refusal, or an answer naming any
 * other bottle, throws, so the caller never says "taken back" falsely.
 *
 * R-6: the server files an `Add new` just after it answers, so a bottle not
 * there yet is waited for (`awaitFiling`) before it is called stuck.
 */
export const undoFiledBottle = async (
  remove: RemoveFromCellar,
  takeBack: TakeBack,
  filed: ShelvedBottle,
  progress?: UndoProgress,
): Promise<void> => {
  const { cellarId, cellarItemId } = filed;
  if (cellarItemId === undefined) throw new Error("That bottle stayed in.");
  const result = unwrapResult(
    (await remove({ cellarId, cellarItemId })).data?.removeItemFromCellar,
    "RemovedCellarItem",
  );
  if (!result.ok) {
    // H-165: no answer isn't "it stayed in".
    if (result.error.code === "TRANSPORT" && progress !== undefined) {
      progress.unsure = true;
      throw new UndoUnfinished(NOT_SURE);
    }
    if (result.error.code !== "NOT_FOUND") {
      throw new Error("That bottle stayed in. Try again.");
    }
    const answer = await takeBack(cellarId, [cellarItemId], {
      awaitFiling: true,
    });
    if (answer === null) {
      if (progress === undefined) {
        throw new Error("That bottle stayed in. Try again.");
      }
      progress.unsure = true;
      throw new UndoUnfinished(NOT_SURE);
    }
    const out = heardLate(answer, progress);
    if (out.removed === 0) throw new Error(takenBackWords(out));
    return;
  }
  if (result.data.id !== cellarItemId) {
    throw new Error("A different bottle came back out.");
  }
};

/**
 * H-77: Undo for whatever one add filed. Several bottles go back in one call
 * (`useTakeBack`). When some stayed (opened, logged or moved since) it throws
 * in words that count them.
 */
export const undoFiled = async (
  remove: RemoveFromCellar,
  takeBack: TakeBack,
  filed: ShelvedBottle,
  progress?: UndoProgress,
  undoAdd?: UndoAdd,
): Promise<void> => {
  const { batchId } = filed;
  if (batchId === undefined && filed.cellarItemIds === undefined) {
    return undoFiledBottle(remove, takeBack, filed, progress);
  }
  const answer = await takeOut(takeBack, undoAdd, filed)();
  if (answer === null) {
    if (progress === undefined) throw new Error("Those bottles stayed in.");
    progress.unsure = true;
    throw new UndoUnfinished("Not sure they came back out. Try again.");
  }
  const out = heardLate(answer, progress);
  if (out.kept + out.missing > 0) {
    throw new SomeStayed(outWords(out, batchId));
  }
};
