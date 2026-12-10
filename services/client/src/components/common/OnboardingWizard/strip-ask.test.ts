import { describe, expect, test } from "bun:test";
import { emptyDefaults } from "./adapter";
import { stripAskOf } from "./strip-ask";

const read = (name: string) => {
  const defaults = emptyDefaults();
  defaults.values.name = name;
  defaults.brandName = "Boon";
  return defaults;
};

const sure = {
  shotHere: true,
  labelSent: true,
  confidence: 0.95,
  unknownKind: false,
  hasCatalogMatch: false,
  itemType: "BEER" as const,
  defaults: read("Geuze"),
};

describe("stripAskOf (F-26, FR-6: no ask opens by itself)", () => {
  test("a sure read the catalog does not hold is New on the strip", () => {
    expect(stripAskOf(sure)).toBe("new");
  });

  test("a check read with no candidates lands on the strip, not in the form", () => {
    expect(stripAskOf({ ...sure, confidence: 0.5 })).toBe("check");
    expect(stripAskOf({ ...sure, confidence: undefined })).toBe("check");
  });

  test("a lone catalog guess or an unmet floor is an ask too", () => {
    expect(stripAskOf({ ...sure, hasCatalogMatch: true })).toBe("check");
    expect(stripAskOf({ ...sure, defaults: read("") })).toBe("check");
  });

  test("a typed or reopened draft shows the form it asked for", () => {
    expect(stripAskOf({ ...sure, shotHere: false })).toBeNull();
    expect(stripAskOf({ ...sure, labelSent: false })).toBeNull();
    expect(stripAskOf({ ...sure, defaults: undefined })).toBeNull();
  });
});
