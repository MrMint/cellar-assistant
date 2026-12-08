import { describe, expect, it } from "bun:test";
import { stepLabels } from "./QuickLook";

describe("stepLabels (W3-7: one pager, named alike)", () => {
  it("names the map's pager as the tier list's: Previous place / Next place", () => {
    expect(stepLabels("place")).toEqual({
      previous: "Previous place",
      next: "Next place",
    });
  });

  it("keeps Previous / Next without a noun", () => {
    expect(stepLabels()).toEqual({ previous: "Previous", next: "Next" });
  });
});
