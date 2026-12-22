"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useOnlineStatus } from "./useOnlineStatus";

/**
 * A read that failed, asked again (VI-3): by itself once the browser is back
 * online, and by hand with the `askAgain` it returns, for a "Try again"
 * button. By itself only once per connection, so a server that keeps refusing
 * is not asked in a loop.
 *
 * `again` is the read's own (`useReread`'s function, or a paged list's
 * `retry`). `asking` is true until it settles: draw the loading state, not the
 * old error.
 */
export function useAskAgain(
  failed: boolean,
  again: () => unknown,
): { readonly askAgain: () => void; readonly asking: boolean } {
  const online = useOnlineStatus();
  const latest = useRef(again);
  latest.current = again;
  const [asking, setAsking] = useState(false);
  const askAgain = useCallback(() => {
    setAsking(true);
    void Promise.resolve(latest.current()).finally(() => setAsking(false));
  }, []);
  const asked = useRef(false);
  useEffect(() => {
    if (!online) {
      asked.current = false;
      return;
    }
    if (asked.current || !failed) return;
    asked.current = true;
    askAgain();
  }, [online, failed, askAgain]);
  return { askAgain, asking };
}
