"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "urql";
import { SaveDraftMutation } from "@/components/common/OnboardingWizard/queries";

/** Held this long before it is written: each tap of the row is no write. */
const WAIT_MS = 600;

export type DraftCount = {
  /** Null while the number box holds none. */
  count: number | null;
  setCount: (count: number | null) => void;
  /** Add was tapped: the number goes first, so the draft waits with it. */
  sendNow: () => void;
  /** The bottles are in: there is no count to keep any more. */
  stop: () => void;
};

/**
 * How many a draft lands, as picked on a sheet over it. The number goes onto
 * the draft as it changes, so closing the sheet or the app never loses it.
 * A count alone changes nothing else on a draft (`saveDraft`), "Which one?"
 * included. A save that fails is left: the add sends the number itself.
 */
export function useDraftCount(
  onboardingId: string,
  saved: number | undefined,
): DraftCount {
  const [picked, setPicked] = useState<{
    of: string;
    count: number | null;
  } | null>(null);
  const [, save] = useMutation(SaveDraftMutation);
  const waiting = useRef<{ run: () => void; timer: number } | null>(null);

  const flush = useCallback(() => {
    const now = waiting.current;
    if (now === null) return;
    window.clearTimeout(now.timer);
    waiting.current = null;
    now.run();
  }, []);

  const setCount = (count: number | null) => {
    setPicked({ of: onboardingId, count });
    if (count === null || onboardingId === "") return;
    if (waiting.current !== null) window.clearTimeout(waiting.current.timer);
    waiting.current = {
      // `keepalive`: it still goes when the page is closed right after.
      run: () =>
        void save(
          { input: { onboardingId, quantity: count } },
          { fetchOptions: { keepalive: true } },
        ),
      timer: window.setTimeout(flush, WAIT_MS),
    };
  };

  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      flush();
    };
  }, [flush]);

  return {
    count: picked?.of === onboardingId ? picked.count : (saved ?? 1),
    setCount,
    sendNow: flush,
    stop: () => {
      if (waiting.current !== null) window.clearTimeout(waiting.current.timer);
      waiting.current = null;
    },
  };
}
