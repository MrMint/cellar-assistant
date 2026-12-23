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
  addRefusedWords,
  batchBottleIds,
  finishBatchId,
  readDraftNow,
  readFinishBatch,
} from "@/components/common/OnboardingWizard/draft-bottles";
import {
  draftInputFrom,
  saveOnboardingDraft,
  vintageAnswerFor,
} from "@/components/common/OnboardingWizard/draft-save";
import { findBottle } from "@/components/common/OnboardingWizard/finished-draft";
import { SaveDraftMutation } from "@/components/common/OnboardingWizard/queries";
import type { ChosenDraft } from "@/components/common/OnboardingWizard/undo-file";
import { NON_VINTAGE } from "@/components/item-api/itemFormRules";
import { CONFIDENCE_THRESHOLDS } from "@/constants";
import { type BatchResult, confirmDrafts, resumeBatch } from "@/lib/api/batch";
import { isShort } from "./add-batch";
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

/**
 * {@link addNew} into a cellar, `quantity` of them (R-343). The draft is saved
 * as the tap says, then finished as a batch of one: from its first answer the
 * server owes the drink and every bottle, whatever becomes of this page. How
 * many can be put right afterwards (Q1), and one Undo takes it all back.
 *
 * Asked again it adds nothing more: the batch's id is the draft's own, and one
 * that landed is answered as it stands.
 */
export const addNewBottles = async ({
  client,
  quantity,
  cellarId,
  ...add
}: Omit<Parameters<typeof addNew>[0], "cellarId"> & {
  client: Client;
  cellarId: string;
  quantity: number;
}): Promise<AddedNewBottles> => {
  const { onboardingId, itemType, defaults } = add;
  const reads = readsSoon(client);
  const answer = async (
    batchId: string,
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
    if (placed === null) {
      // One refused halfway went in under other ids when it went on.
      const its = await batchBottleIds(reads, batchId).catch(() => []);
      if (its.length > 0 && its[0] !== ids[0]) {
        cellarItemIds = its;
        placed = await find(its);
      }
    }
    const [cellarItemId] = cellarItemIds;
    return {
      batchId,
      count,
      cellarItemIds,
      itemType: placed?.item.type ?? itemType,
      ...(placed === null ? {} : { itemId: placed.item.id }),
      ...(cellarItemId === undefined ? {} : { cellarItemId }),
    };
  };

  const asRead = {
    type: itemType,
    onboardingId,
    cellarId,
    brandName: defaults.brandName,
    guessed: [],
    // The tap is on its name.
    touched: new Set(["name"]),
    quantity,
  };
  const values = withYearAnswered(itemType, defaults.values);
  let closed = false;
  let reopenCount: number;
  try {
    ({ reopenCount } = await saveOnboardingDraft({
      ...asRead,
      values,
      save: (variables) =>
        client.mutation(SaveDraftMutation, variables).toPromise(),
      onConflict: async () => {
        closed = true;
      },
    }));
  } catch (refused) {
    if (!closed) throw refused;
    // Finished: by this same tap, whose answer was lost, or some other way.
    const now = await readDraftNow(reads, onboardingId);
    const held =
      now === null
        ? null
        : await readFinishBatch(reads, onboardingId, now.reopenCount);
    if (now === null || held === null) throw new AddConflict(ANSWERED);
    return answer(
      held.id,
      held.count || now.quantity,
      held.bottleIds.length > 0
        ? held.bottleIds
        : bottleIdsOf(onboardingId, now.reopenCount, now.quantity),
    );
  }

  const batchId = finishBatchId(onboardingId, reopenCount);
  const result = await finishAsBatch(client, {
    batchId,
    only: [onboardingId],
    expectedDrinks: 1,
    expectedBottles: quantity,
  });
  if (!result.ok && result.error.reason === "BATCH_RUNNING") {
    // A long one: the confirm owes them as well, only with no batch.
    const { cellarItemIds = [], ...made } = await addNew({ ...add, cellarId });
    return { ...made, count: quantity, cellarItemIds };
  }
  if (!result.ok && result.error.code !== "CONFLICT") {
    throw addRefused(result.error.code);
  }
  if (
    !result.ok ||
    (result.data.bottlesDone === 0 && result.data.status !== "RUNNING")
  ) {
    throw new AddConflict(addRefusedWords(undefined));
  }
  const added = await answer(
    batchId,
    result.data.bottlesDone || quantity,
    bottleIdsOf(onboardingId, reopenCount, quantity),
  );
  return values === defaults.values
    ? added
    : {
        ...added,
        chosen: {
          input: draftInputFrom({ ...asRead, values: defaults.values }),
          typed: false,
        },
      };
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
  defaults: OnboardingDefaults;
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
        : (result?.message ?? "It wasn't added."),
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
