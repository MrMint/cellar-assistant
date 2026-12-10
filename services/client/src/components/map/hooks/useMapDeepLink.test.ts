/**
 * F-181 (V2-b-2, F-110 regression): opening a place on the desktop map must
 * keep the view the In view list is of. A `?placeId=` the URL brings (a
 * link, Back/Forward, or a pick whose manual flag was missed) flew to street
 * zoom 16 whatever the view: In view fell 130 → 5. On desktop it follows the
 * pane's rule: stay when in sight, pan at the same zoom when under the pane,
 * and only a place off the map moves in, to the neighbourhood zoom.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deepLinkZoom, paneZoomFor } from "../maplibre/pane-camera";

const view = { width: 1000, height: 800, paneWidth: 440 };

describe("a place the URL opens keeps the view (F-181)", () => {
  it("in sight: no move", () => {
    expect(deepLinkZoom({ x: 700, y: 400 }, view, 11)).toBeNull();
  });
  it("under the pane: pans at the person's zoom", () => {
    expect(deepLinkZoom({ x: 100, y: 400 }, view, 11)).toBe(11);
  });
  it("off the map: neighbourhood zoom, never street", () => {
    expect(deepLinkZoom({ x: -50, y: 400 }, view, 9)).toBe(14);
    expect(paneZoomFor("fly", 11.5)).toBe(14);
  });
  it("the deep link uses it on desktop instead of zoom 16", () => {
    const source = readFileSync(
      join(import.meta.dir, "useMapDeepLink.ts"),
      "utf8",
    );
    expect(source).toContain("deepLinkZoom(");
  });
});
