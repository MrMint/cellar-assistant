/**
 * Layout constants and utilities for map drawer offset calculations.
 * Used by MapLibreRenderer and extracted hooks to center flyTo
 * on the visible (unobscured) portion of the map.
 */

import { dockHeights } from "../core/dock";
import type { ViewportInsets } from "../hooks/useViewportInsets";

/** F2a's `DesktopPane` (KIT § 3): the place panel is 440 wide. */
export const DETAIL_PANEL_WIDTH = 440;
/** The old shell's rail and bar: only a fallback until the map is measured. */
export const SIDEBAR_WIDTH = 56;
export const MOBILE_NAV_HEIGHT = 50;

/**
 * The flyTo offset that centres a place on the part of the map the detail
 * panel (desktop) or the half-open sheet (mobile) leaves visible.
 *
 * With `insets` (the map's own box, `useViewportInsets`) the map ends where
 * the rail and the tab bar begin, and the drawer is placed against that box
 * (`PlaceDetailsDrawer`): the panel covers the map's first 440 px, and the
 * half sheet the bottom half of the map's height. Without them — before the
 * first measurement — the old shell's geometry, in which the map ran under a
 * 56 px rail and a 50 px bar.
 */
export function drawerOffsetFor({
  isDesktop,
  hasSidebar,
  viewportHeight,
  insets,
}: {
  isDesktop: boolean;
  hasSidebar: boolean;
  viewportHeight: number;
  insets?: ViewportInsets | null;
}): [number, number] {
  if (insets) {
    if (isDesktop) return [DETAIL_PANEL_WIDTH / 2, 0];
    const sheetHeight = (viewportHeight - insets.bottom) * 0.5;
    return [0, -sheetHeight / 2];
  }

  if (isDesktop) {
    const panelWidth = (hasSidebar ? SIDEBAR_WIDTH : 0) + DETAIL_PANEL_WIDTH;
    return [panelWidth / 2, 0];
  }

  // Mobile: bottom sheet at "half" covers ~50% of available height
  const sheetHeight = (viewportHeight - MOBILE_NAV_HEIGHT) * 0.5;
  return [0, -(MOBILE_NAV_HEIGHT + sheetHeight) / 2];
}

/**
 * Compute pixel offset so flyTo centers the place on the visible
 * (unobscured) portion of the map, accounting for the detail panel.
 */
export function getDrawerOffset(
  isDesktop: boolean,
  hasSidebar: boolean,
  insets?: ViewportInsets | null,
): [number, number] {
  if (typeof window === "undefined") return [0, 0];
  return drawerOffsetFor({
    isDesktop,
    hasSidebar,
    viewportHeight: window.innerHeight,
    insets,
  });
}

type Padding = { top: number; bottom: number; left: number; right: number };

/**
 * The desktop town chips' row (`EdgeCounts`): `top-3` plus a 44 px chip in
 * a 4 px frame, so it ends 64 px down the map (W-D7).
 */
export const DESK_CHIP_ROW_BOTTOM = 64;

/**
 * F-20 (W-D7): the camera's padding for the map's own chrome. On desktop
 * the camera's top edge is under the town chips' row, so a fly or a fit
 * never lands a place beneath it. Always, not only while chips show: the
 * row comes and goes as the map moves, and a padding that followed it
 * would shift the map 32 px each time. `placing` is the Add a place
 * sheet's own padding (`mapPaddingFor`), kept as it was.
 */
export function chromePadding({
  desktop,
  placing = { top: 0, bottom: 0, left: 0, right: 0 },
}: {
  desktop: boolean;
  placing?: Padding;
}): Padding {
  return {
    ...placing,
    top: placing.top + (desktop ? DESK_CHIP_ROW_BOTTOM : 0),
  };
}

/**
 * Room each side of a fit for a mark's name (F-21, W-D8): a cluster's name
 * sits beside its 40 px circle and runs to about 140 px, so a fit padded
 * 72 px put the westmost town's name under the map's left edge.
 */
export const DESK_FIT_LABEL_ROOM = 160;

/**
 * LISTS-17: a phone fit's padding. A pin's name runs to its right or its
 * left (the map picks), so both sides hold one; the foot holds the dock at rest and the location
 * button (44, on 12 px margins) riding on it. A short map still keeps a
 * 120 px strip to fit in.
 *
 * VB-7: `floats` is what stands over the map now: the top bar's lower edge
 * and the dock's height. A pin's mark clears the bar by its own half
 * ({@link FIT_MARK_ROOM}), and a dock down at peek gives its room back. The
 * dock counts as rest at most: a full one is on its way down.
 */
export const phoneFitPadding = (
  mapHeight: number,
  floats: { top: number; dock: number } = { top: 0, dock: 0 },
): Padding => {
  const top = Math.max(72, floats.top + FIT_MARK_ROOM);
  const { rest } = dockHeights(mapHeight);
  const dock = floats.dock > 0 ? Math.min(floats.dock, rest) : rest;
  return {
    top,
    left: 104,
    right: 104,
    bottom: Math.max(0, Math.min(dock + 68, mapHeight - top - 120)),
  };
};

/** Half a pin's mark and its ring, with air: a fit puts its centre there. */
export const FIT_MARK_ROOM = 32;

/** VB-7: what floats over the phone's map, measured on the map's own box. */
export function phoneFloats(map: HTMLElement): { top: number; dock: number } {
  const box = map.getBoundingClientRect();
  const rectOf = (slot: string) =>
    map.querySelector(`[data-slot="${slot}"]`)?.getBoundingClientRect();
  const top = rectOf("map-top");
  const dock = rectOf("map-dock");
  return {
    top: top ? Math.max(0, top.bottom - box.top) : 0,
    dock: dock ? Math.max(0, box.bottom - dock.top) : 0,
  };
}

/**
 * F-21: a desktop fit's padding, on top of the camera's own (which holds
 * the chip row): a name's room at the sides, the old 72 px above and below.
 * MapLibre fits inside the camera padding plus these.
 */
export const deskFitPadding = (): Padding => ({
  top: 72,
  bottom: 72,
  left: DESK_FIT_LABEL_ROOM,
  right: DESK_FIT_LABEL_ROOM,
});
