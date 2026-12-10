import { describe, expect, it } from "bun:test";
import {
  DOCK_PEEK_PX,
  DOCK_REST_PX,
  dockHeights,
  dockPeekFor,
  dockRelease,
  dockTap,
} from "./dock";

describe("dockHeights", () => {
  it("rests at two and a half rows and keeps a strip of map at full", () => {
    const h = dockHeights(800);
    expect(h.peek).toBe(DOCK_PEEK_PX);
    expect(h.rest).toBe(DOCK_REST_PX);
    expect(h.full).toBeLessThan(800);
    expect(h.full).toBeGreaterThan(h.rest);
  });

  it("never rests taller than the map allows on a short screen", () => {
    const h = dockHeights(420);
    expect(h.rest).toBeLessThan(420);
    expect(h.full).toBeGreaterThanOrEqual(h.rest);
  });
});

describe("peek fits its head (F-67, F-72)", () => {
  it("a head with a chip row under the search shows the chips whole at peek", () => {
    // The search row (44) + 8 + a chip row (44) + the head's pad (12).
    const peek = dockPeekFor(108);
    expect(peek).toBe(36 + 108);
    const h = dockHeights(800, peek);
    expect(h.peek).toBe(peek);
    expect(h.rest).toBeGreaterThan(h.peek);
  });

  it("an unmeasured head keeps the search row's peek", () => {
    expect(dockPeekFor(0)).toBe(DOCK_PEEK_PX);
  });

  it("rest is never shorter than peek", () => {
    const h = dockHeights(420, dockPeekFor(300));
    expect(h.rest).toBeGreaterThanOrEqual(h.peek);
    expect(h.full).toBeGreaterThanOrEqual(h.rest);
  });
});

describe("dockRelease (SPEC § Gestures: snap by the projected position)", () => {
  const h = dockHeights(800);

  it("settles on the nearest detent when let go slowly", () => {
    expect(dockRelease(h.rest + 30, 0, h)).toBe("rest");
    expect(dockRelease(h.peek + 20, 0, h)).toBe("peek");
    expect(dockRelease(h.full - 40, 0, h)).toBe("full");
  });

  it("follows a fling past the next detent", () => {
    // Velocity is px/s, positive downward (the dock shrinks).
    expect(dockRelease(h.rest, -2000, h)).toBe("full");
    expect(dockRelease(h.rest, 2000, h)).toBe("peek");
  });
});

describe("dockTap (PLC-12)", () => {
  it("peek opens the list at half, never full", () => {
    expect(dockTap("peek")).toEqual({ to: "rest", label: "Show the list" });
  });
  it("half gives the map back; full steps down to half", () => {
    expect(dockTap("rest")).toEqual({ to: "peek", label: "Show the map" });
    expect(dockTap("full")).toEqual({ to: "rest", label: "Show the map" });
  });
});
