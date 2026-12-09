import { bandColor, color as dark, light, type Palette } from "@/lib/tokens";

/**
 * The map's colours, from the kit's tokens (L23): MapLibre paint and the pin
 * sprites cannot read a CSS variable, so they read `lib/tokens`, the values
 * `globals.css` mirrors, in the theme the map is drawn in. Nothing here is a
 * raw colour; a token change reaches the map.
 *
 * RA-9: on a map, colour means band and nothing else. A mark's body is a
 * raised neutral disc with its glyph in ink; only a ranked place's chip, a
 * photo pin's ring and a cluster's ring take a band's colour.
 */
export type MapTheme = "dark" | "light";

export type MapPalette = {
  theme: MapTheme;
  /** A mark's raised disc, its 3:1 edge and its glyph. */
  disc: string;
  discEdge: string;
  glyph: string;
  /** The five band colours (the same in both themes) and ink on them. */
  band: Readonly<Record<1 | 2 | 3 | 4 | 5, string>>;
  onBand: string;
  /** A cluster's count. */
  clusterInk: string;
  /** Pin labels and their halo in the map's paper colour. */
  label: string;
  halo: string;
  /** The marks' drop shadow. */
  shadow: string;
  /** The selected mark's ring: ink, in both themes (W-19). */
  selected: string;
  /** "You are here" and its ring. */
  here: string;
  hereRing: string;
  /** The want-to-try badge. */
  badgeBody: string;
  badgeInk: string;
};

export function mapPalette(theme: MapTheme): MapPalette {
  const p: Palette = theme === "light" ? light : dark;
  return {
    theme,
    disc: p.surface2,
    discEdge: p.edge2,
    glyph: p.ink1,
    band: bandColor,
    onBand: p.onBand,
    clusterInk: p.ink1,
    label: p.ink1,
    halo: p.bg,
    shadow: dark.bg,
    selected: p.ink1,
    here: p.here,
    hereRing: p.onGlass,
    badgeBody: p.bg,
    badgeInk: p.ink1,
  };
}
