"use client";

import { useCallback, useEffect, useRef } from "react";
import { notify } from "@/components/app/notify";
import { targetKey } from "@/components/want-to-try/adapter";
import {
  announceWantToTry,
  onWantToTryChange,
} from "@/components/want-to-try/changes";
import { refreshPages } from "@/hooks/useBackgroundRefresh";
import {
  type OptimisticToggle,
  type ToggleCommitResult,
  useOptimisticToggle,
} from "@/hooks/useOptimisticToggle";
import { signInAgain } from "@/lib/api/result";
import { visitToastText } from "../places/place-utils";

/** The patch `usePlaceDetails().setInteraction` writes. */
export type PlaceInteractionPatch = {
  isFavorite?: boolean;
  isVisited?: boolean;
  wantToVisit?: boolean;
};

/** `setInteraction`'s answer (an error message, or null) as a toggle result. */
export const toToggleResult = (error: string | null): ToggleCommitResult =>
  error === null ? { ok: true } : { ok: false, message: error };

const visitFailed = (message: string): void => {
  notify("Couldn't update Visited", {
    tone: "error",
    description: message,
    ...signInAgain(message),
  });
};

/**
 * Love and Visited on a place (X24), for the place page and the map drawer
 * alike: each flips on the tap, writes through `recordPlaceInteraction`, and
 * settles on what the refetched interaction then says. Success needs no
 * toast — the control already changed; a refusal puts it back and says so.
 *
 * One exception (X08/D27): the first visit also takes the place off Want to
 * try (the server does it — `UserActor.recordPlaceInteraction`), which no
 * control on screen showed. Once that write is confirmed the map's pins are
 * told (`announceWantToTry`) and a toast says so, with an Undo that puts both
 * marks back (VL-5), rather than letting the bookmark empty silently.
 */
export function usePlaceToggles({
  placeId,
  loved,
  visited,
  wantToTry,
  setInteraction,
}: {
  placeId: string | undefined;
  loved: boolean;
  visited: boolean;
  /** The place is on the viewer's Want to try list (`want_to_visit`). */
  wantToTry: boolean;
  /** Resolves to an error message, or null on success. */
  setInteraction: (patch: PlaceInteractionPatch) => Promise<string | null>;
}): { love: OptimisticToggle; visit: OptimisticToggle } {
  // VQ-9: Want to try has its own write, which the reader's copy may not have
  // caught up with: the last confirmed change counts until that copy changes.
  const listed = useRef(wantToTry);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another place starts from its own copy.
  useEffect(() => {
    listed.current = wantToTry;
  }, [wantToTry, placeId]);
  useEffect(() => {
    if (placeId === undefined) return;
    const key = targetKey({ kind: "PLACE", placeId });
    return onWantToTryChange((change) => {
      if (change.key === key) listed.current = change.saved;
    });
  }, [placeId]);
  const commitLove = useCallback(
    async (next: boolean) =>
      toToggleResult(await setInteraction({ isFavorite: next })),
    [setInteraction],
  );
  /** The visit button as it is now, for an Undo tapped later. */
  const visitNow = useRef<(OptimisticToggle & { placeId?: string }) | null>(
    null,
  );
  const undoing = useRef(false);
  const commitVisit = useCallback(
    async (next: boolean) => {
      const both = undoing.current && !next;
      undoing.current = false;
      const wasListed = listed.current;
      const result = toToggleResult(
        await setInteraction(
          both ? { isVisited: false, wantToVisit: true } : { isVisited: next },
        ),
      );
      if (result.ok && both && placeId !== undefined) {
        announceWantToTry({ kind: "PLACE", placeId }, true);
      }
      if (result.ok && next && wasListed && placeId !== undefined) {
        announceWantToTry({ kind: "PLACE", placeId }, false);
        const toast = visitToastText(true, true);
        notify(toast.message, {
          tone: "success",
          description: toast.description,
          undo: () => {
            const button = visitNow.current;
            // The button on screen turns off with the write while it is still
            // this place's and on; else the marks are put back without it.
            if (button?.placeId === placeId && button.on) {
              undoing.current = true;
              button.toggle();
              return;
            }
            void setInteraction({ isVisited: false, wantToVisit: true }).then(
              (error) => {
                if (error !== null) return visitFailed(error);
                announceWantToTry({ kind: "PLACE", placeId }, true);
                refreshPages();
              },
            );
          },
        });
      }
      return result;
    },
    [setInteraction, placeId],
  );
  const love = useOptimisticToggle({
    value: loved,
    commit: commitLove,
    onError: (message) =>
      notify("Couldn't update Favorite", {
        tone: "error",
        description: message,
        ...signInAgain(message),
      }),
  });
  const visit = useOptimisticToggle({
    value: visited,
    commit: commitVisit,
    onError: visitFailed,
  });
  visitNow.current = { ...visit, placeId };
  return { love, visit };
}
