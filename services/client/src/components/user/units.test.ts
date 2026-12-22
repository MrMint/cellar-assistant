import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  formatDistanceIn,
  readUnits,
  UNITS_KEY,
  unitsForLocale,
} from "./units";

const NNBSP = " ";

describe("formatDistanceIn (FR-1 Units)", () => {
  test("kilometers: metres under one, a tenth under ten, whole past it", () => {
    assert.equal(formatDistanceIn(350, "km"), `350${NNBSP}m`);
    assert.equal(formatDistanceIn(1234, "km"), `1.2${NNBSP}km`);
    assert.equal(formatDistanceIn(12_400, "km"), `12${NNBSP}km`);
  });

  test("miles: a tenth under ten, whole past it", () => {
    assert.equal(formatDistanceIn(1609.344, "mi"), `1.0${NNBSP}mi`);
    assert.equal(formatDistanceIn(400, "mi"), `0.2${NNBSP}mi`);
    assert.equal(formatDistanceIn(20_000, "mi"), `12${NNBSP}mi`);
  });
});

describe("START-26: the first units come from the locale", () => {
  test("miles where roads are in miles, kilometers elsewhere or unknown", () => {
    assert.equal(unitsForLocale("en-US"), "mi");
    assert.equal(unitsForLocale("en-GB"), "mi");
    assert.equal(unitsForLocale("de-DE"), "km");
    assert.equal(unitsForLocale("en"), "km");
    assert.equal(unitsForLocale(undefined), "km");
  });

  test("a saved choice wins over the locale", () => {
    const store = new Map([[UNITS_KEY, "km"]]);
    const before = globalThis.window;
    Object.assign(globalThis, {
      window: {
        navigator: { language: "en-US" },
        localStorage: { getItem: (key: string) => store.get(key) ?? null },
      },
    });
    try {
      assert.equal(readUnits(), "km");
      store.clear();
      assert.equal(readUnits(), "mi");
    } finally {
      Object.assign(globalThis, { window: before });
    }
  });
});
