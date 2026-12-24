import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  paneCameraFor,
  paneMoveFor,
  panePanBy,
  paneZoomFor,
  planFitPadding,
} from "./pane-camera";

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

describe("paneCameraFor (F-244, the full fixture's 130 → 27)", () => {
  // MapLibre's canvas container is 0 high (its canvas is absolutely
  // placed); the map's own container carries the size.
  const fakeMap = (point: { x: number; y: number }, zoom = 9) => ({
    project: () => point,
    getContainer: () => ({ clientWidth: 1040, clientHeight: 852 }),
    getCanvasContainer: () => ({ clientWidth: 1040, clientHeight: 0 }),
    getZoom: () => zoom,
  });

  it("keeps the view for a place in sight beside the pane", () => {
    expect(paneCameraFor(fakeMap({ x: 700, y: 400 }), [0, 0], 440)).toEqual({
      kind: "stay",
    });
  });

  it("pans only enough to clear the pane, at the same zoom", () => {
    expect(paneCameraFor(fakeMap({ x: 300, y: 400 }), [0, 0], 440)).toEqual({
      kind: "pan",
      by: [-188, 0],
    });
    expect(panePanBy({ x: 700, y: 840 }, view)).toEqual([0, 36]);
    expect(panePanBy({ x: 1030, y: 20 }, view)).toEqual([38, -28]);
  });

  it("stays where the pane covers the whole map (a 900 window, R-530)", () => {
    const narrow = {
      ...fakeMap({ x: 200, y: 400 }),
      getContainer: () => ({ clientWidth: 412, clientHeight: 852 }),
    };
    expect(paneCameraFor(narrow, [0, 0], 440)).toEqual({ kind: "stay" });
  });

  it("flies only for a place off the map", () => {
    expect(paneCameraFor(fakeMap({ x: 700, y: -20 }), [0, 0], 440)).toEqual({
      kind: "fly",
      zoom: 14,
    });
  });

  it("the renderer and the deep link measure the map, not its canvas container", () => {
    for (const file of [
      join(import.meta.dir, "MapLibreRenderer.tsx"),
      join(import.meta.dir, "../hooks/useMapDeepLink.ts"),
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toContain("getCanvasContainer");
      expect(source).toContain("paneCameraFor(");
    }
  });
});

describe("the phone's card (MAP-7)", () => {
  const phone = { width: 390, height: 700, paneWidth: 0, coveredBottom: 350 };

  it("pans a pin out from under the card, no more than that", () => {
    expect(paneMoveFor({ x: 200, y: 200 }, phone)).toBe("stay");
    expect(paneMoveFor({ x: 200, y: 500 }, phone)).toBe("pan");
    expect(panePanBy({ x: 200, y: 500 }, phone)).toEqual([0, 198]);
  });
});

describe("the plan's fit (R-576)", () => {
  it("frames the stops beside an open pane", () => {
    expect(planFitPadding(view)).toEqual({
      top: 120,
      bottom: 120,
      left: 560,
      right: 120,
    });
    expect(planFitPadding({ ...view, paneWidth: 0 }).left).toBe(120);
  });

  it("leaves half of a narrow strip to fit in, or MapLibre won't move", () => {
    const { left, right } = planFitPadding({ ...view, width: 640 });
    expect({ left, right }).toEqual({ left: 490, right: 50 });
  });
});
