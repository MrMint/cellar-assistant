/**
 * MC-whichone's answer, as writes in a fixed order (L66): file the
 * bottles (as many as the draft counts, H-86) in one batch, then close the
 * session with `resolveItemOnboardingCandidate`. Plain module (`file-candidate.test.ts`).
 *
 * The client never chooses whose cellar or which session: the cellar is the
 * session's own (or the one the person picked on the camera's title, from
 * their own addable cellars), the item must be one of the session's
 * candidates, and the server refuses anything else (owner-only; a
 * non-candidate is a `ValidationError`). A refusal throws with words for the
 * person, so a sheet never reports an add that did not happen.
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { AddedToCellar } from "@/components/common/OnboardingWizard/draft-batch";
import type { watchAdd } from "@/components/common/OnboardingWizard/keep-left-read";
import type { AddBottlesInput } from "@/lib/api/batch";

export type CandidateItem = { id: string; type: ApiItemType; name: string };

type Typename = { __typename: string; code?: string };

export type ResolveCandidate = (variables: {
  onboardingId: string;
  itemId: string | null;
}) => Promise<{
  data?: { resolveItemOnboardingCandidate: Typename } | null;
}>;

export type FiledCandidate = {
  item: CandidateItem;
  /** The bottle filed, when a cellar was given: the first of several. */
  cellarItemId?: string;
  /** H-86: every bottle filed, when there was more than one. */
  cellarItemIds?: string[];
  /** Q1: the batch they went in as, and how many that was. */
  batchId?: string;
  count?: number;
};

/** L9: never the server's own message, which names ids. */
const refusal = (result: Typename | null | undefined, filed = 0): string => {
  switch (result?.__typename) {
    case "NotFoundError":
    case "ForbiddenError":
      return "That draft or cellar isn't yours.";
    case "ValidationError":
    case "ConflictError":
      return filed === 0
        ? "This was already answered somewhere else. Nothing was added."
        : `This was already answered somewhere else, and ${filed === 1 ? "the bottle you added is" : `the ${filed} you added are`} in the cellar too.`;
    default:
      return "That answer wasn't saved. Try again.";
  }
};

/**
 * Add one of the session's candidates: its `quantity` of bottles first (into
 * `cellarId`, when there is one), then the answer. `add` looks at what the
 * draft has in first (`lookBeforeAdding`), so none is filed twice.
 * `candidates` is the list the sheet
 * showed; anything else is refused here before any write.
 */
export const fileCandidate = async ({
  add,
  resolve,
  onboardingId,
  cellarId,
  item,
  candidates,
  quantity = 1,
  watch,
}: {
  /**
   * WM-1: asked with no cellar too (null: nothing is added), since another
   * drink's bottles stop that as well.
   */
  add: (
    cellarId: string | null,
    quantity: number,
    onSend?: (input: AddBottlesInput) => void,
  ) => Promise<AddedToCellar>;
  resolve: ResolveCandidate;
  onboardingId: string;
  cellarId: string | null;
  item: CandidateItem;
  candidates: readonly CandidateItem[];
  quantity?: number;
  /** R-457: answers the draft for a page that goes before it has. */
  watch?: (input: AddBottlesInput) => ReturnType<typeof watchAdd>;
}): Promise<FiledCandidate> => {
  if (!candidates.some((candidate) => candidate.id === item.id)) {
    throw new Error("That isn't one of the bottles the label looked like.");
  }
  let watching: ReturnType<typeof watchAdd> | undefined;
  let lost = true;
  let added: AddedToCellar;
  try {
    added = await add(cellarId, cellarId === null ? 0 : quantity, (input) => {
      watching = watch?.(input);
    });
    if (!((await watching?.settled()) ?? false)) {
      const answered = (await resolve({ onboardingId, itemId: item.id })).data
        ?.resolveItemOnboardingCandidate;
      if (answered?.__typename !== "ItemOnboardingCandidateResolution") {
        throw new Error(refusal(answered, added.count));
      }
    }
    lost = false;
  } finally {
    watching?.end(lost);
  }
  const { cellarItemIds: filed, batchId, count } = added;
  const [cellarItemId] = filed;
  return {
    item,
    ...(cellarItemId === undefined ? {} : { cellarItemId }),
    ...(filed.length > 1 ? { cellarItemIds: [...filed] } : {}),
    ...(batchId === undefined ? {} : { batchId }),
    ...(count === 0 ? {} : { count }),
  };
};

/** None of these: the candidates go, and the draft is finished by hand. */
export const answerNone = async ({
  resolve,
  onboardingId,
}: {
  resolve: ResolveCandidate;
  onboardingId: string;
}): Promise<void> => {
  const answered = (await resolve({ onboardingId, itemId: null })).data
    ?.resolveItemOnboardingCandidate;
  if (answered?.__typename !== "ItemOnboardingCandidateResolution") {
    throw new Error(refusal(answered));
  }
};
