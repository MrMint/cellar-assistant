import { describe, expect, test } from "bun:test";
import { fillHeight } from "./viewfinder-fill";

describe("viewfinder fill (FI1-3 d)", () => {
  test("runs the picture down to the modes: no band under the dock", () => {
    // 844 tall phone, header to 72, modes + shoot row 156 under the picture.
    expect(fillHeight({ viewport: 844, top: 72, below: 156 })).toBe(616);
  });
  test("R-464: a short window, or large text, takes it from the picture, not the shutter", () => {
    expect(fillHeight({ viewport: 500, top: 72, below: 156 })).toBe(272);
    expect(fillHeight({ viewport: 640, top: 176, below: 210 })).toBe(254);
  });
  test("it still holds the strip", () => {
    expect(fillHeight({ viewport: 360, top: 72, below: 156 })).toBe(180);
  });
});
