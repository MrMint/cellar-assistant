import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pickBarcode } from "./barcode-pick.ts";

const box = (x: number, y: number, width = 200, height = 80) => ({
  x,
  y,
  width,
  height,
});

describe("pickBarcode", () => {
  test("the code nearest the centre wins over the first listed", () => {
    const found = [
      { rawValue: "edge", boundingBox: box(0, 0) },
      { rawValue: "centre", boundingBox: box(540, 600) },
      { rawValue: "corner", boundingBox: box(1000, 1300) },
    ];
    assert.equal(pickBarcode(found, 1280, 1280)?.rawValue, "centre");
  });

  test("the code in hand is passed over", () => {
    const found = [
      { rawValue: "held", boundingBox: box(540, 600) },
      { rawValue: "other", boundingBox: box(0, 0) },
    ];
    assert.equal(pickBarcode(found, 1280, 1280, "held")?.rawValue, "other");
    assert.equal(
      pickBarcode([found[0] ?? { rawValue: "" }], 1280, 1280, "held"),
      undefined,
    );
  });

  test("no boxes: the detector's order", () => {
    const found = [{ rawValue: "a" }, { rawValue: "b" }];
    assert.equal(pickBarcode(found, 640, 480)?.rawValue, "a");
  });

  test("a boxed code beats one without a box", () => {
    const found = [
      { rawValue: "nobox" },
      { rawValue: "far", boundingBox: box(0, 0) },
    ];
    assert.equal(pickBarcode(found, 640, 480)?.rawValue, "far");
  });

  test("nothing found: undefined", () => {
    assert.equal(pickBarcode([], 640, 480), undefined);
  });
});
