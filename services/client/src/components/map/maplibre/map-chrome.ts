/**
 * The map's own chrome: the attribution toggle and the floating controls'
 * boundary. Plain strings, so a test can read them without a map.
 */

/** The attribution toggle's drawn disc, in px (MapLibre's stylesheet). */
export const ATTRIBUTION_DISC_PX = 24;

/**
 * PLC-7 / A11Y-18: the attribution's "i" toggle keeps its 24 px disc but
 * takes a 44 px target (a transparent ring around it), and the disc a 1 px
 * edge-2 boundary (3:1 over the map) on the theme's surface instead of
 * MapLibre's white pill. `!`: MapLibre's stylesheet is unlayered, so a plain
 * (layered) utility loses.
 */
export const ATTRIBUTION_CLASSES = [
  "[&_.maplibregl-ctrl-attrib]:bg-surface-1/90! [&_.maplibregl-ctrl-attrib]:text-ink-3! [&_.maplibregl-ctrl-attrib_a]:text-ink-2!",
  "[&_.maplibregl-ctrl-attrib.maplibregl-compact]:border! [&_.maplibregl-ctrl-attrib.maplibregl-compact]:border-edge-2!",
  "[&_.maplibregl-ctrl-attrib-button]:after:absolute [&_.maplibregl-ctrl-attrib-button]:after:-inset-2.5 [&_.maplibregl-ctrl-attrib-button]:after:content-['']",
  // R-579: it ends before the phone's location button (44, on 12 px margins).
  "max-md:[&_.maplibregl-ctrl-attrib]:box-border!",
  // R-584: its least height counts the 1 px border then: 24 px disc + 2.
  "max-md:[&_.maplibregl-ctrl-attrib]:min-h-[26px]!",
  "max-md:[&_.maplibregl-ctrl-attrib]:max-w-[calc(100vw-5.25rem)]!",
] as const;

/**
 * PLC-7 / A11Y-19: a floating map control's boundary — a 1 px edge-2 ring
 * (3:1 over map paper, Map board `--mp-ctl-edge`) inside a 2 px rim of the
 * paper colour, so the ring holds over roads, parks and water (A74).
 */
export const MAP_CONTROL_EDGE = "border border-edge-2 ring-2 ring-surface-1";
