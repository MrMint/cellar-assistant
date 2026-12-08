import { describe, expect, test } from "bun:test";
import { fillHeight } from "./viewfinder-fill";

describe("viewfinder fill (FI1-3 d)", () => {
  test("runs the picture down to the modes: no band under the dock", () => {
    // 844 tall phone, header to 72, modes + shoot row 156 under the picture.
    expect(fillHeight({ viewport: 844, top: 72, below: 156 })).toBe(616);
  });
  test("a window too short to fill keeps the 3:4 frame", () => {
    expect(fillHeight({ viewport: 500, top: 72, below: 156 })).toBeNull();
  });
});
