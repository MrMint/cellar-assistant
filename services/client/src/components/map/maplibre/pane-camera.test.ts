import { describe, expect, it } from "bun:test";
import { paneMoveFor, paneZoomFor } from "./pane-camera";

// A 1440 × 900 desktop: the map canvas beside the 400 panel is 1040 wide,
// and the pane covers its first 440.
const view = { width: 1040, height: 852, paneWidth: 440 };

describe("paneMoveFor (F-110, W-b-4)", () => {
  it("leaves the map alone for a place in sight beside the pane", () => {
    expect(paneMoveFor({ x: 700, y: 400 }, view)).toBe("stay");
  });

  it("pans at the same zoom for a place under the pane or at an edge", () => {
    expect(paneMoveFor({ x: 200, y: 400 }, view)).toBe("pan");
    expect(paneMoveFor({ x: 1030, y: 400 }, view)).toBe("pan");
    expect(paneMoveFor({ x: 700, y: 10 }, view)).toBe("pan");
    expect(paneZoomFor("pan", 11.5)).toBe(11.5);
  });

  it("flies in to the neighbourhood (FR-19) for a place off the map", () => {
    expect(paneMoveFor({ x: -300, y: 400 }, view)).toBe("fly");
    expect(paneMoveFor({ x: 700, y: 2000 }, view)).toBe("fly");
    expect(paneMoveFor({ x: Number.NaN, y: 0 }, view)).toBe("fly");
    expect(paneZoomFor("fly", 11.5)).toBe(14);
    expect(paneZoomFor("fly", 17)).toBe(17);
  });

  it("never zooms for a row of In view (the list keeps its places)", () => {
    for (const x of [0, 100, 439, 441, 600, 1040]) {
      const move = paneMoveFor({ x, y: 400 }, view);
      expect(move).not.toBe("fly");
      expect(paneZoomFor(move, 12)).toBe(12);
    }
  });
});
