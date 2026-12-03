import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  checkFrame,
  type FramePixels,
  frameHint,
  type LightState,
  meanLuma,
  measureFrame,
  nextLight,
  QUALITY_SAMPLE_SIDE,
} from "./frame-quality.ts";

const W = QUALITY_SAMPLE_SIDE;
const H = 480;

/** A grey frame drawn by `lumaAt(x, y)`. */
const frame = (
  lumaAt: (x: number, y: number) => number,
  width = W,
  height = H,
): FramePixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = (y * width + x) * 4;
      const v = lumaAt(x, y);
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  return { data, width, height };
};

/** Label-like: dark strokes 3 px wide on a mid-light ground. */
const sharpLabel = (base = 170, ink = 40) =>
  frame((x, y) => ((x % 12 < 3 && y % 40 < 30) || y % 40 < 2 ? ink : base));

/** The same label, box-blurred `radius` px each way: a shaken or unfocused shot. */
const blurred = (source: FramePixels, radius: number): FramePixels => {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const sx = Math.min(width - 1, Math.max(0, x + dx));
          const sy = Math.min(height - 1, Math.max(0, y + dy));
          sum += data[(sy * width + sx) * 4] ?? 0;
          n += 1;
        }
      }
      const p = (y * width + x) * 4;
      const v = sum / n;
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = 255;
    }
  }
  return { data: out, width, height };
};

describe("checkFrame", () => {
  test("a sharp, well-lit label passes", () => {
    const verdict = checkFrame(sharpLabel());
    assert.equal(verdict.problem, null);
  });

  test("the same label blurred reads as blur", () => {
    const verdict = checkFrame(blurred(sharpLabel(), 6));
    assert.equal(verdict.problem, "blur");
    assert.ok(verdict.sharpness < checkFrame(sharpLabel()).sharpness);
  });

  test("a flat grey frame is blur, not fine", () => {
    assert.equal(checkFrame(frame(() => 128)).problem, "blur");
  });

  test("a dark frame reads as dark, even when sharp", () => {
    assert.equal(checkFrame(sharpLabel(35, 5)).problem, "dark");
  });

  test("a frame mostly blown out reads as glare", () => {
    // A sharp label with a blown-out patch across a third of it.
    const label = sharpLabel();
    const glare = frame((x, y) =>
      x > W / 3 && x < (2 * W) / 3 ? 255 : (label.data[(y * W + x) * 4] ?? 0),
    );
    const verdict = checkFrame(glare);
    assert.equal(verdict.problem, "glare");
    assert.ok(verdict.clippedShare > 0.3);
  });

  test("a small specular highlight is not glare", () => {
    const label = sharpLabel();
    const spot = frame((x, y) =>
      Math.hypot(x - 200, y - 200) < 24
        ? 255
        : (label.data[(y * W + x) * 4] ?? 0),
    );
    assert.equal(checkFrame(spot).problem, null);
  });

  test("an empty or tiny frame does not throw", () => {
    assert.deepEqual(measureFrame({ data: [], width: 0, height: 0 }), {
      meanLuma: 0,
      clippedShare: 0,
      sharpness: 0,
    });
    assert.equal(checkFrame(frame(() => 200, 2, 2)).problem, "blur");
  });

  test("colour weights follow Rec. 601", () => {
    const red = { data: [255, 0, 0, 255], width: 1, height: 1 };
    assert.ok(Math.abs(measureFrame(red).meanLuma - 0.299 * 255) < 0.01);
  });

  test("measuring the downscaled copy stays well under a frame", () => {
    const label = sharpLabel();
    const runs = 20;
    const start = performance.now();
    for (let i = 0; i < runs; i += 1) checkFrame(label);
    const perFrame = (performance.now() - start) / runs;
    // Recorded for the PR; the bound is loose so a loaded CI box passes.
    console.log(`checkFrame ${W}×${H}: ${perFrame.toFixed(2)} ms`);
    assert.ok(perFrame < 50);
  });
});

describe("frameHint", () => {
  test("names the fix", () => {
    assert.equal(frameHint("blur"), "Hold steady");
    assert.equal(
      frameHint("dark", { torch: true }),
      "Too dark — try the light",
    );
    assert.equal(frameHint("dark"), "Too dark — find more light");
    assert.equal(frameHint("glare"), "Glare — tilt the bottle");
    assert.equal(
      frameHint("glare", { subject: "page" }),
      "Glare — tilt the page",
    );
  });
});

describe("live light meter", () => {
  test("meanLuma of a flat frame is its value", () => {
    assert.ok(Math.abs(meanLuma(frame(() => 30, 8, 8)) - 30) < 0.01);
    assert.equal(meanLuma({ data: [], width: 0, height: 0 }), 0);
  });

  test("dark only after a streak, light only after a streak", () => {
    let state: LightState = { dark: false, run: 0 };
    state = nextLight(state, 20);
    assert.equal(state.dark, false, "one dark sample is not dark");
    state = nextLight(state, 20);
    assert.equal(state.dark, true);
    state = nextLight(state, 50);
    assert.equal(state.dark, true, "between the thresholds stays dark");
    state = nextLight(state, 80);
    assert.equal(state.dark, true);
    state = nextLight(state, 80);
    assert.equal(state.dark, false);
  });

  test("a bright sample breaks a dark streak", () => {
    let state: LightState = { dark: false, run: 0 };
    state = nextLight(state, 20);
    state = nextLight(state, 120);
    state = nextLight(state, 20);
    assert.equal(state.dark, false);
  });
});
