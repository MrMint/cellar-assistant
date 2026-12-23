import type { VariablesOf } from "gql.tada";
import type { Client } from "urql";
import { DiscardNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { unwrapResult } from "@/lib/api/result";
import { KeepReadMutation, SaveDraftMutation } from "./queries";

type Start = {
  readonly onboardingId: string;
  readonly input: VariablesOf<typeof KeepReadMutation>["start"];
};

/**
 * LB36: a read nobody answered, put on To finish. The server knows how it
 * ended: one that couldn't be read or asks something lists by itself, and one
 * whose bottle is in is no draft. Asked twice, it is the same draft.
 */
export const keepRead = async (
  client: Client,
  onboardingId: string,
): Promise<void> => {
  const { data } = await client
    .mutation(
      SaveDraftMutation,
      { input: { onboardingId } },
      { fetchOptions: { keepalive: true } },
    )
    .toPromise();
  if (!unwrapResult(data?.saveDraft, "ItemOnboarding").ok) {
    throw new Error("not kept");
  }
};

/**
 * Runs `go` once, when the page is hidden or closed: a phone that ends it
 * later says nothing more. At once when it is hidden already.
 */
export const whenPageGoes = (go: () => void): (() => void) => {
  if (typeof document === "undefined") return () => {};
  const stop = () => {
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", gone);
  };
  const gone = () => {
    stop();
    go();
  };
  const hidden = () => {
    if (document.visibilityState === "hidden") gone();
  };
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", gone);
  hidden();
  return stop;
};

/**
 * `keepRead` for a page on its way out. A save sent in the middle of a read
 * would wait behind it and give up, so the same start goes first: it waits as
 * long as the read does, and reads nothing twice.
 */
const keepAsPageGoes = (client: Client, { onboardingId, input }: Start) =>
  void client
    .mutation(
      KeepReadMutation,
      { onboardingId, start: input, save: { onboardingId } },
      { fetchOptions: { keepalive: true } },
    )
    .toPromise();

/** The most a browser takes from breaking a request off to leaving. */
const LEAVING_MS = 2_000;

/**
 * Watches over one read. `end` says whether the page went meanwhile. A read
 * whose connection was `lost` is watched a little longer: a browser on its way
 * to another address breaks the request off before it says the page goes.
 */
export const watchRead = (
  client: Client,
  start: Start,
): { end: (lost: boolean) => boolean } => {
  let went = false;
  const stop = whenPageGoes(() => {
    went = true;
    keepAsPageGoes(client, start);
  });
  return {
    end: (lost) => {
      if (lost) setTimeout(stop, LEAVING_MS);
      else stop();
      return went;
    },
  };
};

/** The read went on under another id, which is kept instead of this one. */
export const dropRead = (client: Client, onboardingId: string): void =>
  void client
    .mutation(DiscardNeedsDetailsDraftMutation, { onboardingId })
    .toPromise();
