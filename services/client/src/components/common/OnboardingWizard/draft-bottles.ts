import {
  CLOSED_ONBOARDING_STATUSES,
  draftBottleId,
  type OnboardingStatus,
} from "@cellar-assistant/contracts/onboarding";
import type { Client } from "urql";
import { unwrapResult } from "@/lib/api/result";
import type { ClosedDraft } from "./actors/types";
import { DraftNowQuery } from "./queries";

/** R-32: how a draft ended, when it has: it has no form to show then. */
export const closedDraft = (
  onboardingId: string,
  now: DraftNow | null,
): ClosedDraft | undefined => {
  if (
    now === null ||
    !(CLOSED_ONBOARDING_STATUSES as readonly string[]).includes(now.status)
  ) {
    return undefined;
  }
  return {
    how: now.status === "DISCARDED" ? "deleted" : "finished",
    bottleId: draftBottleId(onboardingId, now.reopenCount),
  };
};

export type DraftNow = { status: OnboardingStatus; reopenCount: number };

/** The draft as the server has it now; null when it isn't there. */
export const readDraftNow = async (
  client: Client,
  onboardingId: string,
): Promise<DraftNow | null> => {
  const response = await client
    .query(DraftNowQuery, { onboardingId }, { requestPolicy: "network-only" })
    .toPromise();
  const found = unwrapResult(response.data?.itemOnboarding, "ItemOnboarding");
  if (found.ok) {
    return {
      status: found.data.status as OnboardingStatus,
      reopenCount: found.data.reopenCount,
    };
  }
  if (found.error.code === "NOT_FOUND") return null;
  throw new Error("Couldn’t reach the server. Try again when you’re online.");
};

/** Why a bottle wasn't added, in words for the person (L9). */
export const addRefusedWords = (code: string | undefined): string => {
  switch (code) {
    case "CONFLICT":
      return "This draft’s bottle is already in another cellar.";
    case "TRANSPORT":
      return "Couldn’t reach the server. Try again when you’re online.";
    case "NOT_FOUND":
    case "FORBIDDEN":
      return "You can’t add to that cellar. Pick another one.";
    default:
      return "That bottle wasn’t added. Try again in a moment.";
  }
};

/**
 * R-32: the ids of the bottles this draft files, read just before they are
 * filed. The same on a retry and on another device, so neither files a
 * second bottle; after an Undo anywhere they move on, so a page opened before
 * it never puts back the bottle that was taken out.
 */
export const draftBottleIds = async (
  client: Client,
  onboardingId: string,
  quantity: number,
): Promise<string[]> => {
  const now = await readDraftNow(client, onboardingId);
  if (now?.status === "DISCARDED") {
    throw new Error("This draft was deleted. Nothing was added.");
  }
  return Array.from({ length: quantity }, (_, index) =>
    draftBottleId(onboardingId, now?.reopenCount ?? 0, index),
  );
};
