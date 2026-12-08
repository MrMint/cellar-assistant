/**
 * The basemap (N22).
 *
 * The style follows the app's theme (L23): CARTO "dark-matter" in dark and
 * CARTO "positron" in light (LIGHT-places: a quiet grey map the pins read
 * against, not the busier "voyager"). Map options can override it.
 *
 * Before a style's first frame the WebGL canvas is transparent, so whatever
 * sits behind it shows — which was the cream flash on opening the map. The
 * container is painted with the theme's surface colour instead
 * ({@link MAP_CANVAS_BACKGROUND}), so the first frame is the app's own dark.
 */

import type { StyleSpecification } from "maplibre-gl";
import { color as dark, light } from "@/lib/tokens";

/**
 * CARTO's glyph server as both basemap styles name it (Dec 2026), so the pin
 * labels' glyphs the browser already holds serve the paper too. The pin
 * layers' text needs a `glyphs` URL to validate; offline, a glyph the cache
 * lacks just leaves its name out.
 */
const GLYPHS_URL =
  "https://tiles.basemaps.cartocdn.com/v/20261118-01/fonts/{fontstack}/{range}.pbf";

export const CARTO_LIGHT_STYLE =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
export const CARTO_DARK_STYLE =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

export const basemapStyle = (isDarkMode: boolean): string =>
  isDarkMode ? CARTO_DARK_STYLE : CARTO_LIGHT_STYLE;

/**
 * A style that needs no network: the map's paper in the theme's colour and
 * nothing on it. The pins' layers still draw over it from the tiles the
 * browser holds.
 */
export const paperStyle = (isDarkMode: boolean): StyleSpecification => {
  const p = isDarkMode ? dark : light;
  return {
    version: 8,
    name: isDarkMode ? "paper-dark" : "paper-light",
    sources: {},
    glyphs: GLYPHS_URL,
    layers: [
      { id: "paper", type: "background", paint: { "background-color": p.bg } },
    ],
  };
};

/**
 * F-146 (FI3-14): the basemap offline. The last map stands while its look is
 * still the one asked for ("Kit offline strip over the last map"); a look
 * that changed offline, or a map first opened offline, cannot fetch its
 * style, so it draws the paper in the asked theme rather than keep the other
 * theme's map under the app's chrome.
 */
export function basemapFor({
  isDarkMode,
  online,
  lastOnline,
}: {
  isDarkMode: boolean;
  online: boolean;
  /** The style URL the map last drew while online; null before any. */
  lastOnline: string | null;
}): string | StyleSpecification {
  const wanted = basemapStyle(isDarkMode);
  if (online || wanted === lastOnline) return wanted;
  return paperStyle(isDarkMode);
}

/** The surface token, as a CSS value MapLibre's container can take. */
export const MAP_CANVAS_BACKGROUND = "var(--ca-surface-1)";
