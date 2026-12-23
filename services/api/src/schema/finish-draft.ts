/**
 * R-402: `confirmItemOnboarding` with `keepPhoto`: one draft of To finish goes
 * in as the ready ones do together, a `CONFIRM_DRAFTS` batch of its own. So
 * its label photo is on the drink and shown by its bottles, a drink the
 * catalog has by now is not made twice, and one Undo takes all of it back.
 *
 * It is one request because the page may be gone right after the tap: saving
 * what the sheet holds and starting the batch may not come apart. Asked again
 * it adds nothing more, for the batch's id is the draft's own
 * (`draftFinishBatchId`).
 */
import {
  BottleBatchJobActorDescriptor,
  CLOSED_ONBOARDING_STATUSES,
  ConflictError,
  type ConfirmOnboardingInput,
  type ConfirmOnboardingResult,
  draftBottleId,
  draftFinishBatchId,
  type ItemOnboardingDto,
  ItemOnboardingActorDescriptor,
  isActorError,
  NotFoundError,
  type SaveDraftFields,
  ValidationError,
  type VintageAnswer,
} from "@cellar-assistant/contracts";
import type { ApiContext } from "../context.ts";

export type FinishedDraft = ConfirmOnboardingResult & {
  /** The batch it went in as: `undoBatch` takes it back. */
  readonly batchId?: string;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The draft's own name, for a caller that typed none (VM-2). */
const ownName = ({
  draftFields,
  displayName,
}: ItemOnboardingDto): string | null => {
  if (draftFields === null) return displayName;
  try {
    const stored: unknown = JSON.parse(draftFields);
    return isObject(stored) && typeof stored.name === "string"
      ? stored.name
      : null;
  } catch {
    return null;
  }
};

/** What `confirm` takes, as `saveDraft` stores it. */
const answersOf = (draft: ItemOnboardingDto, input: ConfirmOnboardingInput) => {
  const { vintage, ...attributes } = input.attributes ?? {};
  const wine = draft.itemType === "WINE" && input.attributes != null;
  const vintageAnswer: VintageAnswer =
    !wine || vintage === undefined
      ? draft.vintageAnswer
      : vintage === null
        ? "NON_VINTAGE"
        : "VINTAGE";
  return {
    fields: {
      name: input.name ?? ownName(draft),
      description: input.description ?? null,
      country: input.country ?? null,
      brandName: input.brandName ?? null,
      attributes: {
        ...attributes,
        ...(vintage == null ? {} : { vintage }),
      },
    } satisfies SaveDraftFields,
    // The tap is on its name.
    confirmedFields: [
      ...new Set([...(input.confirmedFields ?? draft.confirmedFields), "name"]),
    ],
    vintageAnswer,
  };
};

const isClosed = ({ status }: ItemOnboardingDto): boolean =>
  CLOSED_ONBOARDING_STATUSES.some((closed) => closed === status);

export const finishDraft = async (
  context: ApiContext,
  onboardingId: string,
  input: ConfirmOnboardingInput,
): Promise<FinishedDraft> => {
  // The calls are written out whole, with the actor, so that
  // `model-backed-fields.test.ts` can read which they are.
  const before = await context
    .actor(ItemOnboardingActorDescriptor, onboardingId)
    .defaults();
  const batchId = draftFinishBatchId(onboardingId, before.reopenCount);

  const answer = async (
    { quantity, cellarId, reopenCount }: ItemOnboardingDto,
    alreadyFinished: boolean,
  ): Promise<FinishedDraft> => {
    const cellarItemIds =
      cellarId === null
        ? []
        : Array.from({ length: quantity }, (_, n) =>
            draftBottleId(onboardingId, reopenCount, n),
          );
    return {
      onboardingId,
      item: await context
        .actor(BottleBatchJobActorDescriptor, batchId)
        .drinkOf({ draftId: onboardingId }),
      brandId: null,
      cellarItemId: cellarItemIds[0] ?? null,
      cellarItemIds,
      barcode: before.barcode,
      alreadyFinished,
      batchId,
    };
  };

  if (isClosed(before)) {
    const its = await context
      .actor(BottleBatchJobActorDescriptor, batchId)
      .get()
      .catch((error: unknown) => {
        if (isActorError(error) && error.code === "NOT_FOUND") return null;
        throw error;
      });
    return its !== null && (its.drinksDone > 0 || its.status === "RUNNING")
      ? answer(before, true)
      : // Finished some other way: `confirm` says which, and changes nothing.
        context
          .actor(ItemOnboardingActorDescriptor, onboardingId)
          .confirm(input);
  }

  const saved = await context
    .actor(ItemOnboardingActorDescriptor, onboardingId)
    .saveDraft({
      ...answersOf(before, input),
      ...(input.cellarId === undefined ? {} : { cellarId: input.cellarId }),
      ...(input.noCellar == null ? {} : { noCellar: input.noCellar }),
      ...(input.quantity == null ? {} : { quantity: input.quantity }),
    });
  let sent = await context
    .actor(BottleBatchJobActorDescriptor, batchId)
    .start({
      payload: {
        action: "CONFIRM_DRAFTS",
        only: [onboardingId],
        except: null,
        expectedDrinks: 1,
        expectedBottles: saved.cellarId === null ? 0 : saved.quantity,
      },
      call: { page: 0 },
    })
    .catch((error: unknown) => {
      // Not ready, though it was just saved with everything the sheet had.
      if (isActorError(error) && error.reason === "READY_CHANGED") {
        throw new ValidationError(
          `draft ${onboardingId} still needs something`,
        );
      }
      throw error;
    });
  if (sent.drinksDone === 0 && sent.status !== "RUNNING") {
    // Refused when it was first asked for; it may be put right since.
    sent = await context
      .actor(BottleBatchJobActorDescriptor, batchId)
      .resume({ retryFailed: true });
  }
  if (sent.drinksDone > 0 || sent.status === "RUNNING") {
    return answer(saved, false);
  }
  const { entries } = await context
    .actor(BottleBatchJobActorDescriptor, batchId)
    .entries({ page: { first: 1, after: null } });
  switch (entries[0]?.node.code) {
    case "ALREADY_THERE":
      return context
        .actor(ItemOnboardingActorDescriptor, onboardingId)
        .confirm(input);
    case "NOT_READY":
      throw new ValidationError(`draft ${onboardingId} still needs something`);
    case "NOT_FOUND":
    case "CELLAR_GONE":
      throw new NotFoundError(`draft ${onboardingId} has nowhere to go`);
    default:
      throw new ConflictError(`draft ${onboardingId} was not added`);
  }
};
