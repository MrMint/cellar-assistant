import type { Client } from "urql";
import { fromPromise } from "xstate";
import { CloseItemOnboardingMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import type { CloseOnboardingInput } from "./types";

/**
 * F-209: each close still in flight, by onboarding id. Undo on a +1 waits for
 * it before `reopenDraft`, so a close that lands late cannot re-close the
 * draft Undo just put back. An entry leaves the map once it settles.
 */
const pending = new Map<string, Promise<boolean>>();

/**
 * Resolves once no `closeItemOnboarding` for `onboardingId` is in flight from
 * this page. Never rejects: whether the close worked does not matter to Undo,
 * only that it is no longer on its way.
 */
export const closeSettled = async (onboardingId: string): Promise<void> => {
  await pending.get(onboardingId)?.catch(() => false);
};

/** The mutation itself; never throws, answers whether the close took. */
export const sendClose = (
  urqlClient: Pick<Client, "mutation">,
  itemOnboardingId: string,
): Promise<boolean> => {
  const sent = (async () => {
    try {
      const response = await urqlClient
        .mutation(CloseItemOnboardingMutation, {
          onboardingId: itemOnboardingId,
        })
        .toPromise();
      return unwrapResult(response.data?.closeItemOnboarding, "ItemOnboarding")
        .ok;
    } catch {
      return false;
    }
  })();
  pending.set(itemOnboardingId, sent);
  void sent.finally(() => {
    if (pending.get(itemOnboardingId) === sent)
      pending.delete(itemOnboardingId);
  });
  return sent;
};

/**
 * The bottle filed was an item the catalogue already held (the quick-add, or
 * "+1 bottle"), so the onboarding `analyze` opened will never be confirmed:
 * close it as `MATCHED` instead of leaving it `COMPLETED` forever.
 *
 * Bookkeeping only — the bottle is already filed — so it never throws: a
 * failure resolves `false` and the wizard carries on. It is tracked until it
 * settles ({@link closeSettled}), for Undo.
 */
export const closeOnboarding = fromPromise(
  async ({
    input: { urqlClient, itemOnboardingId },
  }: {
    input: CloseOnboardingInput;
  }): Promise<boolean> => sendClose(urqlClient, itemOnboardingId),
);
