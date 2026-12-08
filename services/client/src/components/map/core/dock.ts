import { gesture } from "@/lib/motion";

/**
 * The map's dock (Map board): the sheet that rests over the lower part of
 * the map, at three heights. Peek is the search row alone (the map almost
 * full screen); rest shows two and a half rows of the list (40e), so the
 * half row says "there is more"; full keeps a strip of map above it.
 */
export type DockDetent = "peek" | "rest" | "full";

/** The grabber's 44 target (less 8 of overlap) + the search row (44) + 12. */
export const DOCK_PEEK_PX = 92;
/** Peek + the chip row (56) + "In view" (40) + 2.5 rows of 64. */
export const DOCK_REST_PX = 348;
/** The map left showing above a full dock. */
export const DOCK_MAP_STRIP_PX = 56;

/** The grabber's row less its overlap (44 - 8), above the head. */
export const DOCK_GRABBER_PX = 36;
/**
 * Peek for a measured head box (its bottom pad included; F-67, F-72): the
 * grabber and the head,
 * so a head that carries chips (the kind row, a list's band row) shows them
 * whole at peek, as the Map board's peek does. Unmeasured: the search row's.
 */
export function dockPeekFor(headPx: number): number {
  if (!(headPx > 0)) return DOCK_PEEK_PX;
  return Math.max(DOCK_PEEK_PX, Math.ceil(DOCK_GRABBER_PX + headPx));
}

export function dockHeights(
  mapHeight: number,
  peekPx: number = DOCK_PEEK_PX,
): Record<DockDetent, number> {
  const full = Math.max(peekPx, mapHeight - DOCK_MAP_STRIP_PX);
  const peek = Math.min(peekPx, full);
  const rest = Math.max(
    peek,
    Math.min(DOCK_REST_PX, Math.round(mapHeight * 0.6), full),
  );
  return { peek, rest, full };
}

const ORDER: readonly DockDetent[] = ["peek", "rest", "full"];

/**
 * Where a released dock settles: the detent nearest the height projected
 * `gesture.projectMs` ahead (the release velocity, capped, in px/s with
 * down positive), so a fling carries past the next detent.
 */
export function dockRelease(
  height: number,
  velocityY: number,
  heights: Record<DockDetent, number>,
): DockDetent {
  const vmax = gesture.vmaxPxPerMs * 1000;
  const v = Math.max(-vmax, Math.min(vmax, velocityY));
  const projected = height - (v * gesture.projectMs) / 1000;
  let best: DockDetent = "rest";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const detent of ORDER) {
    const d = Math.abs(heights[detent] - projected);
    if (d < bestDistance) {
      best = detent;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * What a tap on the grabber does (PLC-12): from peek it shows the list at the
 * half detent; from half or full it gives the map back. Full is a drag's.
 */
export function dockTap(detent: DockDetent): {
  to: DockDetent;
  label: "Show the list" | "Show the map";
} {
  if (detent === "peek") return { to: "rest", label: "Show the list" };
  return { to: detent === "full" ? "rest" : "peek", label: "Show the map" };
}
