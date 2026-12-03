import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { FramePixels } from "./frame-quality.ts";
import {
  frameMotion,
  initialSteady,
  nextSteady,
  type SteadyState,
} from "./steady-shot.ts";

const W = 160;
const H = 120;
/** A label-like frame, shifted `dx` px (the hand moving). */
const label = (dx = 0, base = 170, ink = 40): FramePixels => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const p = (y * W + x) * 4;
      const v = (x + dx) % 12 < 3 || y % 40 < 2 ? ink : base;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }
  return { data, width: W, height: H };
};

const run = (samples: FramePixels[]) => {
  let state: SteadyState = initialSteady;
  const fired: number[] = [];
  samples.forEach((sample, index) => {
    const next = nextSteady(state, sample);
    state = next.state;
    if (next.fire) fired.push(index);
  });
  return fired;
};

describe("frameMotion", () => {
  test("the same frame is still; a shifted one moves", () => {
    assert.equal(frameMotion(label(), label()), 0);
    assert.ok(frameMotion(label(), label(4)) > 10);
    assert.equal(
      frameMotion(label(), { data: [], width: 1, height: 1 }),
      Number.POSITIVE_INFINITY,
    );
  });
});

describe("nextSteady", () => {
  test("a steady, sharp picture fires after the streak, once", () => {
    // First sample has nothing to compare with; then three steady ones.
    assert.deepEqual(run([label(), label(), label(), label()]), [3]);
  });

  test("a moving picture never fires", () => {
    assert.deepEqual(run([0, 3, 6, 9, 12, 15].map((dx) => label(dx))), []);
  });

  test("movement resets the streak", () => {
    const frames = [label(), label(), label(), label(5), label(5), label(5)];
    assert.deepEqual(run(frames), []);
  });

  test("a steady but dark picture never fires", () => {
    assert.deepEqual(run([1, 2, 3, 4, 5].map(() => label(0, 30, 5))), []);
  });
});
