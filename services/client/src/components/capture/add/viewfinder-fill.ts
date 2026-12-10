"use client";

import { type RefObject, useLayoutEffect, useState } from "react";

/** Below this, the picture keeps its 3:4 frame instead (a short window). */
const MIN_FILL_PX = 320;

/**
 * FI1-3(d): the height that runs the viewfinder down to the modes, so the
 * dock sits at the screen's foot with no band under it (Capture-Camera
 * `.vf{flex:1}`). `top` is the viewfinder's top on the page, `below` what
 * the camera draws under it (modes and shoot row), `viewport` the window.
 * Null when there is no room to fill: the frame keeps its aspect.
 */
export const fillHeight = ({
  viewport,
  top,
  below,
}: {
  viewport: number;
  top: number;
  below: number;
}): number | null => {
  const height = Math.floor(viewport - top - below);
  return height >= MIN_FILL_PX ? height : null;
};

/**
 * Measures `fillHeight` for a full-screen camera (`enabled`: a camera on a
 * page, not in a sheet, below `md`), again on every resize.
 */
export function useViewfinderFill(
  root: RefObject<HTMLElement | null>,
  viewfinder: RefObject<HTMLElement | null>,
  enabled: boolean,
): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!enabled) {
      setHeight(null);
      return;
    }
    const measure = () => {
      const box = root.current?.getBoundingClientRect();
      const frame = viewfinder.current?.getBoundingClientRect();
      if (box === undefined || frame === undefined) return;
      if (window.matchMedia("(min-width: 768px)").matches) {
        setHeight(null);
        return;
      }
      setHeight(
        fillHeight({
          viewport: window.visualViewport?.height ?? window.innerHeight,
          top: frame.top + window.scrollY,
          below: box.bottom - frame.bottom,
        }),
      );
    };
    measure();
    window.addEventListener("resize", measure);
    const observer =
      typeof ResizeObserver === "undefined" || root.current === null
        ? null
        : new ResizeObserver(measure);
    if (root.current !== null) observer?.observe(root.current);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [root, viewfinder, enabled]);
  return height;
}
