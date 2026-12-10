/**
 * F-110 (W-b-4): how the desktop map moves when the place pane opens on a
 * place. Opening a row of "In view" must not take the view away: the list is
 * what the view holds, so a street-level zoom shrank it (130 → 3) and nothing
 * brought it back.
 *
 * - `stay`: the place is already in sight beside the pane.
 * - `pan`: it is in view but under the pane or at an edge; centre it beside
 *   the pane at the same zoom.
 * - `fly`: it is off the map (a search hit beyond the view, a pin from a
 *   link); go to it at the neighbourhood zoom (FR-19).
 *
 * The renderer keeps the camera it left for `pan` and `fly`, and puts it back
 * when the pane closes, unless the person moved the map meanwhile.
 */
import { LOCATE_ZOOM } from "./locate-view";

export type PaneMove = "stay" | "pan" | "fly";

/** A place's point on the map's canvas, in CSS pixels from its top left. */
export type CanvasPoint = { x: number; y: number };

export type PaneView = {
  /** The map canvas's size. */
  width: number;
  height: number;
  /** How much of the canvas's left the pane covers. */
  paneWidth: number;
  /** How far inside the open part a place must sit to count as in sight. */
  margin?: number;
};

/** A pin's reach: a place nearer the edge than this reads as cut off. */
export const PANE_MARGIN = 48;

export function paneMoveFor(
  point: CanvasPoint,
  { width, height, paneWidth, margin = PANE_MARGIN }: PaneView,
): PaneMove {
  const { x, y } = point;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return "fly";
  const inView = x >= 0 && x <= width && y >= 0 && y <= height;
  if (!inView) return "fly";
  const inSight =
    x >= paneWidth + margin &&
    x <= width - margin &&
    y >= margin &&
    y <= height - margin;
  return inSight ? "stay" : "pan";
}

/**
 * The zoom a move ends at: a pan keeps the person's own; a fly comes in to
 * the neighbourhood the boards frame (FR-19), not the street.
 */
export function paneZoomFor(move: PaneMove, zoom: number): number {
  return move === "fly" ? Math.max(zoom, LOCATE_ZOOM) : zoom;
}

/**
 * F-181: a place the URL opens on desktop (a link, Back/Forward) moves the
 * map by the pane's rule too. Null: no move; else the zoom to fly at.
 */
export function deepLinkZoom(
  point: CanvasPoint,
  view: PaneView,
  zoom: number,
): number | null {
  const move = paneMoveFor(point, view);
  return move === "stay" ? null : paneZoomFor(move, zoom);
}
