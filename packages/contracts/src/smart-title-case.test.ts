import { describe, expect, it } from "vitest";
import { smartTitleCase } from "./smart-title-case.ts";

describe("smartTitleCase", () => {
  it("cases a name printed in capitals, and leaves one a person cased", () => {
    expect(smartTitleCase("CHATEAU MARGAUX")).toBe("Chateau Margaux");
    expect(smartTitleCase("CASTELLO DI MONTEROSSO")).toBe(
      "Castello di Monterosso",
    );
    expect(smartTitleCase("BLANTON'S VSOP")).toBe("Blanton's VSOP");
    expect(smartTitleCase("iichiko")).toBe("iichiko");
    expect(smartTitleCase("IPA")).toBe("IPA");
  });
});
