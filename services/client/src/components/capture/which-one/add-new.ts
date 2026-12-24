/**
 * Capture-Camera `add-new` (ADD-39, RA-2): a sure read of something the
 * catalog does not hold lands with one tap, no form. Plain module
 * (`add-new.test.ts`).
 *
 * - {@link isSureNew} is the rule: a photo shot here, a label actually read
 *   at the read's own high confidence, a kind, everything the item needs to
 *   be saved, and no catalog item it could be. Anything less is not "sure",
 *   and goes the way it went before (the draft).
 * - {@link addNewBottles} is the tap, into the cellar the camera's title named
 *   when it was shot, and {@link addNew} with none: `confirmItemOnboarding` on
 *   the photo's own session.
 *   The server creates the item and files the bottle; a refusal throws with
 *   words, so the strip never says Added for a bottle that is not there.
 */
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  confirmInputFrom,
  type OnboardingDefaults,
  saveBlocker,
} from "@/components/common/OnboardingWizard/adapter";
import type { AddedToCellar } from "@/components/common/OnboardingWizard/draft-batch";
import {
  AddConflict,
  addRefused,
  batchBottleIds,
  finishBatchId,
  readDraftNow,
  readFinishBatch,
  throwIfClosed,
  UNREACHED,
} from "@/components/common/OnboardingWizard/draft-bottles";
import {
  draftInputFrom,
  type SaveDraftArgs,
  saveOnboardingDraft,
  vintageAnswerFor,
} from "@/components/common/OnboardingWizard/draft-save";
import { findBottle } from "@/components/common/OnboardingWizard/finished-draft";
import type {
  ChosenDraft,
  SaveDraft,
} from "@/components/common/OnboardingWizard/undo-file";
import { NON_VINTAGE } from "@/components/item-api/itemFormRules";
import { CONFIDENCE_THRESHOLDS } from "@/constants";
import { type BatchResult, confirmDrafts, resumeBatch } from "@/lib/api/batch";
import { isShort } from "./add-batch";
import { answerNone, type ResolveCandidate } from "./file-candidate";
import { readsSoon } from "./read-soon";

export const isSureNew = ({
  shotHere,
  labelSent,
  confidence,
  unknownKind,
  hasCatalogMatch,
  itemType,
  defaults,
}: {
  /** Shot on this camera, this visit (not a reopened draft). */
  shotHere: boolean;
  labelSent: boolean;
  confidence: number | undefined;
  unknownKind: boolean;
  /** The catalog lookup found something it could be. */
  hasCatalogMatch: boolean;
  itemType: ApiItemType;
  defaults: OnboardingDefaults | undefined;
}): boolean =>
  shotHere &&
  labelSent &&
  !unknownKind &&
  !hasCatalogMatch &&
  defaults !== undefined &&
  (confidence ?? 0) >= CONFIDENCE_THRESHOLDS.HIGH &&
  saveBlocker(itemType, defaults.values) === null;

/** Another batch of theirs is still going: asked again this often, then not. */
const TURNS = 3;
const TURN_MS = 700;

const ANSWERED = "This was already answered somewhere else. Nothing was added.";

/** What {@link addNewBottles} put in. */
export type AddedNewBottles = AddedToCellar & {
  itemType: ApiItemType;
  /** Absent when it couldn't be read, though the bottles are in or owed. */
  itemId?: string;
  cellarItemId?: string;
  /** What Undo puts back, where the tap answered more than the name. */
  chosen?: ChosenDraft;
};

/** A wine that names no year is made with none, which is an answer to save. */
const withYearAnswered = (
  itemType: ApiItemType,
  values: OnboardingDefaults["values"],
): OnboardingDefaults["values"] =>
  itemType === "WINE" && vintageAnswerFor(itemType, values) === "UNANSWERED"
    ? {
        ...values,
        attributes: { ...values.attributes, vintage: NON_VINTAGE },
      }
    : values;

/** The draft finished as its batch, once no other one of theirs is going. */
const finishAsBatch = async (
  client: Client,
  input: Parameters<typeof confirmDrafts>[1],
): Promise<BatchResult> => {
  const start = async (): Promise<BatchResult> => {
    const result = await confirmDrafts(client, input);
    // One an earlier tap began, and that broke off, goes on.
    return result.ok && isShort(result.data)
      ? resumeBatch(client, input.batchId, true)
      : result;
  };
  for (let turn = 1; ; turn += 1) {
    const result = await start();
    if (
      result.ok ||
      result.error.reason !== "BATCH_RUNNING" ||
      turn === TURNS
    ) {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, TURN_MS));
  }
};

/** What {@link finishDraft} needs of an open draft: all its form holds. */
export type FinishedDraft = Omit<
  SaveDraftArgs,
  "save" | "onConflict" | "cellarId" | "quantity" | "noCellar" | "keepKind"
> & { cellarId: string; quantity: number };

/**
 * An open draft and its bottles, into a cellar (R-343, R-397): every way of
 * adding a new drink with bottles goes through here. The draft is saved as the
 * tap says, then finished as a batch of one: from its first answer the server
 * owes the drink and every bottle, whatever becomes of this page. Before it,
 * the draft waits on To finish with its number. How many can be put right
 * afterwards (Q1), and one Undo takes it all back.
 *
 * What the batch can't take is the confirm's to add or to refuse in words. It
 * owes the same bottles under the same ids, only with no batch.
 *
 * Asked again it adds nothing more: the batch's id is the draft's own, and one
 * that landed is answered as it stands.
 */
export const finishDraft = async ({
  client,
  save,
  confirm,
  draft,
  decline,
  finish = { ours: true },
  onSaved,
}: {
  client: Client;
  save: SaveDraft;
  confirm: ConfirmOnboarding;
  draft: FinishedDraft;
  /**
   * They said no to a drink the catalog has: this is not that one, whatever
   * its name (LB20), and says it here.
   */
  decline?: ResolveCandidate;
  /**
   * VE-9: `ours` turns true once a finish sent here went through or lost its
   * answer. Found finished without that, somebody else did it, and it throws.
   */
  finish?: { ours: boolean };
  /** The server has all of it now: the bottles go in, or the draft waits. */
  onSaved?: () => void;
}): Promise<AddedNewBottles> => {
  const { onboardingId, cellarId, quantity } = draft;
  const itemType = draft.type;
  const reads = readsSoon(client);
  const answer = async (
    batchId: string | undefined,
    count: number,
    ids: readonly string[],
  ): Promise<AddedNewBottles> => {
    // They are in: that the drink can't be read is no reason to say otherwise.
    const find = async ([first]: readonly string[]) =>
      first === undefined
        ? null
        : await findBottle(reads, first).catch(() => null);
    let cellarItemIds = ids;
    let placed = await find(ids);
    if (placed === null && batchId !== undefined) {
      // One refused halfway went in under other ids when it went on.
      const its = await batchBottleIds(reads, batchId).catch(() => []);
      if (its.length > 0 && its[0] !== ids[0]) {
        cellarItemIds = its;
        placed = await find(its);
      }
    }
    const [cellarItemId] = cellarItemIds;
    return {
      ...(batchId === undefined ? {} : { batchId }),
      count,
      cellarItemIds,
      itemType: placed?.item.type ?? itemType,
      ...(placed === null ? {} : { itemId: placed.item.id }),
      ...(cellarItemId === undefined ? {} : { cellarItemId }),
    };
  };

  // Asked first, as the save answers it for a draft that has look-alikes. One
  // with none stored can't say no to any, and only its confirm makes it new.
  const isSaidNew =
    decline === undefined ||
    (await answerNone({ resolve: decline, onboardingId }).then(
      () => true,
      () => false,
    ));

  const values = withYearAnswered(itemType, draft.values);
  let closed = false;
  let reopenCount: number;
  try {
    ({ reopenCount } = await saveOnboardingDraft({
      ...draft,
      // The tap is on its name.
      touched: new Set([...draft.touched, "name"]),
      values,
      save,
      onConflict: async () => {
        if (!finish.ours) await throwIfClosed(reads, onboardingId);
        closed = true;
      },
    }));
  } catch (refused) {
    if (!closed) throw refused;
    // Finished: by this same tap, whose answer was lost, or some other way.
    const now = await readDraftNow(reads, onboardingId);
    if (now === null) throw new AddConflict(ANSWERED);
    const held = await readFinishBatch(reads, onboardingId, now.reopenCount);
    const ids = bottleIdsOf(onboardingId, now.reopenCount, now.quantity);
    if (held !== null) {
      return answer(
        held.id,
        held.count || now.quantity,
        held.bottleIds.length > 0 ? held.bottleIds : ids,
      );
    }
    const byConfirm = await answer(undefined, now.quantity, ids);
    if (byConfirm.itemId === undefined) throw new AddConflict(ANSWERED);
    return byConfirm;
  }
  onSaved?.();

  const batchId = finishBatchId(onboardingId, reopenCount);
  const result = isSaidNew
    ? await finishAsBatch(client, {
        batchId,
        only: [onboardingId],
        expectedDrinks: 1,
        expectedBottles: quantity,
      })
    : null;
  if (result?.ok === false && result.error.code === "TRANSPORT") {
    finish.ours = true;
    throw addRefused("TRANSPORT");
  }
  if (
    result?.ok === true &&
    (result.data.bottlesDone > 0 || result.data.status === "RUNNING")
  ) {
    finish.ours = true;
    return answer(
      batchId,
      result.data.bottlesDone || quantity,
      bottleIdsOf(onboardingId, reopenCount, quantity),
    );
  }
  const { cellarItemIds, ...made } = await addNew({
    confirm: async (variables) => {
      const said = await confirm(variables);
      const typename = said.data?.confirmItemOnboarding.__typename;
      if (typename === undefined || typename === "ConfirmedItemOnboarding") {
        finish.ours = true;
      }
      return said;
    },
    onboardingId,
    itemType,
    defaults: { values, brandName: draft.brandName },
    cellarId,
  });
  return {
    ...made,
    count: quantity,
    cellarItemIds:
      cellarItemIds ??
      (made.cellarItemId === undefined ? [] : [made.cellarItemId]),
  };
};

/** {@link addNew} into a cellar, `quantity` of them (R-343). */
export const addNewBottles = async ({
  client,
  save,
  confirm,
  onboardingId,
  itemType,
  defaults,
  cellarId,
  quantity,
  noneOfThese = false,
}: Omit<Parameters<typeof addNew>[0], "cellarId" | "defaults"> & {
  client: Client;
  save: SaveDraft;
  defaults: OnboardingDefaults;
  cellarId: string;
  quantity: number;
  /** The look-alike it was asked about is not it. */
  noneOfThese?: boolean;
}): Promise<AddedNewBottles> => {
  const draft: FinishedDraft = {
    type: itemType,
    onboardingId,
    cellarId,
    values: defaults.values,
    brandName: defaults.brandName,
    guessed: [],
    touched: new Set(["name"]),
    quantity,
    noneOfThese,
  };
  const added = await finishDraft({ client, save, confirm, draft });
  return withYearAnswered(itemType, defaults.values) === defaults.values
    ? added
    : { ...added, chosen: { input: draftInputFrom(draft), typed: false } };
};

/** The bottles a finished draft goes in as, in the server's order. */
const bottleIdsOf = (
  onboardingId: string,
  reopenCount: number,
  quantity: number,
): string[] =>
  Array.from({ length: quantity }, (_, n) =>
    draftBottleId(onboardingId, reopenCount, n),
  );

type Typename = { __typename: string; message?: string };

export type ConfirmOnboarding = (variables: {
  onboardingId: string;
  input: Omit<ReturnType<typeof confirmInputFrom>, "cellarId"> & {
    cellarId: string | null;
  };
}) => Promise<{
  data?: {
    confirmItemOnboarding: Typename & {
      itemId?: string;
      itemType?: ApiItemType;
      cellarItemId?: string | null;
      cellarItemIds?: readonly string[] | null;
    };
  } | null;
}>;

export type AddedNew = {
  itemId: string;
  itemType: ApiItemType;
  cellarItemId?: string;
  /** Every bottle filed, when there was more than one. */
  cellarItemIds?: readonly string[];
};

/**
 * `Add new`: create the read item from its own session and file it into
 * `cellarId` (null: catalogued, no bottle). Never another session's, never a
 * cellar the camera did not show.
 */
export const addNew = async ({
  confirm,
  onboardingId,
  itemType,
  defaults,
  cellarId,
}: {
  confirm: ConfirmOnboarding;
  onboardingId: string;
  itemType: ApiItemType;
  defaults: Pick<OnboardingDefaults, "values" | "brandName">;
  cellarId: string | null;
}): Promise<AddedNew> => {
  const result = (
    await confirm({
      onboardingId,
      input: {
        ...confirmInputFrom(itemType, defaults.values, defaults.brandName),
        cellarId,
      },
    })
  ).data?.confirmItemOnboarding;
  if (
    result?.__typename !== "ConfirmedItemOnboarding" ||
    result.itemId === undefined
  ) {
    if (result?.__typename === "ConflictError") {
      throw new AddConflict(ANSWERED);
    }
    throw new Error(
      result?.__typename === "NotFoundError" ||
        result?.__typename === "ForbiddenError"
        ? "That draft or cellar isn't yours."
        : result?.__typename === "ValidationError"
          ? "Some details can't be saved as they are. Check them and try again."
          : (result?.message ?? UNREACHED),
    );
  }
  return {
    itemId: result.itemId,
    itemType: result.itemType ?? itemType,
    ...(result.cellarItemId ? { cellarItemId: result.cellarItemId } : {}),
    ...((result.cellarItemIds?.length ?? 0) > 1
      ? { cellarItemIds: result.cellarItemIds ?? [] }
      : {}),
  };
};
