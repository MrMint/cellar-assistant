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

/**
 * The mutation itself; never throws, answers whether the close took.
 *
 * H5-202: `expectedReopenCount` is the session's `reopenCount` as this page
 * knew it when it filed the bottle (0 for a session it started). With it, a
 * close that lands after a `reopenDraft` from anywhere (another tab, a retry)
 * leaves the draft on To finish; the in-page wait above only covers this
 * page's own Undo. Omitted, the close is unconditional, as before.
 */
export const sendClose = (
  urqlClient: Pick<Client, "mutation">,
  itemOnboardingId: string,
  expectedReopenCount?: number,
): Promise<boolean> => {
  const sent = (async () => {
    try {
      const response = await urqlClient
        .mutation(CloseItemOnboardingMutation, {
          onboardingId: itemOnboardingId,
          ...(expectedReopenCount === undefined ? {} : { expectedReopenCount }),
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
    input: { urqlClient, itemOnboardingId, expectedReopenCount },
  }: {
    // H5-202: the machine passes the count once it carries one (hand-off).
    input: CloseOnboardingInput & { readonly expectedReopenCount?: number };
  }): Promise<boolean> =>
    sendClose(urqlClient, itemOnboardingId, expectedReopenCount),
);
