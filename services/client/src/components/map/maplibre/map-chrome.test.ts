/**
 * PLC-7 / A11Y-18: the attribution toggle has a 44 px target and a 3:1
 * boundary; every floating map control carries the edge-2 boundary.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ATTRIBUTION_CLASSES,
  ATTRIBUTION_DISC_PX,
  MAP_CONTROL_EDGE,
} from "./map-chrome";

const TAILWIND_STEP_PX = 4;

describe("map chrome", () => {
  test("the attribution toggle's target is at least 44 px", () => {
    const all = ATTRIBUTION_CLASSES.join(" ");
    const inset = /ctrl-attrib-button\]:after:-inset-(\d+(?:\.\d+)?)/.exec(all);
    assert.ok(inset, "the toggle has an outset hit area");
    const target =
      ATTRIBUTION_DISC_PX + 2 * Number(inset[1]) * TAILWIND_STEP_PX;
    assert.ok(target >= 44, `target is ${target}px`);
    assert.match(all, /ctrl-attrib-button\]:after:absolute/);
  });

  test("the attribution has an edge-2 boundary on the theme's surface", () => {
    const all = ATTRIBUTION_CLASSES.join(" ");
    assert.match(all, /maplibregl-compact\]:border-edge-2!/);
    assert.match(all, /ctrl-attrib\]:bg-surface-1/);
  });

  test("R-579: on a narrow phone it wraps before the location button", () => {
    // MapLibre pads it, content-box: the cap has to hold the padding too.
    assert.match(
      ATTRIBUTION_CLASSES.join(" "),
      /max-md:\[&_\.maplibregl-ctrl-attrib\]:box-border!/,
    );
    assert.match(
      ATTRIBUTION_CLASSES.join(" "),
      /max-md:\[&_\.maplibregl-ctrl-attrib\]:max-w-\[calc\(100vw-/,
    );
  });

  test("R-584: folded, its outline still holds the disc", () => {
    // Border-box, MapLibre's 20 px least height would count the border too.
    const least =
      /max-md:\[&_\.maplibregl-ctrl-attrib\]:min-h-\[(\d+)px\]!/.exec(
        ATTRIBUTION_CLASSES.join(" "),
      );
    assert.equal(Number(least?.[1]), ATTRIBUTION_DISC_PX + 2);
  });

  test("a floating control has a 1 px edge-2 ring inside a surface rim", () => {
    const classes = MAP_CONTROL_EDGE.split(" ");
    for (const c of ["border", "border-edge-2", "ring-2", "ring-surface-1"])
      assert.ok(classes.includes(c), c);
  });
});
