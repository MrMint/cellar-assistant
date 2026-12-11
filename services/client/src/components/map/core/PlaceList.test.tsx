import { describe, expect, it } from "bun:test";
import { inViewRemainderText } from "./in-view-count";
import { clusteredWords } from "./PlaceList";

describe("C-1 (FR-3): the foot past the cap says more than", () => {
  it("is exact under the cap", () => {
    expect(inViewRemainderText(2565, 500)).toBe("2,065");
    expect(inViewRemainderText(10_000, 500)).toBe("9,500");
  });

  it("is a lower bound past the cap, never 10,001 − listed", () => {
    expect(inViewRemainderText(10_001, 500)).toBe("more than 9,500");
    expect(inViewRemainderText(10_001, 0)).toBe("more than 10,000");
  });

  it("the list's foot reads it so (W-P7: was “9501 more places”)", () => {
    expect(clusteredWords(9501, 500)).toBe(
      "More than 9,500 other places in clusters on the map. Zoom in to list them.",
    );
    expect(clusteredWords(10_001, 0)).toBe(
      "More than 10,000 places in clusters on the map. Zoom in to list them.",
    );
    expect(clusteredWords(63, 37)).toBe(
      "63 more places in clusters on the map. Zoom in to list them.",
    );
    expect(clusteredWords(1, 0)).toBe(
      "1 place in clusters on the map. Zoom in to list them.",
    );
  });
});
