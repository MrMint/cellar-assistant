import type { ResultOf, VariablesOf } from "gql.tada";
import type { RemoveItemFromCellarMutation } from "@/lib/api/cellars";
import type { ReopenDraftMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";

/** urql's `useMutation(RemoveItemFromCellarMutation)` executor, or a stub. */
export type RemoveFromCellar = (
  variables: VariablesOf<typeof RemoveItemFromCellarMutation>,
) => Promise<{ data?: ResultOf<typeof RemoveItemFromCellarMutation> | null }>;

/** urql's `useMutation(ReopenDraftMutation)` executor, or a stub. */
export type ReopenDraft = (
  variables: VariablesOf<typeof ReopenDraftMutation>,
) => Promise<{ data?: ResultOf<typeof ReopenDraftMutation> | null }>;

/** The one bottle a +1 (or a camera shot) just put in a cellar. */
export type FiledBottle = {
  readonly cellarId: string;
  readonly cellarItemId: string;
  /**
   * F-209: the To finish draft this run finished (a resumed `?draft=`), which
   * Undo puts back on To finish. Absent for a fresh capture.
   */
  readonly draftId?: string;
};

/**
 * The bottle this run filed, taken from the machine's context at the moment
 * it lands, so a later run (Snap another) cannot change what Undo names.
 * Nothing when no bottle was kept (catalog only): there is nothing to undo.
 * A run that resumed a draft names it, so Undo reverses the whole finish.
 */
export const filedBottleOf = (context: {
  cellarId?: string | null;
  cellarItemId?: string | null;
  resumed?: boolean;
  itemOnboardingId?: string;
}): FiledBottle | undefined =>
  context.cellarId === undefined ||
  context.cellarId === null ||
  context.cellarItemId === undefined ||
  context.cellarItemId === null
    ? undefined
    : {
        cellarId: context.cellarId,
        cellarItemId: context.cellarItemId,
        ...(context.resumed === true && context.itemOnboardingId !== undefined
          ? { draftId: context.itemOnboardingId }
          : {}),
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
  | { readonly to: "camera" }
  | { readonly to: "href"; readonly href: string } =>
  filed.draftId === undefined
    ? { to: "camera" }
    : { to: "href", href: "/to-finish" };

/**
 * F-209: Undo on a finished draft. The bottle comes out first
 * ({@link undoFiledBottle}), then the draft goes back on To finish
 * (`reopenDraft`). A bottle that stays in leaves the draft finished; a draft
 * that does not come back is an error naming what did happen.
 *
 * A +1 closes its session fire-and-forget (`closeOnboarding`). Undo waits for
 * that close to settle (`closeSettled`, which never rejects) before the
 * reopen, so a close that lands late cannot re-close the draft.
 */
export const undoFinish = async (
  remove: RemoveFromCellar,
  reopen: ReopenDraft,
  filed: FiledBottle,
  closeSettled: (onboardingId: string) => Promise<void> = async () => {},
): Promise<void> => {
  await undoFiledBottle(remove, filed);
  if (filed.draftId === undefined) return;
  await closeSettled(filed.draftId).catch(() => undefined);
  const reopened = unwrapResult(
    (await reopen({ onboardingId: filed.draftId })).data?.reopenDraft,
    "ItemOnboarding",
  );
  if (!reopened.ok) {
    throw new Error(
      `The bottle is out, but the draft did not come back: ${reopened.error.message}`,
    );
  }
};

/**
 * Capture-Place's one-tap Undo on +1: `removeItemFromCellar` for exactly the
 * bottle just filed, and nothing else. A refusal, or an answer naming any
 * other bottle, throws, so the caller never says "taken back" falsely.
 */
export const undoFiledBottle = async (
  remove: RemoveFromCellar,
  filed: FiledBottle,
): Promise<void> => {
  const result = unwrapResult(
    (
      await remove({
        cellarId: filed.cellarId,
        cellarItemId: filed.cellarItemId,
      })
    ).data?.removeItemFromCellar,
    "RemovedCellarItem",
  );
  if (!result.ok) throw new Error(result.error.message);
  if (result.data.id !== filed.cellarItemId) {
    throw new Error("A different bottle came back out.");
  }
};
