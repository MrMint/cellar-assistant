"use client";

import { useEffect, useRef } from "react";

/**
 * Runs `onHide` when the page this component is on is put away.
 *
 * Under Cache Components, Next keeps the last few routes mounted inside a
 * hidden `<Activity>` (`MAX_BF_CACHE_ENTRIES`, keyed by path, not search
 * params), so a page's local state outlives leaving it and is back on the
 * next visit — an open camera sheet, a barcode in hand. Hiding an Activity
 * runs its effects' cleanups, so this fires then; it also fires on a real
 * unmount, where the state it resets no longer matters.
 *
 * Reset here, not on reveal: the next visit then opens on the clean state,
 * with no frame of the old one.
 */
export function useOnHide(onHide: () => void): void {
  const latest = useRef(onHide);
  latest.current = onHide;
  useEffect(() => () => latest.current(), []);
}
