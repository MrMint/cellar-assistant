"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A left page is hidden, not unmounted (Cache Components keep the last
 * routes), so a composer that saved would come back holding the recipe it
 * saved, and the next save would overwrite it (RECIPES-1). Key the composer by
 * `visit` and call `finish` once its work is saved: leaving the page then
 * starts a new one. Leaving without `finish` keeps what was typed.
 */
export function useFreshVisit(): {
  readonly visit: number;
  readonly finish: () => void;
} {
  const [visit, setVisit] = useState(0);
  const finished = useRef(false);
  useEffect(
    () => () => {
      if (!finished.current) return;
      finished.current = false;
      setVisit((current) => current + 1);
    },
    [],
  );
  const finish = useCallback(() => {
    finished.current = true;
  }, []);
  return { visit, finish };
}
