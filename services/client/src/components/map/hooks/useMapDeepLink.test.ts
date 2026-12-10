/**
 * F-181 (V2-b-2, F-110 regression) and F-244: opening a place on the desktop
 * map must keep the view the In view list is of. A `?placeId=` the URL
 * brings (a link, Back/Forward, or a pick whose manual flag was missed) flew
 * to street zoom 16 whatever the view: In view fell 130 → 5. On desktop it
 * follows the pane's rule: stay when in sight, the least pan at the same
 * zoom when under the pane, and only a place off the map moves in, to the
 * neighbourhood zoom.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { paneCameraFor, paneZoomFor } from "../maplibre/pane-camera";

const mapAt = (x: number, y: number, zoom: number) => ({
  project: () => ({ x, y }),
  getContainer: () => ({ clientWidth: 1000, clientHeight: 800 }),
  getZoom: () => zoom,
});

describe("a place the URL opens keeps the view (F-181, F-244)", () => {
  it("in sight: no move", () => {
    expect(paneCameraFor(mapAt(700, 400, 11), [0, 0], 440)).toEqual({
      kind: "stay",
    });
  });
  it("under the pane: pans at the person's zoom, just past the pane", () => {
    expect(paneCameraFor(mapAt(100, 400, 11), [0, 0], 440)).toEqual({
      kind: "pan",
      by: [-388, 0],
    });
  });
  it("off the map: neighbourhood zoom, never street", () => {
    expect(paneCameraFor(mapAt(-50, 400, 9), [0, 0], 440)).toEqual({
      kind: "fly",
      zoom: 14,
    });
    expect(paneZoomFor("fly", 11.5)).toBe(14);
  });
  it("the deep link uses it on desktop instead of zoom 16", () => {
    const source = readFileSync(
      join(import.meta.dir, "useMapDeepLink.ts"),
      "utf8",
    );
    expect(source).toContain("paneCameraFor(");
  });
});
