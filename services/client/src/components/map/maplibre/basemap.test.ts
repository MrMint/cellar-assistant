import { describe, expect, it } from "bun:test";
import {
  basemapFor,
  CARTO_DARK_STYLE,
  CARTO_LIGHT_STYLE,
  paperStyle,
} from "./basemap";

describe("basemapFor (F-146, FI3-14: the map offline)", () => {
  it("online, the theme's CARTO style", () => {
    expect(
      basemapFor({ isDarkMode: true, online: true, lastOnline: null }),
    ).toBe(CARTO_DARK_STYLE);
  });

  it("offline, the last map stands while its look is still the one asked for", () => {
    expect(
      basemapFor({
        isDarkMode: true,
        online: false,
        lastOnline: CARTO_DARK_STYLE,
      }),
    ).toBe(CARTO_DARK_STYLE);
  });

  it("offline in dark after a light map, a dark paper, never the light map", () => {
    const style = basemapFor({
      isDarkMode: true,
      online: false,
      lastOnline: CARTO_LIGHT_STYLE,
    });
    expect(style).toEqual(paperStyle(true));
    expect(paperStyle(true)).not.toEqual(paperStyle(false));
  });

  it("a map first opened offline draws the paper in its look", () => {
    expect(
      basemapFor({ isDarkMode: false, online: false, lastOnline: null }),
    ).toEqual(paperStyle(false));
  });
});
