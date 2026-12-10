/**
 * MC-whichone's answer, as two writes in a fixed order (L66): file the
 * bottle with `addItemToCellar`, then close the session with
 * `resolveItemOnboardingCandidate`. Plain module (`file-candidate.test.ts`).
 *
 * The client never chooses whose cellar or which session: the cellar is the
 * session's own (or the one the person picked on the camera's title, from
 * their own addable cellars), the item must be one of the session's
 * candidates, and the server refuses anything else (owner-only; a
 * non-candidate is a `ValidationError`). A refusal throws with words for the
 * person, so a sheet never reports an add that did not happen.
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";

export type CandidateItem = { id: string; type: ApiItemType; name: string };

type Typename = { __typename: string; message?: string; code?: string };

export type AddBottle = (variables: {
  cellarId: string;
  input: { item: { id: string; type: ApiItemType }; cellarItemId: string };
}) => Promise<{
  data?: { addItemToCellar: Typename & { id?: string } } | null;
}>;

export type ResolveCandidate = (variables: {
  onboardingId: string;
  itemId: string | null;
}) => Promise<{
  data?: { resolveItemOnboardingCandidate: Typename } | null;
}>;

export type FiledCandidate = {
  item: CandidateItem;
  /** The bottle filed, when a cellar was given. */
  cellarItemId?: string;
};

const refusal = (result: Typename | undefined, fallback: string): string =>
  result?.__typename === "NotFoundError" ||
  result?.__typename === "ForbiddenError"
    ? "That draft or cellar isn't yours."
    : (result?.message ?? fallback);

/**
 * Add one of the session's candidates: the bottle first (into `cellarId`,
 * when there is one), then the answer. `candidates` is the list the sheet
 * showed; anything else is refused here before any write.
 */
export const fileCandidate = async ({
  add,
  resolve,
  onboardingId,
  cellarId,
  item,
  candidates,
  mintId = () => crypto.randomUUID(),
}: {
  add: AddBottle;
  resolve: ResolveCandidate;
  onboardingId: string;
  cellarId: string | null;
  item: CandidateItem;
  candidates: readonly CandidateItem[];
  mintId?: () => string;
}): Promise<FiledCandidate> => {
  if (!candidates.some((candidate) => candidate.id === item.id)) {
    throw new Error("That isn't one of the bottles the label looked like.");
  }
  let cellarItemId: string | undefined;
  if (cellarId !== null) {
    const minted = mintId();
    const added = (
      await add({
        cellarId,
        input: { item: { id: item.id, type: item.type }, cellarItemId: minted },
      })
    ).data?.addItemToCellar;
    if (added?.__typename !== "CellarItem") {
      throw new Error(refusal(added, "The bottle couldn't be added."));
    }
    cellarItemId = added.id ?? minted;
  }
  const answered = (await resolve({ onboardingId, itemId: item.id })).data
    ?.resolveItemOnboardingCandidate;
  if (answered?.__typename !== "ItemOnboardingCandidateResolution") {
    throw new Error(refusal(answered, "That answer wasn't saved."));
  }
  return cellarItemId === undefined ? { item } : { item, cellarItemId };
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
    throw new Error(refusal(answered, "That answer wasn't saved."));
  }
};
