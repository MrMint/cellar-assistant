/**
 * MC-whichone's answer, as writes in a fixed order (L66): file the
 * bottle (as many as the draft counts, H-86) with `addItemToCellar`, then close the session with
 * `resolveItemOnboardingCandidate`. Plain module (`file-candidate.test.ts`).
 *
 * The client never chooses whose cellar or which session: the cellar is the
 * session's own (or the one the person picked on the camera's title, from
 * their own addable cellars), the item must be one of the session's
 * candidates, and the server refuses anything else (owner-only; a
 * non-candidate is a `ValidationError`). A refusal throws with words for the
 * person, so a sheet never reports an add that did not happen.
 */
import { chunk } from "@/components/capture/import/plan";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { addRefused } from "@/components/common/OnboardingWizard/draft-bottles";

/** Adds in flight together, for a draft that lands as many. */
const AT_ONCE = 6;

export type CandidateItem = { id: string; type: ApiItemType; name: string };

type Typename = { __typename: string; code?: string };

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
  /** The bottle filed, when a cellar was given: the first of several. */
  cellarItemId?: string;
  /** H-86: every bottle filed, when there was more than one. */
  cellarItemIds?: string[];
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
 * `cellarId`, when there is one), then the answer. `bottleIds` names them,
 * the same on a retry or another device (`draftBottleIds`), so none is filed
 * twice. `candidates` is the list the sheet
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
  bottleIds,
}: {
  add: AddBottle;
  resolve: ResolveCandidate;
  onboardingId: string;
  cellarId: string | null;
  item: CandidateItem;
  candidates: readonly CandidateItem[];
  quantity?: number;
  bottleIds: (count: number) => Promise<readonly string[]>;
}): Promise<FiledCandidate> => {
  if (!candidates.some((candidate) => candidate.id === item.id)) {
    throw new Error("That isn't one of the bottles the label looked like.");
  }
  const file = async (cellarId: string, minted: string) => {
    const added = (
      await add({
        cellarId,
        input: { item: { id: item.id, type: item.type }, cellarItemId: minted },
      })
    ).data?.addItemToCellar;
    if (added?.__typename !== "CellarItem") {
      throw addRefused(
        added === undefined || added === null
          ? "TRANSPORT"
          : added.__typename === "ForbiddenError"
            ? "FORBIDDEN"
            : added.code,
      );
    }
    return added.id ?? minted;
  };
  const filed: string[] = [];
  // WM-1: asked with no cellar too: another drink's bottles stop that as well.
  const ids = await bottleIds(cellarId === null ? 0 : quantity);
  if (cellarId !== null) {
    for (const some of chunk(ids, AT_ONCE)) {
      filed.push(...(await Promise.all(some.map((id) => file(cellarId, id)))));
    }
  }
  const answered = (await resolve({ onboardingId, itemId: item.id })).data
    ?.resolveItemOnboardingCandidate;
  if (answered?.__typename !== "ItemOnboardingCandidateResolution") {
    throw new Error(refusal(answered, filed.length));
  }
  const [cellarItemId] = filed;
  return {
    item,
    ...(cellarItemId === undefined ? {} : { cellarItemId }),
    ...(filed.length > 1 ? { cellarItemIds: filed } : {}),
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
