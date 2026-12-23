"use client";

import { useState, useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * When this was drawn. `local` is null on the server and while its markup is
 * hydrated: a time of day there would be the server's zone, not the person's.
 */
export function useViewerNow(now?: Date): { at: Date; local: Date | null } {
  const [drawn] = useState(() => new Date());
  const hydrated = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const at = now ?? drawn;
  return { at, local: hydrated ? at : null };
}
