import {
  bandColor,
  color as dark,
  kindColor,
  kindColorLight,
  light,
  type MapKind,
  onKind,
  type Palette,
} from "@/lib/tokens";

/**
 * The map's colours, from the kit's tokens (L23): MapLibre paint and the pin
 * sprites cannot read a CSS variable, so they read `lib/tokens`, the values
 * `globals.css` mirrors, in the theme the map is drawn in. Nothing here is a
 * raw colour; a token change reaches the map.
 *
 * A169 (mapperf L19): on a map, colour means kind. A pin is filled with its
 * kind's colour, its glyph in `onKind`; band is your place's ring and its
 * rank chip; clusters are neutral.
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
  /** A cluster's count, its bubble and its inset ring. */
  clusterInk: string;
  clusterFill: string;
  clusterRing: string;
  /** Each kind's fill (pins, dots) and the glyph ink on it. */
  kind: Readonly<Record<MapKind, string>>;
  onKind: string;
  /** The rim that parts a mark from the map: the map's paper. */
  rim: string;
  /**
   * The outer edge of your place's band ring and of its chip: `onBand` ink
   * on the light map (the bands fail 3:1 on it), the paper on the dark map.
   */
  ringEdge: string;
  /** Band 0: the ring (`ink-2`), the chip, its edge and its ink. */
  band0Ring: string;
  band0Chip: string;
  band0ChipEdge: string;
  band0ChipInk: string;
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
    clusterFill: p.surface1,
    clusterRing: p.edge2,
    kind: theme === "light" ? kindColorLight : kindColor,
    onKind: theme === "light" ? onKind.light : onKind.dark,
    rim: p.bg,
    ringEdge: theme === "light" ? p.onBand : p.bg,
    band0Ring: p.ink2,
    band0Chip: theme === "light" ? p.ink1 : p.surface3,
    band0ChipEdge: theme === "light" ? p.ink1 : p.ink2,
    band0ChipInk: dark.ink1,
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
