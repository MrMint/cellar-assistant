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
 *
 * F-244: the view is the map's own container. The canvas container MapLibre
 * hands out has no height of its own (its canvas is absolutely placed), so
 * measured from it every place read as below the map, every open was a
 * `fly`, and a row of In view zoomed 130 places to 27.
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
  /** MAP-7: how much of the canvas's foot the phone's card covers. */
  coveredBottom?: number;
  /** How far inside the open part a place must sit to count as in sight. */
  margin?: number;
};

/** A pin's reach: a place nearer the edge than this reads as cut off. */
export const PANE_MARGIN = 48;

export function paneMoveFor(
  point: CanvasPoint,
  {
    width,
    height,
    paneWidth,
    coveredBottom = 0,
    margin = PANE_MARGIN,
  }: PaneView,
): PaneMove {
  const { x, y } = point;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return "fly";
  const inView = x >= 0 && x <= width && y >= 0 && y <= height;
  if (!inView) return "fly";
  const inSight =
    x >= paneWidth + margin &&
    x <= width - margin &&
    y >= margin &&
    y <= height - coveredBottom - margin;
  return inSight ? "stay" : "pan";
}

/**
 * The zoom a move ends at: a pan keeps the person's own; a fly comes in to
 * the neighbourhood the boards frame (FR-19), not the street.
 */
export function paneZoomFor(move: PaneMove, zoom: number): number {
  return move === "fly" ? Math.max(zoom, LOCATE_ZOOM) : zoom;
}

/** What `paneCameraFor` needs of a MapLibre map. */
export type PaneMap = {
  project(lngLat: [number, number]): CanvasPoint;
  getContainer(): { clientWidth: number; clientHeight: number };
  getZoom(): number;
};

/**
 * The map's own box, with the pane over its left (F-244). In a narrow window
 * the pane covers the whole map: nothing can be moved out from under it, so
 * it counts as none and the list keeps the places it had (R-530).
 */
export function paneViewOf(map: PaneMap, paneWidth: number): PaneView {
  const box = map.getContainer();
  return {
    width: box.clientWidth,
    height: box.clientHeight,
    paneWidth: box.clientWidth - paneWidth < 2 * PANE_MARGIN ? 0 : paneWidth,
  };
}

/**
 * F-244: the least move that brings a place out from under the pane or off
 * an edge, as a `panBy` offset (positive x moves the view right, so the
 * place moves left). The zoom stays; the rest of In view mostly stays too.
 */
export function panePanBy(
  { x, y }: CanvasPoint,
  {
    width,
    height,
    paneWidth,
    coveredBottom = 0,
    margin = PANE_MARGIN,
  }: PaneView,
): [number, number] {
  const left = paneWidth + margin;
  const right = width - margin;
  const top = margin;
  const bottom = height - coveredBottom - margin;
  const dx = x < left ? x - left : x > right ? x - right : 0;
  const dy = y < top ? y - top : y > bottom ? y - bottom : 0;
  return [dx, dy];
}

/** Room a plan's fit keeps round its stops, for their names (A109). */
const PLAN_FIT_ROOM = 120;

/**
 * R-576: the plan's fit keeps its stops beside an open pane, not under it.
 * In a narrow strip the sides take half at most: MapLibre doesn't move at all
 * when the padding is wider than the map.
 */
export function planFitPadding({ width, paneWidth }: PaneView) {
  const side = Math.min(PLAN_FIT_ROOM, (width - paneWidth) / 4);
  return {
    top: PLAN_FIT_ROOM,
    bottom: PLAN_FIT_ROOM,
    left: paneWidth + side,
    right: side,
  };
}

export type PaneCamera =
  | { kind: "stay" }
  | { kind: "pan"; by: [number, number] }
  | { kind: "fly"; zoom: number };

/** How the map moves when the pane opens on the place at `lngLat`. */
export function paneCameraFor(
  map: PaneMap,
  lngLat: [number, number],
  paneWidth: number,
  coveredBottom = 0,
): PaneCamera {
  const view = { ...paneViewOf(map, paneWidth), coveredBottom };
  const point = map.project(lngLat);
  const move = paneMoveFor(point, view);
  if (move === "stay") return { kind: "stay" };
  if (move === "pan") return { kind: "pan", by: panePanBy(point, view) };
  return { kind: "fly", zoom: paneZoomFor("fly", map.getZoom()) };
}
