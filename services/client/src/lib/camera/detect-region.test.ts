import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DETECT_MAX_SIDE, detectRect } from "./detect-region.ts";

describe("detectRect", () => {
  test("a 4K frame is read whole at the reader's size", () => {
    const rect = detectRect(4032, 3024, "full");
    assert.deepEqual(
      { sx: rect.sx, sy: rect.sy, sw: rect.sw, sh: rect.sh },
      { sx: 0, sy: 0, sw: 4032, sh: 3024 },
    );
    assert.equal(rect.dw, DETECT_MAX_SIDE);
    assert.equal(rect.dh, 960);
  });

  test("a small frame is never scaled up", () => {
    const rect = detectRect(640, 480, "full");
    assert.equal(rect.dw, 640);
    assert.equal(rect.dh, 480);
  });

  test("the band is the centre 70 % × 30 %", () => {
    const rect = detectRect(1920, 1080, "band");
    assert.deepEqual(rect, {
      sx: 288,
      sy: 378,
      sw: 1344,
      sh: 324,
      dw: 1280,
      dh: 309,
    });
  });
});
