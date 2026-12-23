/**
 * Capture-Camera `reading` offline (ADD-53): with no connection the shutter
 * stays live. Each label shot waits on the strip (`Waiting to send ·
 * Offline`, `4 waiting`) with the kind and cellar the camera showed when it
 * was shot, and is sent, one at a time, once the connection is back. Plain
 * module (`offline-queue.test.ts`).
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { ShotFacts } from "@/components/common/OnboardingWizard/actors/types";
import type { StripEntry } from "./strip";

/** What the shutter handed over. */
export type Shot = {
  frontLabelDataUrl?: string;
  existingItemId?: string;
  barcode?: unknown;
};

/**
 * A shot waits when the browser says it is offline and the shot is a label
 * photo to read. A barcode or a picked catalog item is not queued: it is not
 * a read, and its own step says when it cannot reach the server.
 */
export const shouldWait = (online: boolean, shot: Shot): boolean =>
  !online &&
  shot.frontLabelDataUrl !== undefined &&
  shot.existingItemId === undefined &&
  shot.barcode === undefined;

export type Waiting = StripEntry & {
  status: "waiting";
  photo: string;
  /** The cellar the camera's title named at the shutter; absent: none. */
  cellarId?: string;
  /** p-camera-1: none, because the person picked that (not a refused one). */
  noCellar?: boolean;
  /** p-camera-2: the failed photo this shot was retaken for. */
  replaces?: string;
  /** C11: where and when it was shot, not where it is sent. */
  shot?: ShotFacts;
};

let next = 0;

/** The strip entry for a shot that waits, its kind and cellar fixed now. */
export const waitingEntry = ({
  photo,
  itemType,
  cellarId,
  noCellar = false,
  replaces,
  shot,
}: {
  photo: string;
  itemType: ApiItemType | undefined;
  cellarId: string | undefined;
  noCellar?: boolean;
  replaces?: string;
  shot?: ShotFacts;
}): Waiting => ({
  id: `waiting-${Date.now()}-${next++}`,
  status: "waiting",
  photo,
  ...(itemType === undefined ? {} : { itemType }),
  ...(cellarId === undefined ? {} : { cellarId }),
  ...(noCellar ? { noCellar } : {}),
  ...(replaces === undefined ? {} : { replaces }),
  ...(shot === undefined ? {} : { shot }),
});

/** Online again: the first shot still waiting, in the order taken. */
export const nextToSend = <T extends StripEntry>(
  entries: readonly T[],
  online: boolean,
): (T & Waiting) | undefined =>
  online
    ? (entries.find((entry) => entry.status === "waiting") as
        (T & Waiting) | undefined)
    : undefined;

/**
 * The events that send a waiting shot as it was shot: its kind, its cellar
 * (null when it had none, never the camera's cellar now), then the photo.
 */
export const sendEvents = (waiting: Waiting) =>
  [
    ...(waiting.itemType === undefined
      ? []
      : [{ type: "SET_TYPE" as const, itemType: waiting.itemType }]),
    {
      type: "SET_CELLAR" as const,
      cellarId: waiting.cellarId ?? null,
      ...(waiting.noCellar === true ? { chosen: true } : {}),
    },
  ] as const;
