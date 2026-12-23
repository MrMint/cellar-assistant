/**
 * Capture-Camera `add-new` (ADD-39, RA-2): a sure read of something the
 * catalog does not hold lands with one tap, no form. Plain module
 * (`add-new.test.ts`).
 *
 * - {@link isSureNew} is the rule: a photo shot here, a label actually read
 *   at the read's own high confidence, a kind, everything the item needs to
 *   be saved, and no catalog item it could be. Anything less is not "sure",
 *   and goes the way it went before (the draft).
 * - {@link addNew} is the tap: `confirmItemOnboarding` on the photo's own
 *   session, into the cellar the camera's title named when it was shot.
 *   The server creates the item and files the bottle; a refusal throws with
 *   words, so the strip never says Added for a bottle that is not there.
 */
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { waitForItem } from "@/components/common/OnboardingWizard/actors/createItem";
import {
  confirmInputFrom,
  type OnboardingDefaults,
  saveBlocker,
} from "@/components/common/OnboardingWizard/adapter";
import {
  type AddedToCellar,
  addDraftBottles,
} from "@/components/common/OnboardingWizard/draft-batch";
import {
  AddConflict,
  lookBeforeAdding,
  requireNoneIn,
} from "@/components/common/OnboardingWizard/draft-bottles";
import { CONFIDENCE_THRESHOLDS } from "@/constants";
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

/**
 * {@link addNew} into a cellar, `quantity` of them: the item first, then its
 * bottles as one batch, so how many can be put right afterwards (Q1). The
 * server's own filing would put in one bottle and no batch. Asked again it
 * goes on where it stopped: the item is made once and the batch is the same.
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
}): Promise<AddedNew & AddedToCellar> => {
  await requireNoneIn(readsSoon(client), add.onboardingId);
  const made = await addNew({ ...add, cellarId: null });
  const item = { id: made.itemId, type: made.itemType };
  await waitForItem(client, item.id, item.type);
  const added = await addDraftBottles(client, {
    add: await lookBeforeAdding(readsSoon(client), add.onboardingId, {
      itemId: item.id,
    }),
    cellarId,
    item,
    quantity,
  });
  const [cellarItemId] = added.cellarItemIds;
  return {
    ...made,
    ...added,
    ...(cellarItemId === undefined ? {} : { cellarItemId }),
  };
};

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
    };
  } | null;
}>;

export type AddedNew = {
  itemId: string;
  itemType: ApiItemType;
  cellarItemId?: string;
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
      throw new AddConflict(
        "This was already answered somewhere else. Nothing was added.",
      );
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
  };
};
