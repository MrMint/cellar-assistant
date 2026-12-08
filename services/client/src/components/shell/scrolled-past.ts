"use client";

import { useEffect, useState } from "react";

/**
 * Whether the element with `id` has scrolled out of view (FI1-11): the cue
 * for a page's compact sticky bar ("< Me", "Home" + avatar) once its own
 * header is gone. By id, so a server-rendered header needs no ref passed
 * into a client island. False until measured, and where there is no
 * IntersectionObserver.
 */
export function useScrolledPast(id: string): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const target = document.getElementById(id);
    if (target === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setPast(entry !== undefined && !entry.isIntersecting),
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [id]);
  return past;
}
