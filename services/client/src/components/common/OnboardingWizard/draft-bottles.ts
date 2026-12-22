import {
  CLOSED_ONBOARDING_STATUSES,
  draftBottleId,
  type OnboardingStatus,
} from "@cellar-assistant/contracts/onboarding";
import type { Client } from "urql";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { unwrapResult } from "@/lib/api/result";
import type { ClosedDraft } from "./actors/types";
import { DraftNowQuery } from "./queries";

export const UNREACHED =
  "Couldn’t reach the server. Try again when you’re online.";

/** R-32: how a draft ended, when it has: it has no form to show then. */
export const closedDraft = (
  onboardingId: string,
  now: Pick<DraftNow, "status"> | null,
): ClosedDraft | undefined => {
  if (
    now === null ||
    !(CLOSED_ONBOARDING_STATUSES as readonly string[]).includes(now.status)
  ) {
    return undefined;
  }
  return {
    how: now.status === "DISCARDED" ? "deleted" : "finished",
    onboardingId,
  };
};

export type DraftNow = {
  status: OnboardingStatus;
  reopenCount: number;
  itemType: ApiItemType;
  displayName: string | null;
  cellarId: string | null;
  /** VH-11: "Don't add to a cellar", chosen. */
  noCellar: boolean;
  quantity: number;
  frontLabelImageId: string | null;
  updatedAt: string;
};

/** The draft as the server has it now; null when it isn't there. */
export const readDraftNow = async (
  client: Client,
  onboardingId: string,
): Promise<DraftNow | null> => {
  const response = await client
    .query(DraftNowQuery, { onboardingId }, { requestPolicy: "network-only" })
    .toPromise();
  const found = unwrapResult(response.data?.itemOnboarding, "ItemOnboarding");
  if (found.ok) return found.data;
  if (found.error.code === "NOT_FOUND") return null;
  throw new Error(UNREACHED);
};

/** VN-1: a look at the draft: as it was, changed (and followed), or ended. */
export type Looked = "same" | "changed" | ClosedDraft;

/** `work`'s answer, or undefined when it failed or took longer than `ms`. */
export const within = <T>(
  work: Promise<T>,
  ms: number,
): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  return Promise.race([work.catch(() => undefined), late]).finally(() =>
    clearTimeout(timer),
  );
};

/** VE-9: it ended somewhere else, so nothing here was saved or added. */
export class DraftClosedError extends Error {
  readonly closed: ClosedDraft;
  constructor(closed: ClosedDraft) {
    super(
      closed.how === "deleted"
        ? "This draft was deleted. Nothing was added."
        : "This draft is already finished.",
    );
    this.closed = closed;
  }
}

/**
 * A draft refused as closed, asked what happened to it: throws
 * {@link DraftClosedError} when it has ended. Returns when it hasn't, or
 * when nobody can say, and the caller's own words stand.
 */
export const throwIfClosed = async (
  client: Client,
  onboardingId: string,
): Promise<void> => {
  const now = await readDraftNow(client, onboardingId).catch(() => null);
  const closed = closedDraft(onboardingId, now);
  if (closed !== undefined) throw new DraftClosedError(closed);
};

/** R-47: the cellar was refused, not the bottle: another one may take it. */
export class CellarRefused extends Error {}

/** A bottle that wasn't added, as the error its screen shows. */
export const addRefused = (code: string | undefined): Error =>
  code === "NOT_FOUND" || code === "FORBIDDEN"
    ? new CellarRefused(addRefusedWords(code))
    : new Error(addRefusedWords(code));

/** Why a bottle wasn't added, in words for the person (L9). */
export const addRefusedWords = (code: string | undefined): string => {
  switch (code) {
    case "CONFLICT":
      return "This draft’s bottle is already in another cellar.";
    case "TRANSPORT":
      return UNREACHED;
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
  /**
   * VE-9: a catalogue match finishes the draft only after its bottles land,
   * so one finished already was finished elsewhere: nothing is filed.
   */
  isMatch = false,
): Promise<string[]> => {
  const now = await readDraftNow(client, onboardingId);
  const closed = closedDraft(onboardingId, now);
  if (closed !== undefined && (isMatch || closed.how === "deleted")) {
    throw new DraftClosedError(closed);
  }
  return Array.from({ length: quantity }, (_, index) =>
    draftBottleId(onboardingId, now?.reopenCount ?? 0, index),
  );
};
