"use client";

import {
  animate,
  motion,
  type PanInfo,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
} from "motion/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { BOTTOM_BAR_ATTRIBUTE } from "@/components/app/toastLayer";
import { feedback } from "@/lib/feedback";
import { spring, tween } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  type DockDetent,
  dockHeights,
  dockPeekFor,
  dockRelease,
  dockTap,
} from "./dock";

/**
 * The dock's top edge over the map's foot, in px, on the map's box: the
 * attribution rides above it (Map board, F-67/F-68), clear of the list's bar
 * and the status pill at the top. 0 while the dock is put away.
 */
export const DOCK_EDGE_VAR = "--map-dock-edge";

/**
 * The map's dock on a phone (Map board): a sheet resting over the lower map
 * that starts down at peek, so the map has the screen (N-17), with the search
 * row always in reach. Drag the grabber between peek, rest and full (a
 * detent tick at each); tap it to go between peek and the half detent (Map
 * board `list`, PLC-12): full is only ever a drag, or a search. Not modal:
 * the map above stays live. `head` is the search row; `children` scroll
 * under it (chips and list). `above` rides 12 above the dock's top edge (the
 * locate disc, errors); `top` sits at the top of the map (the status pill, a
 * list's bar).
 */
export function MapDock({
  mapHeight,
  detent,
  onDetentChange,
  head,
  above,
  top,
  hidden = false,
  children,
}: {
  /** The map's own height, measured: the detents are worked out from it. */
  mapHeight: number;
  detent: DockDetent;
  onDetentChange: (detent: DockDetent) => void;
  head: ReactNode;
  above?: ReactNode;
  /** Over the top of the map, centred: the status pill, a list's bar. */
  top?: ReactNode;
  /** A place's drawer or the pin drop has the bottom of the map. */
  hidden?: boolean;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion() ?? false;
  // F-67/F-72: peek shows the whole head (the search, and a chip row).
  const [headEl, setHeadEl] = useState<HTMLDivElement | null>(null);
  const [headPx, setHeadPx] = useState(0);
  useEffect(() => {
    if (!headEl) return;
    const update = () => setHeadPx(headEl.offsetHeight);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(headEl);
    return () => observer.disconnect();
  }, [headEl]);
  const heights = useMemo(
    () => dockHeights(mapHeight, dockPeekFor(headPx)),
    [mapHeight, headPx],
  );
  const tap = dockTap(detent);
  const height = useMotionValue(heights[detent]);
  const dragStart = useRef(0);
  const sectionRef = useRef<HTMLElement>(null);
  // The map's box learns where the dock's edge is (the attribution sits on
  // it), and the dock is a bottom bar to the Toaster (F-70, Places-Place
  // `gone`): a toast floats 12 above the dock, never over its search row.
  // The attribute's value changes with the height, so the Toaster's watcher
  // re-measures as the dock moves.
  const publishEdge = (px: number) => {
    const section = sectionRef.current;
    if (!section) return;
    const edge = Math.round(px);
    section.parentElement?.style.setProperty(DOCK_EDGE_VAR, `${edge}px`);
    if (edge > 0) section.setAttribute(BOTTOM_BAR_ATTRIBUTE, String(edge));
    else section.removeAttribute(BOTTOM_BAR_ATTRIBUTE);
  };
  useMotionValueEvent(height, "change", (px) => {
    if (!hidden) publishEdge(px);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: publishEdge reads refs only
  useEffect(() => {
    publishEdge(hidden ? 0 : height.get());
  }, [hidden, height]);
  const [dragging, setDragging] = useState(false);

  // Settle on the detent whenever it, or the map's size, changes.
  useEffect(() => {
    const controls = animate(
      height,
      heights[detent],
      reducedMotion ? tween("short") : spring.sheet,
    );
    return () => controls.stop();
  }, [height, heights, detent, reducedMotion]);

  const settle = (next: DockDetent) => {
    if (next !== detent) {
      feedback("detent");
      onDetentChange(next);
    } else {
      animate(
        height,
        heights[detent],
        reducedMotion ? tween("short") : spring.sheet,
      );
    }
  };

  const onPanStart = () => {
    dragStart.current = height.get();
    setDragging(true);
  };
  const onPan = (_: PointerEvent, info: PanInfo) => {
    const next = dragStart.current - info.offset.y;
    height.set(Math.max(heights.peek * 0.85, Math.min(heights.full, next)));
  };
  const onPanEnd = (_: PointerEvent, info: PanInfo) => {
    setDragging(false);
    settle(dockRelease(height.get(), info.velocity.y, heights));
  };

  return (
    <>
      {top !== undefined && (
        <div
          data-slot="map-top"
          className="pointer-events-none absolute inset-x-0 top-0 z-[13] flex flex-col items-stretch gap-2 px-4 pt-3 *:pointer-events-auto"
        >
          {top}
        </div>
      )}
      <motion.section
        ref={sectionRef}
        aria-label="Places"
        data-slot="map-dock"
        data-detent={detent}
        aria-hidden={hidden || undefined}
        inert={hidden || undefined}
        style={{ height }}
        animate={{ y: hidden ? "110%" : 0 }}
        transition={reducedMotion ? tween("short") : spring.sheet}
        className="absolute inset-x-0 bottom-0 z-[13] flex flex-col rounded-t-lg border-edge border-t bg-surface-1 shadow-dock"
      >
        {above !== undefined && (
          // The places' status pill sits at the top of the map (`top`), so
          // its copy in `above` stays hidden.
          // F-69: a full dock leaves a strip of map; the locate disc
          // doesn't float over it (Map board `search`, `search-none`).
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 bottom-full flex flex-col items-end gap-2 px-4 pb-3 *:pointer-events-auto [&>div:has([data-slot=map-status-pill])]:hidden",
              detent === "full" && "[&>[data-slot=map-locate]]:hidden",
            )}
          >
            {above}
          </div>
        )}
        <motion.div
          onPanStart={onPanStart}
          onPan={onPan}
          onPanEnd={onPanEnd}
          className="-mb-2 flex h-11 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
        >
          <button
            type="button"
            aria-label={tap.label}
            aria-expanded={detent !== "peek"}
            onClick={() => {
              if (dragging) return;
              settle(tap.to);
            }}
            className="flex h-11 w-24 items-center justify-center rounded-md outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
          >
            <span aria-hidden className="h-1 w-9 rounded-grabber bg-edge-2" />
          </button>
        </motion.div>
        <div ref={setHeadEl} className="shrink-0 px-4 pb-3">
          {head}
        </div>
        <div
          className={cn(
            "min-h-0 flex-1 overscroll-contain px-4 pb-4",
            detent === "peek" ? "overflow-hidden" : "overflow-y-auto",
          )}
        >
          {children}
        </div>
      </motion.section>
    </>
  );
}
